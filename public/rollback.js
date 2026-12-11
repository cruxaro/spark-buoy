import { createGame, FIELD_NAMES, FRAME_LIMIT, hashVector, INPUT_MAX, stateVector, step } from './game.js';

export const MAX_PREDICTION = 48;
export const CHECKPOINT_EVERY = 15;
export const CHECKPOINT_COUNT = 12;
const SNAPSHOTS = MAX_PREDICTION + 3;

export class RollbackSession {
  constructor(seat) {
    if (seat !== 0 && seat !== 1) throw new Error('Unknown player seat.');
    this.seat = seat;
    this.state = createGame();
    this.local = [];
    this.remote = new Int8Array(FRAME_LIMIT).fill(-1);
    this.used = new Uint8Array(FRAME_LIMIT);
    this.snapshots = Array(SNAPSHOTS);
    this.remoteNext = 0;
    this.stats = { rollbacks: 0, replayed: 0, largest: 0, lastFrame: null };
    this.checkpoints = new Map();
    this.nextCheckpoint = 0;
    this.snapshots[0] = this.state;
    this.capture();
  }

  get confirmed() { return Math.min(this.state.frame, this.remoteNext); }

  get canAdvance() {
    return this.state.frame < FRAME_LIMIT && this.state.frame - this.remoteNext < MAX_PREDICTION;
  }

  advance(bits) {
    if (!this.canAdvance) return false;
    if (!Number.isInteger(bits) || bits < 0 || bits > INPUT_MAX) throw new Error('Invalid local input mask.');
    this.local.push(bits);
    this.simulateOne();
    this.capture();
    return true;
  }

  simulateOne() {
    const frame = this.state.frame;
    const bits = this.prediction(frame);
    this.used[frame] = bits;
    const controls = this.seat === 0 ? [this.local[frame], bits] : [bits, this.local[frame]];
    this.state = step(this.state, controls);
    this.snapshots[this.state.frame % SNAPSHOTS] = this.state;
  }

  prediction(frame) {
    for (let index = frame; index >= 0; index--) {
      if (this.remote[index] >= 0) return this.remote[index];
    }
    return 0;
  }

  receive(pairs) {
    if (!Array.isArray(pairs)) throw new Error('Invalid remote input batch.');
    const incoming = new Map();
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('Invalid remote input.');
      const [index, bits] = pair;
      if (!Number.isInteger(index) || index < 0 || index >= FRAME_LIMIT ||
          !Number.isInteger(bits) || bits < 0 || bits > INPUT_MAX) throw new Error('Invalid remote input.');
      const known = incoming.get(index) ?? this.remote[index];
      if (known >= 0 && known !== bits) throw new Error('A confirmed input was rewritten.');
      if (this.remote[index] < 0) incoming.set(index, bits);
    }

    let wrong = this.state.frame;
    for (const [index, bits] of incoming) {
      this.remote[index] = bits;
      if (index < wrong && this.used[index] !== bits) wrong = index;
    }

    while (this.remoteNext < FRAME_LIMIT && this.remote[this.remoteNext] >= 0) this.remoteNext++;
    const target = this.state.frame;
    if (wrong < target) {
      this.state = this.snapshot(wrong);
      this.stats.rollbacks++;
      this.stats.replayed += target - wrong;
      this.stats.largest = Math.max(this.stats.largest, target - wrong);
      this.stats.lastFrame = wrong;
      while (this.state.frame < target) this.simulateOne();
    }
    this.capture();
  }

  snapshot(frame) {
    const result = this.snapshots[frame % SNAPSHOTS];
    if (!result || result.frame !== frame) throw new Error('Requested snapshot is outside the rollback window.');
    return result;
  }

  capture() {
    while (this.nextCheckpoint <= this.confirmed) {
      const values = stateVector(this.snapshot(this.nextCheckpoint));
      this.checkpoints.set(this.nextCheckpoint, { frame: this.nextCheckpoint, hash: hashVector(values), values });
      this.nextCheckpoint += CHECKPOINT_EVERY;
      if (this.checkpoints.size > CHECKPOINT_COUNT) this.checkpoints.delete(this.checkpoints.keys().next().value);
    }
  }

  evidence() { return [...this.checkpoints.values()]; }
}

export function compareCheckpoints(local, remote) {
  const byFrame = new Map(remote.map(record => [record.frame, record]));
  let latest = null;
  for (const row of local) {
    const peer = byFrame.get(row.frame);
    if (!peer) continue;
    const index = row.values.findIndex((value, i) => value !== peer.values[i]);
    const compared = { frame: row.frame, local: row.hash, peer: peer.hash, matches: row.hash === peer.hash && index < 0,
      difference: index < 0 ? null : { field: FIELD_NAMES[index], local: row.values[index], peer: peer.values[index] } };
    if (!compared.matches) return compared;
    latest = compared;
  }
  return latest;
}
