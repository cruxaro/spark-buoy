export const HZ = 60;
export const MATCH_FRAMES = 75 * HZ;
export const FRAME_LIMIT = MATCH_FRAMES + 60;
export const POINTS_TO_WIN = 5;
export const SCALE = 16;
export const WIDTH = 960;
export const HEIGHT = 540;
export const TIDE_FRAMES = 300;
export const RADIUS = 22;
export const CHARGE = 180;
export const MODE = Object.freeze({ LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, PULSE: 16 });
export const INPUT_MAX = 31;

const U = value => value * SCALE;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance2 = (x, y) => x * x + y * y;

function createTug(seat) {
  return { x: U(seat === 0 ? 272 : 688), y: U(seat === 0 ? 220 : 320), vx: 0, vy: 0,
    dx: seat === 0 ? 1 : -1, dy: 0, cooldown: 0, flash: 0, heldPulse: 0, stunned: 0 };
}

function createBuoy() {
  return { x: U(480), y: U(270), vx: 0, vy: 0, owner: -1, thrown: -1, guard: 0, charge: 0 };
}

export function createGame() {
  return { frame: 0, score: [0, 0], tugs: [createTug(0), createTug(1)], buoy: createBuoy(),
    restart: 0, scoringSeat: -1, winner: -1 };
}

export function berthY(frame, seat) {
  const north = (Math.floor(frame / TIDE_FRAMES) + seat) % 2 === 0;
  return north ? 155 : 385;
}

export const berthX = seat => seat === 0 ? 66 : WIDTH - 66;

function move(tug, bits, carrying) {
  const dx = Number(Boolean(bits & MODE.RIGHT)) - Number(Boolean(bits & MODE.LEFT));
  const dy = Number(Boolean(bits & MODE.DOWN)) - Number(Boolean(bits & MODE.UP));
  if (dx || dy) { tug.dx = dx; tug.dy = dy; }
  tug.stunned = Math.max(0, tug.stunned - 1);
  const accel = tug.stunned > 0 ? 4 : (dx && dy ? 15 : 21);
  tug.vx = Math.trunc(tug.vx * 214 / 256) + dx * accel;
  tug.vy = Math.trunc(tug.vy * 214 / 256) + dy * accel;
  const speed = Math.max(Math.abs(tug.vx), Math.abs(tug.vy)) + Math.trunc(Math.min(Math.abs(tug.vx), Math.abs(tug.vy)) / 2);
  const limit = carrying ? 80 : 105;
  if (speed > limit) {
    tug.vx = Math.trunc(tug.vx * limit / speed);
    tug.vy = Math.trunc(tug.vy * limit / speed);
  }
  tug.x += tug.vx;
  tug.y += tug.vy;
  enclose(tug);
  tug.cooldown = Math.max(0, tug.cooldown - 1);
  tug.flash = Math.max(0, tug.flash - 1);
}

function enclose(tug) {
  tug.x = clamp(tug.x, U(35), U(WIDTH - 35));
  tug.y = clamp(tug.y, U(38), U(HEIGHT - 38));
}

function bump(tugs) {
  const [a, b] = tugs;
  const x = b.x - a.x;
  const y = b.y - a.y;
  if (distance2(x, y) >= U(RADIUS * 2) ** 2) return;
  const axis = Math.abs(x) >= Math.abs(y) ? 'x' : 'y';
  const d = axis === 'x' ? x : y;
  const push = (d < 0 ? -1 : 1) * Math.max(U(1), Math.trunc((U(RADIUS * 2) - Math.abs(d)) / 2));
  a[axis] -= push;
  b[axis] += push;
  enclose(a);
  enclose(b);
}

function fling(buoy, tug, seat, velocity = 174) {
  buoy.owner = -1;
  buoy.charge = 0;
  buoy.thrown = seat;
  buoy.guard = 16;
  const speed = tug.dx && tug.dy ? Math.trunc(velocity * 181 / 256) : velocity;
  buoy.vx = tug.dx * speed;
  buoy.vy = tug.dy * speed;
}

function pulse(state, seat) {
  const tug = state.tugs[seat];
  const buoy = state.buoy;
  tug.cooldown = 54;
  tug.flash = 16;
  if (buoy.owner === seat) {
    buoy.x = tug.x + tug.dx * U(18);
    buoy.y = tug.y + tug.dy * U(18);
    fling(buoy, tug, seat);
    return;
  }
  const other = buoy.owner >= 0 ? state.tugs[buoy.owner] : buoy;
  const x = other.x - tug.x;
  const y = other.y - tug.y;
  const forward = x * tug.dx + y * tug.dy;
  const side = Math.abs(x * tug.dy - y * tug.dx);
  if (distance2(x, y) > U(112) ** 2 || forward < 0 || side > forward + U(21)) return;
  if (buoy.owner >= 0) {
    other.stunned = 16;
    buoy.x = other.x;
    buoy.y = other.y;
  }
  fling(buoy, tug, seat, 132);
}

function outside(object, key, low, high) {
  if (object[key] >= low && object[key] <= high) return;
  object[key] = clamp(object[key], low, high);
  const velocity = 'v' + key;
  object[velocity] = -Math.trunc(object[velocity] * 3 / 4);
}

function moveBuoy(state) {
  const buoy = state.buoy;
  if (buoy.owner >= 0) {
    const owner = state.tugs[buoy.owner];
    buoy.x = owner.x - owner.dx * U(17);
    buoy.y = owner.y - owner.dy * U(17);
    buoy.charge--;
    if (buoy.charge <= 0) fling(buoy, owner, buoy.owner, 74);
    return;
  }
  buoy.guard = Math.max(0, buoy.guard - 1);
  buoy.x += buoy.vx;
  buoy.y += buoy.vy;
  buoy.vx = Math.trunc(buoy.vx * 253 / 256);
  buoy.vy = Math.trunc(buoy.vy * 253 / 256);
  outside(buoy, 'x', U(27), U(WIDTH - 27));
  outside(buoy, 'y', U(29), U(HEIGHT - 29));
  // Give a new pass room to clear the old tug before either player can latch it.
  if (buoy.guard > 12) return;
  const ordering = state.frame % 2 === 0 ? [0, 1] : [1, 0];
  for (const seat of ordering) {
    if (buoy.guard > 0 && seat === buoy.thrown) continue;
    const tug = state.tugs[seat];
    if (distance2(tug.x - buoy.x, tug.y - buoy.y) <= U(28) ** 2) {
      buoy.owner = seat;
      buoy.charge = CHARGE;
      buoy.vx = 0;
      buoy.vy = 0;
      return;
    }
  }
}

function maybeScore(state) {
  const buoy = state.buoy;
  const seat = buoy.owner >= 0 ? buoy.owner : buoy.thrown;
  if (seat < 0) return;
  const point = buoy.owner >= 0 ? state.tugs[seat] : buoy;
  const nearX = Math.abs(point.x - U(berthX(seat))) <= U(34);
  const nearY = Math.abs(point.y - U(berthY(state.frame, seat))) <= U(51);
  if (!nearX || !nearY) return;
  state.score[seat]++;
  state.scoringSeat = seat;
  state.restart = 58;
  if (state.score[seat] >= POINTS_TO_WIN) state.winner = seat;
}

export function step(previous, input) {
  const state = { ...previous, frame: previous.frame + 1 };
  if (previous.winner >= 0 || previous.frame >= MATCH_FRAMES) return state;
  state.score = [...previous.score];
  state.tugs = previous.tugs.map(tug => ({ ...tug }));
  state.buoy = { ...previous.buoy };
  if (state.restart > 0) {
    if (--state.restart === 0) {
      state.tugs = [createTug(0), createTug(1)];
      state.buoy = createBuoy();
      state.scoringSeat = -1;
    }
  } else {
    for (let seat = 0; seat < 2; seat++) move(state.tugs[seat], input[seat], state.buoy.owner === seat);
    bump(state.tugs);
    for (const seat of state.frame % 2 === 0 ? [0, 1] : [1, 0]) {
      const tug = state.tugs[seat];
      const requested = Number(Boolean(input[seat] & MODE.PULSE));
      if (requested && !tug.heldPulse && tug.cooldown === 0) pulse(state, seat);
      tug.heldPulse = requested;
    }
    moveBuoy(state);
    maybeScore(state);
  }
  if (state.frame >= MATCH_FRAMES && state.winner < 0) {
    state.winner = state.score[0] === state.score[1] ? 2 : Number(state.score[1] > state.score[0]);
  }
  return state;
}

const tugFields = ['x', 'y', 'vx', 'vy', 'dx', 'dy', 'cooldown', 'flash', 'heldPulse', 'stunned'];
const buoyFields = ['x', 'y', 'vx', 'vy', 'owner', 'thrown', 'guard', 'charge'];
export const FIELD_NAMES = Object.freeze(['frame', 'amber score', 'teal score', 'restart', 'scoring tug', 'winner',
  ...['amber', 'teal'].flatMap(tug => tugFields.map(field => tug + '.' + field)), ...buoyFields.map(field => 'buoy.' + field)]);

export function stateVector(state) {
  return [state.frame, ...state.score, state.restart, state.scoringSeat, state.winner,
    ...state.tugs.flatMap(tug => tugFields.map(field => tug[field])), ...buoyFields.map(field => state.buoy[field])];
}

export function hashVector(values) {
  let result = 2166136261;
  for (const field of values) {
    for (let shift = 0; shift < 32; shift += 8) result = Math.imul(result ^ ((field >>> shift) & 255), 16777619);
  }
  return (result >>> 0).toString(16).padStart(8, '0');
}

export const hashState = state => hashVector(stateVector(state));
