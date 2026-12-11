import { berthX, berthY, CHARGE, HEIGHT, SCALE, TIDE_FRAMES, WIDTH } from './game.js';

const colors = ['#ffc485', '#77e7d6'];
const names = ['AMBER', 'TEAL'];

function mark(ctx, x, y, text, color, size = 15, align = 'center') {
  ctx.fillStyle = color;
  ctx.font = '600 ' + size + 'px ui-monospace, monospace';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function trace(ctx, points, color, width = 1, fill = false) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  if (fill) { ctx.closePath(); ctx.fillStyle = color; ctx.fill(); }
  else { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
}

function circle(ctx, x, y, radius, color, width = null) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
  if (width) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
  else { ctx.fillStyle = color; ctx.fill(); }
}

function berth(ctx, state, seat) {
  const x = berthX(seat);
  const y = berthY(state.frame, seat);
  const opposite = y === 155 ? 385 : 155;
  ctx.strokeStyle = '#385056';
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 32, opposite - 50, 64, 100);
  ctx.fillStyle = seat === 0 ? '#533d2a' : '#225650';
  ctx.fillRect(x - 33, y - 51, 66, 102);
  ctx.strokeStyle = colors[seat];
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 33, y - 51, 66, 102);
  for (let j = -30; j <= 30; j += 15) {
    const sign = seat === 0 ? 1 : -1;
    trace(ctx, [[x - sign * 10, y + j - 5], [x - sign * 16, y + j], [x - sign * 10, y + j + 5]], colors[seat], 2);
  }
  mark(ctx, x, y + 67, names[seat], colors[seat], 12);
}

function water(ctx) {
  ctx.fillStyle = '#162d33';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#14272d';
  for (let y = 42; y < HEIGHT - 30; y += 28) ctx.fillRect(25, y, WIDTH - 50, 14);
  ctx.strokeStyle = '#4d6468';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 25, WIDTH - 48, HEIGHT - 50);
  for (let y = 52; y < HEIGHT - 32; y += 24) {
    trace(ctx, [[WIDTH / 2, y], [WIDTH / 2, y + 11]], '#48656a', 1);
  }
  circle(ctx, WIDTH / 2, HEIGHT / 2, 63, '#4c696d', 2);
  circle(ctx, WIDTH / 2, HEIGHT / 2, 70, '#28454b', 1);
  for (const x of [130, WIDTH - 130]) for (let y = 97; y <= 444; y += 29) {
    trace(ctx, [[x, y], [x, y + 8]], '#36575c', 2);
  }
  for (const cornerX of [27, WIDTH - 63]) for (const cornerY of [28, HEIGHT - 61]) {
    const sy = cornerY < 50 ? 1 : -1;
    for (let j = 0; j < 5; j++) {
      const x = cornerX + (j + 1) * 6;
      const y = sy > 0 ? cornerY : cornerY + 32;
      trace(ctx, [[x - 6, y + 10 * sy], [x, y]], '#627071', 2);
    }
  }
}

function tug(ctx, state, seat) {
  const side = state.tugs[seat];
  const x = side.x / SCALE;
  const y = side.y / SCALE;
  const color = colors[seat];
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(side.dy, side.dx));
  if (side.vx || side.vy) {
    const wake = (state.frame % 8) * 2;
    ctx.globalAlpha = .7;
    trace(ctx, [[-26 - wake, -9], [-43 - wake, -14]], color, 2);
    trace(ctx, [[-26 - wake, 9], [-43 - wake, 14]], color, 2);
    ctx.globalAlpha = 1;
  }
  trace(ctx, [[27, 0], [14, -16], [-13, -17], [-23, -10], [-23, 10], [-13, 17], [14, 16]], '#0e1b20', 1, true);
  trace(ctx, [[24, 0], [12, -14], [-15, -14], [-21, -8], [-21, 8], [-15, 14], [12, 14], [24, 0]], color, 3);
  trace(ctx, [[9, 0], [1, -7], [-7, -7], [-7, 7], [1, 7]], color, 1, true);
  trace(ctx, [[-19, 0], [-12, 0]], color, 3);
  if (side.flash > 0) {
    ctx.globalAlpha = side.flash / 16;
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 48 + (16 - side.flash) * 4, -.66, .66);
    ctx.stroke();
  }
  ctx.restore();
  mark(ctx, x, y - 33, names[seat], '#f2f6f0', 11);
  ctx.fillStyle = '#0c2228';
  ctx.fillRect(x - 13, y + 28, 26, 3);
  ctx.fillStyle = color;
  ctx.fillRect(x - 13, y + 28, 26 * (54 - side.cooldown) / 54, 3);
}

function buoy(ctx, state) {
  const point = state.buoy;
  const x = point.x / SCALE;
  const y = point.y / SCALE;
  if (point.owner >= 0) {
    const owner = state.tugs[point.owner];
    trace(ctx, [[owner.x / SCALE, owner.y / SCALE], [x, y]], '#fff1a4', 2);
  }
  circle(ctx, x, y, 17, '#ebd578', 1);
  circle(ctx, x, y, 12, '#0e2428');
  trace(ctx, [[x, y - 13], [x + 12, y], [x, y + 13], [x - 12, y]], '#fff1a4', 1, true);
  circle(ctx, x, y, 4, '#7e6337');
  if (point.owner >= 0) {
    ctx.strokeStyle = '#fff1a4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 20, -Math.PI / 2, -Math.PI / 2 + (point.charge / CHARGE) * Math.PI * 2);
    ctx.stroke();
  }
}

export function paint(ctx, state) {
  water(ctx);
  berth(ctx, state, 0);
  berth(ctx, state, 1);
  for (let seat = 0; seat < 2; seat++) tug(ctx, state, seat);
  if (!state.restart) buoy(ctx, state);
  mark(ctx, WIDTH / 2, 41, 'TIDE SHIFT  ' + Math.ceil((TIDE_FRAMES - state.frame % TIDE_FRAMES) / 60) + 's', '#b4d1d2', 12);
  if (state.restart && state.winner < 0) {
    ctx.fillStyle = '#13252bea';
    ctx.fillRect(WIDTH / 2 - 113, HEIGHT / 2 - 27, 226, 54);
    mark(ctx, WIDTH / 2, HEIGHT / 2, names[state.scoringSeat] + ' DOCKED', colors[state.scoringSeat], 20);
  }
}
