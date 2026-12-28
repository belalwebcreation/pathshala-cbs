import test from 'node:test';
import assert from 'node:assert/strict';
import { setTestEnv } from './helpers.js';

setTestEnv();
const { getOnlineUserIds, isUserOnline } = await import('../src/sockets/index.js');

test('presence registry: nobody online before any socket connects', () => {
  assert.deepEqual(getOnlineUserIds(), []);
  assert.equal(isUserOnline('some-user'), false);
});
