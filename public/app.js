import { createGame, FRAME_LIMIT, HZ, MATCH_FRAMES, MODE, step, TIDE_FRAMES } from './game.js';
import { compareCheckpoints, RollbackSession } from './rollback.js';
import { EXCHANGE_MS, PROFILES, UPLOAD_BATCH } from './transport.js';
import { paint } from './draw.js';

const $ = id => document.getElementById(id);
const canvas = $('arena');
const context = canvas.getContext('2d', { alpha: false });
const tickMs = 1000 / HZ;
const tugNames = ['Amber', 'Teal'];
const loopback = location.hostname === '127.0.0.1';
const keyBindings = [
  new Map([['KeyA', MODE.LEFT], ['KeyD', MODE.RIGHT], ['KeyW', MODE.UP], ['KeyS', MODE.DOWN], ['KeyF', MODE.PULSE]]),
  new Map([['ArrowLeft', MODE.LEFT], ['ArrowRight', MODE.RIGHT], ['ArrowUp', MODE.UP], ['ArrowDown', MODE.DOWN], ['Slash', MODE.PULSE]]),
];
const keys = new Set();
const fingers = new Map();
let mode = 'menu';
let local = createGame();
let network = null;
let networkTask = false;
let elapsed = 0;
let previous = performance.now();
let drawPending = true;

function content(id, next) {
  if ($(id).textContent !== next) $(id).textContent = next;
}

function resetInput() { keys.clear(); fingers.clear(); }

function modeTabs() {
  $('play-local').setAttribute('aria-pressed', String(mode === 'local'));
  $('play-net').setAttribute('aria-pressed', String(mode === 'network'));
  $('network-panel').hidden = mode !== 'network';
  $('diagnostics').hidden = !network;
  $('room-form').hidden = Boolean(network);
  $('live-room').hidden = !network;
  $('create-room').disabled = networkTask;
  $('join-room').disabled = networkTask;
  $('play-local').disabled = networkTask;
  $('play-net').disabled = networkTask;
  $('round-action').disabled = networkTask;
  $('leave-room').disabled = networkTask;
  content('match-mode', mode === 'network' ? network ? tugNames[network.info.seat] + ' tug · ' + PROFILES[network.info.profile].name : loopback ? 'Loopback network duel' : 'Private LAN duel' :
    mode === 'local' ? 'Local duel · shared controls' : 'Two tugs, one buoy');
}

function connection(text, error = false) {
  content('connection', text);
  $('connection').classList.toggle('error', error);
}

function cover(message, action, shown = true) {
  $('cover').hidden = !shown;
  content('round-message', message);
  content('round-action', action ?? '');
  $('round-action').hidden = !action;
}

function renderTouch() {
  const area = $('touch-control');
  area.replaceChildren();
  const seats = mode === 'local' ? [0, 1] : network?.ready ? [network.info.seat] : [];
  area.hidden = !seats.length;
  for (const seat of seats) {
    const group = document.createElement('div');
    group.className = 'touch-tug';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', tugNames[seat] + ' touch controls');
    const name = document.createElement('strong');
    name.textContent = tugNames[seat];
    name.className = seat === 0 ? 'amber' : 'teal';
    group.append(name);
    for (const [label, bit, glyph] of [
      ['Left', MODE.LEFT, '←'], ['Up', MODE.UP, '↑'], ['Down', MODE.DOWN, '↓'], ['Right', MODE.RIGHT, '→'], ['Pulse', MODE.PULSE, 'Pulse'],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = glyph;
      button.setAttribute('aria-label', tugNames[seat] + ' ' + label.toLowerCase());
      button.addEventListener('pointerdown', event => {
        button.setPointerCapture(event.pointerId);
        fingers.set(event.pointerId, [seat, bit]);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, event => fingers.delete(event.pointerId));
      }
      group.append(button);
    }
    area.append(group);
  }
}

function mask(seat) {
  let value = 0;
  const bindings = mode === 'network' ? keyBindings : [keyBindings[seat]];
  for (const table of bindings) for (const key of keys) value |= table.get(key) ?? 0;
  for (const [player, bit] of fingers.values()) if (player === seat) value |= bit;
  return value;
}

function gameplayKey(event) {
  return (mode === 'local' || network?.ready) && !event.altKey && !event.ctrlKey && !event.metaKey &&
    !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLSelectElement) &&
    keyBindings.some(table => table.has(event.code));
}

window.addEventListener('keydown', event => {
  if (gameplayKey(event)) {
    event.preventDefault();
    keys.add(event.code);
  }
});
window.addEventListener('keyup', event => {
  if (gameplayKey(event)) event.preventDefault();
  keys.delete(event.code);
});
window.addEventListener('blur', resetInput);

async function post(path, payload = {}, token) {
  const headers = { 'Content-Type': 'application/json', 'x-spark-client': 'local' };
  if (token) headers.authorization = 'Bearer ' + token;
  const response = await fetch(path, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(4000) });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error ?? 'The relay rejected this action.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function roomPath(info, action) { return '/api/rooms/' + info.code + '/' + action; }

async function clearRoom() {
  const prior = network;
  network = null;
  if (prior) {
    clearTimeout(prior.timer);
    await post(roomPath(prior.info, 'leave'), {}, prior.info.token).catch(() => {});
  }
  resetInput();
}

async function startLocal() {
  const prior = network;
  mode = 'local';
  local = createGame();
  elapsed = 0;
  if (prior) await clearRoom();
  resetInput();
  cover('', null, false);
  content('round-status', 'Latch the buoy and bring it to your lit berth.');
  modeTabs();
  renderTouch();
  canvas.focus();
  drawPending = true;
}

function showNetwork() {
  mode = 'network';
  resetInput();
  if (!network) {
    cover('Open a room to challenge a second browser.', null);
    connection(loopback ? 'Both browsers connect to this machine.' : 'Join from a second device on this trusted LAN.');
    content('round-status', 'Create a room or enter an invite code.');
  }
  modeTabs();
  renderTouch();
  drawPending = true;
}

async function connectRoom(path, data) {
  if (networkTask || network) return;
  networkTask = true;
  modeTabs();
  connection('Opening room…');
  try {
    const info = await post(path, data);
    network = { info, engine: new RollbackSession(info.seat), ready: false, accepted: 0, compare: null, failures: 0, delivery: { dropped: 0 } };
    $('invite').href = '/?join=' + info.code;
    content('room-identity', info.code + ' · ' + tugNames[info.seat] + ' tug');
    connection('Waiting for two tugs.');
    cover('Waiting for the other tug.', null);
    poll(network);
    drawPending = true;
  } catch (error) { connection(error.message, true); }
  finally {
    networkTask = false;
    modeTabs();
    renderTouch();
  }
}

async function poll(room) {
  const { engine, info } = room;
  try {
    const result = await post(roomPath(info, 'exchange'), {
      start: room.accepted,
      inputs: engine.local.slice(room.accepted, room.accepted + UPLOAD_BATCH),
      seen: engine.remoteNext,
      checkpoints: engine.evidence(),
    }, info.token);
    if (room !== network) return;
    room.accepted = result.accepted;
    room.delivery = result.delivery;
    engine.receive(result.remote);
    room.compare = compareCheckpoints(engine.evidence(), result.peerCheckpoints);
    if (result.ready && !room.ready) {
      room.ready = true;
      elapsed = 0;
      cover('', null, false);
      modeTabs();
      renderTouch();
      canvas.focus();
    }
    room.failures = 0;
    connection(room.ready ? tugNames[info.seat] + ' is connected.' : 'Waiting for two tugs.');
    inspector(room);
    drawPending = true;
  } catch (error) {
    if (room !== network) return;
    if ([400, 403, 404, 409].includes(error.status)) {
      network = null;
      resetInput();
      modeTabs();
      renderTouch();
      connection(error.message, true);
      cover('Network duel closed.', null);
      drawPending = true;
      return;
    }
    room.failures++;
    if (room.failures >= 3) connection('The relay has missed several exchanges. Retrying…', true);
  }
  if (room === network) room.timer = setTimeout(() => poll(room), EXCHANGE_MS);
}

function inspector(room) {
  const { engine, compare } = room;
  for (const [id, value] of [
    ['diag-frame', engine.state.frame], ['diag-confirmed', engine.confirmed], ['diag-rollbacks', engine.stats.rollbacks],
    ['diag-replayed', engine.stats.replayed], ['diag-largest', engine.stats.largest], ['diag-loss', room.delivery.dropped],
    ['local-hash', compare?.local ?? '—'], ['peer-hash', compare?.peer ?? '—'],
  ]) content(id, String(value));
  content('sync-state', compare ? (compare.matches ? 'Matched at frame ' : 'Desync at frame ') + compare.frame : 'Waiting for peer checkpoint');
  $('difference').hidden = !compare || compare.matches;
  if (compare && !compare.matches) {
    const d = compare.difference;
    content('difference', d ? d.field + ' differs · local ' + d.local + ' · peer ' + d.peer : 'Hashes differ for the same checkpoint.');
  }
}

function timeLabel(frames) {
  const seconds = Math.max(0, Math.ceil((MATCH_FRAMES - frames) / HZ));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function refresh(state) {
  paint(context, state);
  content('amber-score', String(state.score[0]));
  content('teal-score', String(state.score[1]));
  content('timer', timeLabel(state.frame));
  content('tide-clock', 'Tide shift in ' + Math.ceil((TIDE_FRAMES - state.frame % TIDE_FRAMES) / HZ) + 's');
  if (mode === 'menu' || mode === 'network' && !network?.ready) return;
  if (state.winner >= 0 && (!network || network.engine.confirmed >= state.frame || network.engine.snapshot(network.engine.confirmed).winner >= 0)) {
    const title = state.winner === 2 ? 'Draw at the bell' : tugNames[state.winner] + ' wins';
    cover(title + ' · ' + state.score.join(' – '), mode === 'local' ? 'Play again' : null);
    content('round-status', mode === 'local' ? 'Round complete.' : 'Result confirmed by both input streams.');
  } else if (mode === 'network' && !network.engine.canAdvance && state.frame < FRAME_LIMIT) {
    content('round-status', 'Waiting for rival input.');
  } else if (state.winner < 0) {
    cover('', null, false);
    const holder = state.buoy.owner;
    const result = state.restart ? tugNames[state.scoringSeat] + ' docked the buoy.' :
      holder < 0 ? 'Buoy loose.' : tugNames[holder] + ' has the buoy.';
    content('round-status', result);
  }
}

function animate(now) {
  elapsed = Math.min(elapsed + now - previous, tickMs * 5);
  previous = now;
  let changed = false;
  while (elapsed >= tickMs) {
    elapsed -= tickMs;
    if (mode === 'local' && local.winner < 0) {
      local = step(local, [mask(0), mask(1)]);
      changed = true;
    } else if (network?.ready && network.engine.canAdvance) {
      changed = network.engine.advance(mask(network.info.seat)) || changed;
    }
  }
  if (changed || drawPending) {
    drawPending = false;
    refresh(network?.engine.state ?? local);
  }
  requestAnimationFrame(animate);
}

$('play-local').addEventListener('click', startLocal);
$('round-action').addEventListener('click', startLocal);
$('play-net').addEventListener('click', showNetwork);
$('create-form').addEventListener('submit', event => {
  event.preventDefault();
  connectRoom('/api/rooms', { profile: $('profile').value });
});
$('join-form').addEventListener('submit', event => {
  event.preventDefault();
  const code = $('room-code').value.trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return connection('Enter the six-character room code.', true);
  connectRoom('/api/rooms/' + code + '/join', {});
});
$('leave-room').addEventListener('click', async () => {
  await clearRoom();
  showNetwork();
});

const invite = new URLSearchParams(location.search).get('join');
if (invite) {
  showNetwork();
  if (/^[A-HJ-NP-Z2-9]{6}$/.test(invite)) $('room-code').value = invite;
}
modeTabs();
requestAnimationFrame(animate);
