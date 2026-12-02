import test from 'node:test';
import assert from 'node:assert/strict';
import { authorized } from '../src/core/session.mjs';
import { fixture } from './helpers.mjs';
import { ModManager } from '../src/core/manager.mjs';

test('local API rejects missing tokens, different origins, hosts and ports', () => {
  const token = 'a'.repeat(64), origin = 'http://127.0.0.1:47000';
  const request = headers => ({ headers: { host: '127.0.0.1:47000', ...headers } });
  assert.equal(authorized(request({ 'x-neko-token': token }), origin, token), true);
  assert.equal(authorized(request({ 'x-neko-token': token, origin }), origin, token), true);
  for (const headers of [{}, { 'x-neko-token': token.slice(1) }, { 'x-neko-token': 'b'.repeat(64) }, { 'x-neko-token': token, origin: 'https://evil.example' }, { 'x-neko-token': token, host: 'evil.example:47000' }, { 'x-neko-token': token, origin: 'http://127.0.0.1:47001' }]) assert.equal(authorized(request(headers), origin, token), false);
});
test('theme and favorites persist independently of the browser port', async () => {
  const f = await fixture();
  try {
    await f.manager.preferences({ theme: 'sakura', autoTheme: true, version: '1.21.1', loader: 'fabric', favorites: [{ id: 'sodium', source: 'modrinth', title: 'Sodium', url: 'https://modrinth.com/mod/sodium' }] });
    await f.manager.close(); f.manager = await new ModManager(f.data).init();
    assert.equal(f.manager.state.preferences.theme, 'sakura');
    assert.equal(f.manager.state.preferences.favorites[0].id, 'sodium');
    await assert.rejects(f.manager.preferences({ theme: 'invalid', autoTheme: true, version: '', loader: 'fabric', favorites: [] }));
  } finally { await f.dispose(); }
});
