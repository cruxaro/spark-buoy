import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, hashState, hashVector, MODE, stateVector, step } from '../public/game.js';
import { compareCheckpoints, MAX_PREDICTION, RollbackSession } from '../public/rollback.js';
import { Delivery, INPUT_WINDOW, PROFILES, UPLOAD_BATCH } from '../public/transport.js';
import { createRegistry } from '../lib/rooms.js';

function recordedInput(frame, player) {
  const options = [MODE.RIGHT, MODE.RIGHT | MODE.UP, MODE.UP, MODE.LEFT, MODE.DOWN | MODE.LEFT, MODE.DOWN, 0];
  const bits = options[(Math.floor(frame / 11) + player * 3) % options.length];
  return bits | (frame % (41 + player * 4) === 0 ? MODE.PULSE : 0);
}

function oracle(target) {
  let expected = createGame();
  for (let f = 0; f < target; f++) expected = step(expected, [recordedInput(f, 0), recordedInput(f, 1)]);
  return expected;
}

test('late input rewinds a bounded snapshot and replay equals on-time simulation', () => {
  const session = new RollbackSession(0);
  for (let f = 0; f < MAX_PREDICTION; f++) assert.equal(session.advance(recordedInput(f, 0)), true);
  assert.equal(session.advance(0), false);
  session.receive(Array.from({ length: MAX_PREDICTION }, (_, f) => [f, recordedInput(f, 1)]).reverse());
  assert.equal(session.stats.rollbacks, 1);
  assert.equal(session.stats.largest, MAX_PREDICTION);
  assert.deepEqual(session.state, oracle(MAX_PREDICTION));
  assert.throws(() => session.receive([[0, recordedInput(0, 1) ^ MODE.PULSE]]), /rewritten/);
  assert.equal(session.advance(0), true);
});

test('a rejected batch cannot partially record a remote input or bypass replay on retry', () => {
  const session = new RollbackSession(0);
  session.advance(recordedInput(0, 0));
  const received = recordedInput(0, 1);
  assert.throws(() => session.receive([[0, received], [0, received ^ MODE.PULSE]]), /rewritten/);
  assert.equal(session.remote[0], -1);
  assert.equal(session.confirmed, 0);
  session.receive([[0, received]]);
  assert.equal(session.stats.rollbacks, 1);
  assert.deepEqual(session.state, oracle(1));
});

test('controlled delay, jitter and bounded loss converge to fresh simulation for both peers', () => {
  const target = 750;
  const profiles = ['clear', 'chop', 'squall'];
  for (const name of profiles) {
    for (const seed of [1, 0x7654, 0x973ccd]) {
      const peers = [new RollbackSession(0), new RollbackSession(1)];
      const links = [new Delivery(PROFILES[name], seed), new Delivery(PROFILES[name], seed ^ 0xa511e9b3)];
      let delayed = false;
      let outOfOrder = false;
      for (let elapsed = 0; elapsed < 1450; elapsed++) {
        for (const [seat, peer] of peers.entries()) {
          if (peer.state.frame < target) peer.advance(recordedInput(peer.state.frame, seat));
        }
        if (elapsed % 3 === 0) {
          for (const [seat, peer] of peers.entries()) {
            const sender = peers[1 - seat].local;
            const incoming = links[seat].exchange(sender, peer.remoteNext);
            if (incoming.length < Math.min(INPUT_WINDOW, sender.length - peer.remoteNext)) delayed = true;
            if (incoming[0]?.[0] > peer.remoteNext) outOfOrder = true;
            peer.receive(incoming);
          }
        }
        if (peers.every(peer => peer.confirmed === target)) break;
      }
      assert.equal(peers[0].confirmed, target, name);
      assert.equal(peers[1].confirmed, target, name);
      assert.deepEqual(peers[0].state, peers[1].state, name);
      assert.deepEqual(peers[0].state, oracle(target), name);
      assert.equal(compareCheckpoints(peers[0].evidence(), peers[1].evidence()).matches, true);
      if (name !== 'clear') {
        assert.ok(delayed, name);
        assert.ok(outOfOrder, name);
        assert.ok(peers.every(peer => peer.stats.rollbacks > 0), name);
      }
      if (name === 'squall') assert.ok(links.every(link => link.stats.dropped > 0 && link.stats.retried > 0), name);
    }
  }
});

test('matched checkpoint diagnostics name the first divergent state field', () => {
  const original = createGame();
  const changed = createGame();
  changed.tugs[1].y++;
  const left = { frame: 0, values: stateVector(original), hash: hashState(original) };
  const right = { frame: 0, values: stateVector(changed), hash: hashState(changed) };
  assert.deepEqual(compareCheckpoints([left], [right]), {
    frame: 0, local: left.hash, peer: right.hash, matches: false,
    difference: { field: 'teal.y', local: original.tugs[1].y, peer: changed.tugs[1].y },
  });
});

test('the same room relay synchronizes paired clients and fences invalid writes', () => {
  let clock = 0;
  const registry = createRegistry(() => clock);
  const host = registry.create('squall');
  assert.equal(registry.exchange(host.code, host.token, { start: 0, inputs: [], seen: 0, checkpoints: [] }).ready, false);
  const guest = registry.join(host.code);
  assert.throws(() => registry.join(host.code), /occupied/);
  const connections = [host, guest];
  const peers = [new RollbackSession(0), new RollbackSession(1)];
  const accepted = [0, 0];
  const target = 300;
  for (let elapsed = 0; elapsed < 700; elapsed++) {
    clock += 17;
    for (const [i, peer] of peers.entries()) {
      if (peer.state.frame < target) peer.advance(recordedInput(peer.state.frame, i));
    }
    if (elapsed % 3 === 0) {
      for (const [i, peer] of peers.entries()) {
        const result = registry.exchange(host.code, connections[i].token, {
          start: accepted[i], inputs: peer.local.slice(accepted[i], accepted[i] + UPLOAD_BATCH),
          seen: peer.remoteNext, checkpoints: peer.evidence(),
        });
        accepted[i] = result.accepted;
        peer.receive(result.remote);
      }
    }
    if (peers.every(peer => peer.confirmed === target)) break;
  }
  assert.ok(peers.every(peer => peer.confirmed === target));
  assert.deepEqual(peers[1].state, oracle(target));
  assert.throws(() => registry.exchange(host.code, 'a'.repeat(32), {}), /credentials/);
  clock += 30;
  assert.throws(() => registry.exchange(host.code, host.token, { start: 0, inputs: [recordedInput(0, 0) ^ 1],
    seen: peers[0].remoteNext, checkpoints: [] }), /immutable/);
  registry.exchange(host.code, host.token, {
    start: accepted[0], inputs: [], seen: peers[0].remoteNext, checkpoints: peers[0].evidence(),
  });
  clock += 30;
  const row = peers[0].evidence().at(-1);
  const values = [...row.values];
  values[1]++;
  assert.throws(() => registry.exchange(host.code, host.token, {
    start: accepted[0], inputs: [], seen: peers[0].remoteNext, checkpoints: [{ ...row, hash: hashVector(values), values }],
  }), /checkpoint is immutable/);
  clock += 91_000;
  assert.throws(() => registry.exchange(host.code, host.token, {}), /expired/);
});
