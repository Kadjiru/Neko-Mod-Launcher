import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export class NekoError extends Error {
  constructor(message, code = 'INVALID', details) { super(message); this.code = code; this.details = details; }
}
export const sha256 = data => createHash('sha256').update(data).digest('hex');
export async function exists(file) { try { await fs.lstat(file); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } }

// Deliberately use Windows rules on every OS: packages remain portable and
// cannot alias files through case, trailing dots, ADS, or reserved device names.
export function safeRelative(input) {
  if (typeof input !== 'string' || !input || input.length > 220 || /[\x00-\x1f<>:"|?*]/.test(input) || /^[\\/]/.test(input)) throw new NekoError('Небезопасное имя файла в моде.');
  const normalized = input.replaceAll('\\', '/').normalize('NFC');
  const segments = normalized.split('/');
  if (segments.some(s => !s || s === '.' || s === '..' || /[. ]$/.test(s) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s))) throw new NekoError('Путь мода выходит за разрешённую папку или содержит запрещённое имя.');
  return segments.join('/');
}
export const pathKey = p => safeRelative(p).toLocaleLowerCase('en-US');
export function inside(root, relative) {
  const result = path.resolve(root, safeRelative(relative));
  const diff = path.relative(root, result);
  if (diff.startsWith('..') || path.isAbsolute(diff)) throw new NekoError('Выход за пределы папки игры.');
  return result;
}

export async function noLinks(absolute, allowMissing = true) {
  const resolved = path.resolve(absolute);
  const parsed = path.parse(resolved);
  let current = parsed.root;
  for (const part of resolved.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) throw new NekoError('Ссылки и junction в путях установки не поддерживаются.', 'LINK');
    } catch (e) { if (e.code === 'ENOENT' && allowMissing) break; throw e; }
  }
  return resolved;
}
export async function readHash(file) {
  await noLinks(file);
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile()) throw new NekoError('Вместо обычного файла обнаружена папка или ссылка.');
    return sha256(await fs.readFile(file));
  } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

export async function atomicWrite(file, data) {
  await noLinks(file);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await noLinks(file);
  const temporary = path.join(path.dirname(file), `.neko-${randomUUID()}.tmp`);
  const handle = await fs.open(temporary, 'wx');
  try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
  try { await fs.rename(temporary, file); } catch (e) { await fs.rm(temporary, { force: true }); throw e; }
}
export async function writeJson(file, value) { await atomicWrite(file, JSON.stringify(value, null, 2)); }
export async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT' && fallback !== undefined) return structuredClone(fallback); throw new NekoError(`Не удалось прочитать ${path.basename(file)}. Операция остановлена: данные нельзя сбрасывать автоматически.`, 'STATE'); }
}
