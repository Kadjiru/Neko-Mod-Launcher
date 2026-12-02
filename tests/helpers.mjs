import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ModManager } from '../src/core/manager.mjs';
import { crc32 } from '../src/core/archive.mjs';

export async function fixture(hooks = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-test-'));
  const game = path.join(root, 'game'), data = path.join(root, 'data');
  await fs.mkdir(game);
  const manager = await new ModManager(data, hooks).init();
  await manager.registerGame('minecraft', game);
  return { root, game, data, manager, async dispose() { await this.manager.close(); await fs.rm(root, { recursive: true, force: true }); } };
}
export function zip(entries) {
  const local = [], central = []; let offset = 0;
  for (const entry of entries) {
    const filename = Buffer.from(entry.path), data = Buffer.from(entry.data || ''), header = Buffer.alloc(30), directory = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
    header.writeUInt32LE(crc32(data), 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(data.length, 22); header.writeUInt16LE(filename.length, 26);
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8);
    directory.writeUInt32LE(crc32(data), 16); directory.writeUInt32LE(data.length, 20); directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(filename.length, 28); directory.writeUInt32LE(entry.attrs || 0, 38); directory.writeUInt32LE(offset, 42);
    local.push(header, filename, data); central.push(directory, filename); offset += 30 + filename.length + data.length;
  }
  const centralBytes = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBytes, end]);
}
