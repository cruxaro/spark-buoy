import assert from 'node:assert/strict';
import test from 'node:test';
import { bindAddress } from '../lib/bind.js';

test('bind defaults to loopback and opt-in accepts only canonical private IPv4 literals', () => {
  assert.equal(bindAddress(), '127.0.0.1');
  for (const address of ['10.1.2.3', '172.16.0.1', '172.31.255.250', '192.168.1.2']) {
    assert.equal(bindAddress(address), address);
  }
  for (const address of ['', '*', 'localhost', '0.0.0.0', '127.0.0.1', '8.8.8.8', '172.15.0.2', '172.32.0.2',
    '100.64.0.2', '10.000.0.1', '192.168.1.256', '192.168.1.2:8080', '192.168.1.2 ', '::', '::ffff:10.1.2.3']) {
    assert.throws(() => bindAddress(address), /literal RFC 1918 IPv4/, address);
  }
});
