import test from 'node:test';
import assert from 'node:assert/strict';
import { readZip } from '../src/core/archive.mjs';
import { safeRelative } from '../src/core/files.mjs';
import { mapPackage } from '../src/core/adapters.mjs';
import { games } from '../src/catalog.mjs';
import { zip } from './helpers.mjs';

test('ZIP extraction verifies bytes, checksum and UTF-8 names', () => {
  const files = readZip(zip([{ path: 'НовыйМод/manifest.json', data: '{"Name":"Mod"}' }, { path: 'НовыйМод/content.json', data: 'DATA' }]));
  assert.equal(files[0].path, 'НовыйМод/manifest.json'); assert.equal(files[1].data.toString(), 'DATA');
  const corrupt = zip([{ path: 'one.jar', data: 'DATA' }]); corrupt[40] ^= 5;
  assert.throws(() => readZip(corrupt));
});
test('traversal, absolute paths, device names, ADS and case aliases are blocked', () => {
  for (const name of ['../outside.jar', 'x/../../a.jar', '/absolute.jar', 'C:\\evil.jar', 'NUL.jar', 'x/COM1.txt', 'x.jar:stream', 'x./one.jar', 'one.jar ', 'a//b.jar', '\\\\server\\share\\file.jar']) assert.throws(() => safeRelative(name), name);
  assert.throws(() => readZip(zip([{ path: 'One.jar' }, { path: 'one.jar' }])));
});
test('ZIP symbolic links, encryption and excessive expansion are rejected', () => {
  assert.throws(() => readZip(zip([{ path: 'link', attrs: 0xa1ff0000 }])));
  const encrypted = zip([{ path: 'x.jar', data: '123' }]); encrypted.writeUInt16LE(0x801, 6); encrypted.writeUInt16LE(0x801, 30 + 5 + 3 + 8);
  assert.throws(() => readZip(encrypted));
  const bomb = zip([{ path: 'x.jar', data: '123' }]); const central = 30 + 5 + 3; bomb.writeUInt32LE(600 * 1024 * 1024, central + 24);
  assert.throws(() => readZip(bomb));
});
test('SMAPI requires manifest and blocks installers and save directories', () => {
  const game = games.find(g => g.id === 'stardewvalley');
  const files = mapPackage(game, 'mod.zip', zip([{ path: 'NewMod/manifest.json', data: '{}' }, { path: 'NewMod/Mod.dll', data: 'CODE' }]));
  assert.deepEqual(files.map(f => f.path), ['Mods/NewMod/manifest.json', 'Mods/NewMod/Mod.dll']);
  assert.throws(() => mapPackage(game, 'mod.zip', zip([{ path: 'NewMod/content.json' }])));
  assert.throws(() => mapPackage(game, 'mod.zip', zip([{ path: 'NewMod/manifest.json' }, { path: 'NewMod/install.exe' }])));
  assert.throws(() => mapPackage(game, 'mod.zip', zip([{ path: 'NewMod/manifest.json' }, { path: 'NewMod/Saves/world' }])));
});
test('Cyberpunk mapper only deploys archive files to its allowed folder', () => {
  const game = games.find(g => g.id === 'cyberpunk2077');
  const files = mapPackage(game, 'mod.zip', zip([{ path: 'archive/pc/mod/Texture.archive', data: 'ARCHIVE' }, { path: 'readme.txt', data: 'README' }]));
  assert.equal(files[0].path, 'archive/pc/mod/Texture.archive');
  assert.throws(() => mapPackage(game, 'mod.zip', zip([{ path: 'bin/x64/plugin.dll' }])));
  assert.throws(() => mapPackage(game, 'same.zip', zip([{ path: 'a/x.archive' }, { path: 'b/x.archive' }])));
});
