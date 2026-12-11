export const EXCHANGE_MS = 40;
export const INPUT_WINDOW = 32;
export const UPLOAD_BATCH = 40;
export const PROFILES = Object.freeze({
  clear: Object.freeze({ name: 'Clear water', delay: 0, jitter: 0, loss: 0 }),
  chop: Object.freeze({ name: 'Chop', delay: 2, jitter: 2, loss: 0 }),
  squall: Object.freeze({ name: 'Squall', delay: 3, jitter: 3, loss: 38 }),
});

function sample(seed, frame, attempt, stream) {
  let value = seed ^ Math.imul(frame + 1, 0x85ebca6b) ^ Math.imul(attempt + stream, 0xc2b2ae35);
  value = Math.imul(value ^ value >>> 16, 0x7feb352d);
  value = Math.imul(value ^ value >>> 15, 0x846ca68b);
  return (value ^ value >>> 16) >>> 0;
}

export class Delivery {
  constructor(profile, seed) {
    this.profile = profile;
    this.seed = seed;
    this.clock = 0;
    this.ack = 0;
    this.pending = new Map();
    this.stats = { dropped: 0, delivered: 0, retried: 0 };
  }

  delay(frame, attempt) {
    const jitter = this.profile.jitter;
    const offset = sample(this.seed, frame, attempt, 11) % (jitter * 2 + 1) - jitter;
    return Math.max(0, this.profile.delay + offset);
  }

  exchange(source, accepted) {
    if (accepted < this.ack || accepted > source.length) throw new Error('Invalid delivery acknowledgment.');
    this.clock++;
    this.ack = accepted;
    for (const frame of this.pending.keys()) if (frame < accepted) this.pending.delete(frame);
    const batch = [];
    for (let frame = accepted; frame < Math.min(source.length, accepted + INPUT_WINDOW); frame++) {
      let packet = this.pending.get(frame);
      if (!packet) {
        packet = { due: this.clock + this.delay(frame, 0), attempts: 0, delivered: false };
        this.pending.set(frame, packet);
      }
      if (packet.due > this.clock) continue;
      if (!packet.delivered) {
        if (packet.attempts && packet.attempts <= 2) this.stats.retried++;
        const drop = packet.attempts < 2 && sample(this.seed, frame, packet.attempts, 23) % 100 < this.profile.loss;
        if (drop) {
          packet.attempts++;
          packet.due = this.clock + 1 + this.delay(frame, packet.attempts);
          this.stats.dropped++;
          continue;
        }
        packet.delivered = true;
        this.stats.delivered++;
      }
      batch.push([frame, source[frame]]);
    }
    return batch;
  }
}
