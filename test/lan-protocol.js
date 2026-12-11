import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createGame, MODE, step } from '../public/game.js';
import { RollbackSession } from '../public/rollback.js';
import { UPLOAD_BATCH } from '../public/transport.js';

const address = '10.77.18.2';
const port = 8281;
const origin = 'http://' + address + ':' + port;
const fields = { origin, 'x-spark-client': 'local' };

function send(path, { body, token, headers = {}, host = address } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = request({
      host, port, path, method: data === null ? 'GET' : 'POST', agent: false, timeout: 3000,
      headers: { ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(data === null ? {} : { ...fields, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }), ...headers },
    }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', part => { text += part; });
      response.on('error', reject);
      response.on('end', () => {
        try {
          const json = response.headers['content-type']?.includes('json') ? JSON.parse(text) : text;
          resolve({ status: response.statusCode, data: json });
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Test request timed out.')));
    req.end(data ?? undefined);
  });
}

function steer(frame, player) {
  const script = player === 0 ? [MODE.RIGHT, MODE.UP, MODE.LEFT | MODE.PULSE, MODE.DOWN, 0] :
    [MODE.LEFT, MODE.DOWN, MODE.RIGHT | MODE.PULSE, MODE.UP, 0];
  return script[Math.floor(frame / 9) % script.length];
}

test('two concurrent TCP clients play through an isolated private-address relay', { timeout: 10_000 }, async t => {
  const child = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, SPARK_BUOY_PORT: String(port), SPARK_BUOY_LAN_ADDRESS: address },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Private listener did not start.')), 3000);
    child.stdout.once('data', data => {
      clearTimeout(timer);
      if (String(data).includes(origin)) resolve();
      else reject(new Error('Expected configured private listener.'));
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Private listener exited with status ' + code + '.')); });
  });

  assert.equal((await send('/')).status, 200);
  assert.equal((await send('/', { headers: { host: '127.0.0.1:' + port } })).status, 421);
  assert.equal((await send('/api/rooms', { body: { profile: 'squall' }, headers: { origin: 'http://127.0.0.1:' + port } })).status, 403);
  await assert.rejects(send('/', { host: '127.0.0.1' }), error => error.code === 'ECONNREFUSED');

  const create = await send('/api/rooms', { body: { profile: 'squall' } });
  assert.equal(create.status, 201);
  const path = '/api/rooms/' + create.data.code;
  const join = await send(path + '/join', { body: {} });
  assert.equal(join.status, 200);
  const peers = [new RollbackSession(0), new RollbackSession(1)];
  const tokens = [create.data.token, join.data.token];
  const accepted = [0, 0];
  const target = 150;
  for (let cycle = 0; cycle < 130; cycle++) {
    for (const [seat, peer] of peers.entries()) {
      for (let j = 0; j < 3 && peer.state.frame < target; j++) peer.advance(steer(peer.state.frame, seat));
    }
    // Separate TCP connections carry distinct seat credentials concurrently.
    const results = await Promise.all(peers.map((peer, seat) => send(path + '/exchange', {
      token: tokens[seat], body: {
        start: accepted[seat], inputs: peer.local.slice(accepted[seat], accepted[seat] + UPLOAD_BATCH),
        seen: peer.remoteNext, checkpoints: peer.evidence(),
      },
    })));
    for (const [seat, response] of results.entries()) {
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.ready, true);
      accepted[seat] = response.data.accepted;
      peers[seat].receive(response.data.remote);
    }
    if (peers.every(peer => peer.confirmed === target)) break;
    await delay(18);
  }
  assert.deepEqual(accepted, [target, target]);
  let oracle = createGame();
  for (let frame = 0; frame < target; frame++) oracle = step(oracle, [steer(frame, 0), steer(frame, 1)]);
  for (const peer of peers) {
    assert.equal(peer.confirmed, target);
    assert.deepEqual(peer.state, oracle);
    assert.ok(peer.stats.rollbacks > 0);
  }
});
