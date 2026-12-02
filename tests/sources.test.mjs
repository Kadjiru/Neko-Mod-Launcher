import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBytes, prepareModrinth, searchMods } from '../src/sources.mjs';
import { games } from '../src/catalog.mjs';
import { createHash } from 'node:crypto';

test('downloads reject insecure schemes, private addresses and redirect escapes', async () => {
  for (const url of ['http://cdn.modrinth.com/x', 'https://127.0.0.1/x', 'file:///C:/x', 'https://cdn.modrinth.com:8443/x', 'https://user:pass@cdn.modrinth.com/x']) await assert.rejects(fetchBytes(url, ['cdn.modrinth.com']));
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: 'https://localhost/secret' } });
    await assert.rejects(fetchBytes('https://cdn.modrinth.com/x', ['cdn.modrinth.com']));
  } finally { globalThis.fetch = original; }
});
test('Modrinth preparation verifies official hash and refuses dependency gaps', async () => {
  const original = globalThis.fetch; const bytes = Buffer.from('MOCK JAR');
  const release = { version_type: 'release', version_number: 'test', dependencies: [], files: [{ primary: true, filename: 'mod.jar', url: 'https://cdn.modrinth.com/test.jar', hashes: { sha512: createHash('sha512').update(bytes).digest('hex') } }] };
  try {
    globalThis.fetch = async url => {
      const value = String(url);
      if (value.includes('/dep-test/')) return Response.json([{ ...release, dependencies: [{ dependency_type: 'required', project_id: 'required-mod' }] }]);
      if (value.includes('/hash-test/')) return Response.json([{ ...release, files: [{ ...release.files[0], hashes: { sha512: 'a'.repeat(128) } }] }]);
      if (value.includes('/version?')) return Response.json([release]);
      if (value.includes('cdn.modrinth.com')) return new Response(bytes);
      return Response.json({ title: 'Test Mod' });
    };
    const result = await prepareModrinth('good-test', '1.21.1', 'fabric');
    assert.equal(result.data.toString(), 'MOCK JAR');
    await assert.rejects(prepareModrinth('dep-test', '1.21.1', 'fabric'), { code: 'DEPENDENCIES' });
    await assert.rejects(prepareModrinth('hash-test', '1.21.1', 'fabric'));
  } finally { globalThis.fetch = original; }
});
test('source failure is explicit and never produces fabricated search results', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('OFFLINE'); };
    const result = await searchMods(games[0], { query: 'test-offline-unique' });
    assert.deepEqual(result.mods, []); assert.equal(result.statuses[0].status, 'error'); assert.equal(result.total, 0);
  } finally { globalThis.fetch = original; }
});
