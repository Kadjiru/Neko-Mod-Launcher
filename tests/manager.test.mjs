import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixture, zip } from './helpers.mjs';
import { ModManager } from '../src/core/manager.mjs';
import { readJson } from '../src/core/files.mjs';

test('install, persist, uninstall: original bytes and unrelated game files survive', async () => {
  const f = await fixture();
  try {
    await fs.mkdir(path.join(f.game, 'mods'));
    await fs.writeFile(path.join(f.game, 'mods', 'demo.jar'), 'ORIGINAL');
    await fs.mkdir(path.join(f.game, 'saves'));
    await fs.writeFile(path.join(f.game, 'saves', 'world.dat'), 'SAVE');
    await fs.writeFile(path.join(f.game, 'game.exe'), 'GAME');
    const plan = await f.manager.prepare('minecraft', 'demo.jar', Buffer.from('MOD'));
    assert.equal(plan.replacements, 1);
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'demo.jar'), 'utf8'), 'ORIGINAL');
    await f.manager.install(plan.id);
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'demo.jar'), 'utf8'), 'MOD');
    assert.equal((await f.manager.verify()).results[0].status, 'ok');
    await f.manager.close();
    f.manager = await new ModManager(f.data).init();
    await f.manager.uninstall(plan.id);
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'demo.jar'), 'utf8'), 'ORIGINAL');
    assert.equal(await fs.readFile(path.join(f.game, 'saves', 'world.dat'), 'utf8'), 'SAVE');
    assert.equal(await fs.readFile(path.join(f.game, 'game.exe'), 'utf8'), 'GAME');
    assert.equal(f.manager.state.installed.length, 0);
    assert.equal(f.manager.state.history.length, 2);
  } finally { await f.dispose(); }
});
test('new files are removed without touching other mods', async () => {
  const f = await fixture();
  try {
    await fs.mkdir(path.join(f.game, 'mods'));
    await fs.writeFile(path.join(f.game, 'mods', 'unmanaged.jar'), 'KEEP');
    const plan = await f.manager.prepare('minecraft', 'new.jar', Buffer.from('NEW'));
    await f.manager.install(plan.id); await f.manager.uninstall(plan.id);
    await assert.rejects(fs.access(path.join(f.game, 'mods', 'new.jar')));
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'unmanaged.jar'), 'utf8'), 'KEEP');
  } finally { await f.dispose(); }
});
test('changed file blocks the entire uninstall before any deletion', async () => {
  const f = await fixture();
  try {
    const plan = await f.manager.prepare('minecraft', 'two.zip', zip([{ path: 'one.jar', data: 'ONE' }, { path: 'two.jar', data: 'TWO' }]));
    await f.manager.install(plan.id);
    await fs.writeFile(path.join(f.game, 'mods', 'two.jar'), 'USER EDIT');
    await assert.rejects(f.manager.uninstall(plan.id), { code: 'CHANGED' });
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'one.jar'), 'utf8'), 'ONE');
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'two.jar'), 'utf8'), 'USER EDIT');
    assert.equal((await f.manager.verify()).results[0].status, 'changed');
  } finally { await f.dispose(); }
});
test('stale plan never overwrites a change made after review', async () => {
  const f = await fixture();
  try {
    const plan = await f.manager.prepare('minecraft', 'new.jar', Buffer.from('MOD'));
    await fs.mkdir(path.join(f.game, 'mods'));
    await fs.writeFile(path.join(f.game, 'mods', 'new.jar'), 'EXTERNAL');
    await assert.rejects(f.manager.install(plan.id), { code: 'CHANGED' });
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'new.jar'), 'utf8'), 'EXTERNAL');
  } finally { await f.dispose(); }
});
test('competing plans cannot overwrite each other, including Windows case aliases', async () => {
  const f = await fixture();
  try {
    const a = await f.manager.prepare('minecraft', 'same.jar', Buffer.from('A'));
    const b = await f.manager.prepare('minecraft', 'SAME.jar', Buffer.from('B'));
    const results = await Promise.allSettled([f.manager.install(a.id), f.manager.install(b.id)]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    assert.equal(results[1].reason.code, 'CONFLICT');
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'same.jar'), 'utf8'), 'A');
  } finally { await f.dispose(); }
});
test('fault midway through install restores existing and new files', async () => {
  const f = await fixture({ afterChange(i) { if (i === 1) throw new Error('SIMULATED IO FAILURE'); } });
  try {
    await fs.mkdir(path.join(f.game, 'mods'));
    await fs.writeFile(path.join(f.game, 'mods', 'one.jar'), 'ORIGINAL');
    const plan = await f.manager.prepare('minecraft', 'two.zip', zip([{ path: 'one.jar', data: 'ONE' }, { path: 'two.jar', data: 'TWO' }]));
    await assert.rejects(f.manager.install(plan.id), /SIMULATED/);
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'one.jar'), 'utf8'), 'ORIGINAL');
    await assert.rejects(fs.access(path.join(f.game, 'mods', 'two.jar')));
    assert.equal(f.manager.state.installed.length, 0);
  } finally { await f.dispose(); }
});
test('corrupt backup blocks uninstall without removing the mod', async () => {
  const f = await fixture();
  try {
    await fs.mkdir(path.join(f.game, 'mods'));
    await fs.writeFile(path.join(f.game, 'mods', 'one.jar'), 'ORIGINAL');
    const plan = await f.manager.prepare('minecraft', 'one.jar', Buffer.from('MOD'));
    await f.manager.install(plan.id);
    const backup = f.manager.state.installed[0].files[0].originalBackup;
    await fs.writeFile(path.join(f.data, backup), 'CORRUPT');
    await assert.rejects(f.manager.uninstall(plan.id), { code: 'BACKUP' });
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'one.jar'), 'utf8'), 'MOD');
  } finally { await f.dispose(); }
});
test('directory junction inside game cannot redirect deployment', async t => {
  const f = await fixture();
  try {
    const outside = path.join(f.root, 'outside'); await fs.mkdir(outside);
    try { await fs.symlink(outside, path.join(f.game, 'mods'), process.platform === 'win32' ? 'junction' : 'dir'); }
    catch (e) { if (e.code === 'EPERM') { t.skip('Current Windows sandbox forbids creation of junctions.'); return; } throw e; }
    await assert.rejects(f.manager.prepare('minecraft', 'demo.jar', Buffer.from('MOD')), { code: 'LINK' });
    assert.deepEqual(await fs.readdir(outside), []);
  } finally { await f.dispose(); }
});
test('invalid database fails closed and is not replaced', async () => {
  const f = await fixture();
  try {
    await f.manager.close(); await fs.writeFile(path.join(f.data, 'state.json'), '{corrupt');
    const broken = new ModManager(f.data);
    await assert.rejects(broken.init(), { code: 'STATE' });
    await broken.close();
    assert.equal(await fs.readFile(path.join(f.data, 'state.json'), 'utf8'), '{corrupt');
  } finally { await f.dispose(); }
});
test('two managers cannot hold the same data directory', async () => {
  const f = await fixture();
  try { await assert.rejects(new ModManager(f.data).init(), { code: 'LOCKED' }); } finally { await f.dispose(); }
});
test('unsupported game and overlapping data/game roots are refused', async () => {
  const f = await fixture();
  try {
    await assert.rejects(f.manager.registerGame('eldenring', f.game));
    await assert.rejects(f.manager.registerGame('minecraft', f.data));
    await assert.rejects(f.manager.registerGame('minecraft', f.root));
  } finally { await f.dispose(); }
});
test('process crash leaves a journal that rolls back on the next start', async () => {
  const f = await fixture();
  try {
    await fs.mkdir(path.join(f.game, 'mods'));
    await fs.writeFile(path.join(f.game, 'mods', 'one.jar'), 'ORIGINAL');
    await f.manager.close();
    const script = fileURLToPath(new URL('./simulate-crash.mjs', import.meta.url));
    const child = spawn(process.execPath, [script, f.data], { stdio: 'pipe', windowsHide: true });
    let stderr = ''; child.stderr.on('data', c => stderr += c);
    const exitCode = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
    assert.equal(exitCode, 71, stderr);
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'one.jar'), 'utf8'), 'CRASHED MOD');
    f.manager = await new ModManager(f.data).init();
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'one.jar'), 'utf8'), 'ORIGINAL');
    assert.equal(f.manager.state.installed.length, 0);
    assert.equal(f.manager.recovery[0].status, 'restored');
    const journals = await fs.readdir(path.join(f.data, 'transactions'));
    assert.equal((await readJson(path.join(f.data, 'transactions', journals[0], 'journal.json'))).status, 'rolled-back');
  } finally { await f.dispose(); }
});
test('recovery preserves external edits and blocks further deployment', async () => {
  const f = await fixture();
  try {
    await fs.mkdir(path.join(f.game, 'mods')); await fs.writeFile(path.join(f.game, 'mods', 'one.jar'), 'ORIGINAL'); await f.manager.close();
    const child = spawn(process.execPath, [fileURLToPath(new URL('./simulate-crash.mjs', import.meta.url)), f.data], { stdio: 'ignore', windowsHide: true });
    await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
    await fs.writeFile(path.join(f.game, 'mods', 'one.jar'), 'USER EDIT AFTER CRASH');
    f.manager = await new ModManager(f.data).init();
    assert.equal(f.manager.recovery[0].status, 'blocked');
    await assert.rejects(f.manager.prepare('minecraft', 'other.jar', Buffer.from('MOD')), { code: 'RECOVERY' });
    assert.equal(await fs.readFile(path.join(f.game, 'mods', 'one.jar'), 'utf8'), 'USER EDIT AFTER CRASH');
  } finally { await f.dispose(); }
});
