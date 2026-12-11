import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { CHECKPOINT_COUNT, CHECKPOINT_EVERY } from '../public/rollback.js';
import { FIELD_NAMES, FRAME_LIMIT, hashVector, INPUT_MAX } from '../public/game.js';
import { Delivery, PROFILES, UPLOAD_BATCH } from '../public/transport.js';

export class RoomError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MAX_ROOMS = 8;
const IDLE_LIMIT = 90_000;
const ROOM_DURATION = 15 * 60_000;
const INPUT_LEAD = 120;
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const digest = value => createHash('sha256').update(value).digest();
const tokenFor = () => randomBytes(24).toString('base64url');
const isInt = (value, lo, hi) => Number.isSafeInteger(value) && value >= lo && value <= hi;

function check(condition, status, message) {
  if (!condition) throw new RoomError(status, message);
}

function buildSeat(token, delivery) {
  return { auth: digest(token), inputs: [], checkpoints: new Map(), delivery, sent: new Set(), maxSent: 0, last: null };
}

function validateCheckpoints(rows, upper) {
  check(Array.isArray(rows) && rows.length <= CHECKPOINT_COUNT, 400, 'Invalid checkpoint batch.');
  let previous = -1;
  for (const row of rows) {
    check(row && isInt(row.frame, 0, upper) && row.frame % CHECKPOINT_EVERY === 0 && row.frame > previous,
      400, 'Checkpoint must reference an ordered confirmed frame.');
    check(typeof row.hash === 'string' && /^[a-f0-9]{8}$/.test(row.hash) && Array.isArray(row.values) &&
      row.values.length === FIELD_NAMES.length && row.values[0] === row.frame &&
      row.values.every(value => isInt(value, -2_147_483_648, 2_147_483_647)) && hashVector(row.values) === row.hash,
    400, 'Invalid checkpoint state or hash.');
    previous = row.frame;
  }
}

export function createRegistry(time = Date.now) {
  const rooms = new Map();
  const renew = () => {
    const now = time();
    for (const [code, room] of rooms) {
      if (now - room.activity > IDLE_LIMIT || now - room.created > ROOM_DURATION) rooms.delete(code);
    }
    return now;
  };
  const lookup = code => {
    const room = rooms.get(code);
    check(room, 404, 'That room is absent or has expired.');
    return room;
  };
  const authorize = (room, token) => {
    check(typeof token === 'string' && /^[a-zA-Z0-9_-]{32}$/.test(token), 403, 'Room credentials are missing.');
    const auth = digest(token);
    const index = room.seats.findIndex(seat => seat && timingSafeEqual(seat.auth, auth));
    check(index >= 0, 403, 'Those credentials do not belong to this room.');
    return index;
  };

  return {
    create(profile) {
      const now = renew();
      check(typeof profile === 'string' && Object.hasOwn(PROFILES, profile), 400, 'Choose a supported network profile.');
      check(rooms.size < MAX_ROOMS, 503, 'The loopback relay already has eight rooms.');
      let code;
      do { code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join(''); }
      while (rooms.has(code));
      const token = tokenFor();
      const seed = randomBytes(4).readUInt32LE();
      rooms.set(code, { created: now, activity: now, profile, seed, seats: [buildSeat(token, new Delivery(PROFILES[profile], seed)), null] });
      return { code, seat: 0, token, profile };
    },
    join(code) {
      const now = renew();
      const room = lookup(code);
      check(!room.seats[1], 409, 'Both tug seats are already occupied.');
      const token = tokenFor();
      room.seats[1] = buildSeat(token, new Delivery(PROFILES[room.profile], room.seed ^ 0xa511e9b3));
      room.activity = now;
      return { code, seat: 1, token, profile: room.profile };
    },
    leave(code, token) {
      renew();
      const room = lookup(code);
      authorize(room, token);
      rooms.delete(code);
      return { closed: true };
    },
    exchange(code, token, body) {
      const now = renew();
      const room = lookup(code);
      const index = authorize(room, token);
      const seat = room.seats[index];
      const peer = room.seats[1 - index];
      const ready = Boolean(peer);
      const peerInputs = peer?.inputs ?? [];
      check(seat.last === null || now - seat.last >= 12, 429, 'Update rate limit reached.');
      check(body && typeof body === 'object' && Array.isArray(body.inputs) && body.inputs.length <= UPLOAD_BATCH &&
        isInt(body.start, 0, seat.inputs.length) && isInt(body.seen, seat.delivery.ack, seat.maxSent),
      400, 'Invalid or out-of-order input exchange.');
      const length = Math.max(seat.inputs.length, body.start + body.inputs.length);
      check(length <= FRAME_LIMIT && length <= peerInputs.length + INPUT_LEAD &&
        (ready || length === 0), 409, 'Input exchange is ahead of the active round window.');
      for (let frame = seat.delivery.ack; frame < body.seen; frame++) {
        check(seat.sent.has(frame), 400, 'Acknowledgment skips an undelivered frame.');
      }
      for (const [offset, bits] of body.inputs.entries()) {
        const position = body.start + offset;
        check(isInt(bits, 0, INPUT_MAX), 400, 'Input mask is outside the controller range.');
        check(position >= seat.inputs.length || seat.inputs[position] === bits, 409, 'A recorded input is immutable.');
      }
      validateCheckpoints(body.checkpoints, Math.min(length, body.seen));
      for (const row of body.checkpoints) {
        const old = seat.checkpoints.get(row.frame);
        check(!old || old.hash === row.hash && old.values.every((value, i) => row.values[i] === value),
          409, 'A confirmed checkpoint is immutable.');
      }

      seat.last = now;
      room.activity = now;
      const fresh = body.inputs.slice(seat.inputs.length - body.start);
      seat.inputs.push(...fresh);
      for (const row of body.checkpoints) seat.checkpoints.set(row.frame, row);
      const retained = [...seat.checkpoints.entries()].sort((a, b) => a[0] - b[0]).slice(-CHECKPOINT_COUNT);
      seat.checkpoints = new Map(retained);
      for (const frame of seat.sent) if (frame < body.seen) seat.sent.delete(frame);
      const remote = seat.delivery.exchange(peerInputs, body.seen);
      for (const [frame] of remote) {
        seat.sent.add(frame);
        seat.maxSent = Math.max(seat.maxSent, frame + 1);
      }
      return { ready, accepted: seat.inputs.length, remote, peerCheckpoints: peer ? [...peer.checkpoints.values()] : [],
        delivery: { ...seat.delivery.stats } };
    },
  };
}
