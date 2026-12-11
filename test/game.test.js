import assert from 'node:assert/strict';
import test from 'node:test';
import { berthX, berthY, CHARGE, createGame, hashState, HZ, MATCH_FRAMES, MODE, SCALE, step } from '../public/game.js';

test('tugs latch, pass, steal and score into their changing active berth', () => {
  const state = createGame();
  state.tugs[0].x = state.buoy.x;
  state.tugs[0].y = state.buoy.y;
  const held = step(state, [0, 0]);
  assert.equal(held.buoy.owner, 0);
  assert.equal(held.buoy.charge, CHARGE);
  assert.equal(state.buoy.owner, -1);
  const passed = step(held, [MODE.RIGHT | MODE.PULSE, 0]);
  assert.equal(passed.buoy.owner, -1);
  assert.equal(passed.buoy.thrown, 0);
  assert.ok(passed.buoy.vx > 0);
  assert.ok(passed.tugs[0].cooldown > 0);

  held.tugs[1].x = held.tugs[0].x + 75 * SCALE;
  held.tugs[1].y = held.tugs[0].y;
  const stolen = step(held, [0, MODE.LEFT | MODE.PULSE]);
  assert.equal(stolen.buoy.owner, -1);
  assert.equal(stolen.buoy.thrown, 1);
  assert.ok(stolen.tugs[0].stunned > 0);

  held.tugs[0].x = berthX(0) * SCALE;
  held.tugs[0].y = berthY(held.frame, 0) * SCALE;
  const score = step(held, [0, 0]);
  assert.deepEqual(score.score, [1, 0]);
  assert.ok(score.restart > 0);

  held.tugs[0].x = (berthX(0) + 29) * SCALE;
  held.tugs[0].dx = -1;
  assert.deepEqual(step(held, [0, 0]).score, [0, 0], 'a tug can cross the exit while its buoy trails outside');
  held.tugs[0].x = berthX(0) * SCALE;

  held.frame = 6 * HZ;
  assert.notEqual(berthY(held.frame, 0), berthY(1, 0));
  assert.deepEqual(step(held, [0, 0]).score, [0, 0]);
});

test('charge expires and the result freezes once the bell rings', () => {
  const game = createGame();
  game.buoy.owner = 0;
  game.buoy.charge = 1;
  assert.equal(step(game, [0, 0]).buoy.owner, -1);
  game.frame = MATCH_FRAMES - 1;
  game.score = [1, 2];
  const ended = step(game, [MODE.LEFT, MODE.LEFT]);
  assert.equal(ended.winner, 1);
  const frozen = step(ended, [MODE.PULSE, MODE.UP]);
  assert.deepEqual(frozen.tugs, ended.tugs);
  assert.deepEqual(frozen.score, ended.score);
  assert.equal(frozen.frame, ended.frame + 1);
  assert.equal(hashState(step(game, [MODE.LEFT, MODE.LEFT])), hashState(ended));
});

function targetInput(state, seat) {
  const tug = state.tugs[seat];
  const owned = state.buoy.owner === seat;
  const targetX = owned ? berthX(seat) * SCALE : state.buoy.x;
  const targetY = owned ? berthY(state.frame + 1, seat) * SCALE : state.buoy.y;
  const dx = targetX - tug.x;
  const dy = targetY - tug.y;
  const threshold = 10 * SCALE;
  let mask = dx > threshold ? MODE.RIGHT : dx < -threshold ? MODE.LEFT : 0;
  mask |= dy > threshold ? MODE.DOWN : dy < -threshold ? MODE.UP : 0;
  if (state.buoy.owner === 1 - seat && dx * dx + dy * dy < (103 * SCALE) ** 2 && tug.cooldown === 0) mask |= MODE.PULSE;
  return mask;
}

test('a complete played match makes repeated scoring moves under the real step function', () => {
  let state = createGame();
  while (state.winner < 0) state = step(state, [targetInput(state, 0), targetInput(state, 1)]);
  assert.ok(state.frame <= MATCH_FRAMES);
  assert.ok(state.score[0] + state.score[1] >= 2);
});
