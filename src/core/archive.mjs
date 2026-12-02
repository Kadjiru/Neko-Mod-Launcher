import { inflateRawSync } from 'node:zlib';
import { NekoError, safeRelative, pathKey } from './files.mjs';

export const LIMITS = { compressed: 128 * 1024 * 1024, expanded: 512 * 1024 * 1024, entries: 5000, ratio: 300 };
const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc32(buffer) { let n = 0xffffffff; for (const b of buffer) n = table[(n ^ b) & 255] ^ (n >>> 8); return (n ^ 0xffffffff) >>> 0; }

// Read the central directory first. Nothing is written to disk during extraction.
// Only stored/deflated, single-volume ZIPs are accepted. ZIP64 is deliberately
// rejected until there is a streaming implementation with equivalent limits.
export function readZip(buffer) {
  if (buffer.length > LIMITS.compressed || buffer.length < 22) throw new NekoError('ZIP повреждён или превышает лимит 128 МиБ.');
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50 && i + 22 + buffer.readUInt16LE(i + 20) === buffer.length) { end = i; break; }
  }
  if (end < 0) throw new NekoError('Не удалось найти каталог ZIP. RAR/7z пока не поддерживаются.');
  const count = buffer.readUInt16LE(end + 10), size = buffer.readUInt32LE(end + 12), offset = buffer.readUInt32LE(end + 16);
  if (buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6) || count !== buffer.readUInt16LE(end + 8) || count === 65535 || count > LIMITS.entries || offset + size !== end) throw new NekoError('Многотомные, ZIP64 и слишком большие архивы не поддерживаются.');
  const seen = new Set(), result = [];
  let cursor = offset, total = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || buffer.readUInt32LE(cursor) !== 0x02014b50) throw new NekoError('Повреждён каталог ZIP.');
    const flags = buffer.readUInt16LE(cursor + 8), method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16), compressed = buffer.readUInt32LE(cursor + 20), expanded = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28), extraLength = buffer.readUInt16LE(cursor + 30), commentLength = buffer.readUInt16LE(cursor + 32);
    const attrs = buffer.readUInt32LE(cursor + 38), local = buffer.readUInt32LE(cursor + 42);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (next > end || (flags & 1) || ![0, 8].includes(method) || (attrs >>> 16 & 0xf000) === 0xa000 || [compressed, expanded, local].includes(0xffffffff)) throw new NekoError('ZIP содержит ссылку, шифрование или неподдерживаемый формат.');
    const rawName = buffer.subarray(cursor + 46, cursor + 46 + nameLength);
    if (!(flags & 0x800) && rawName.some(v => v > 127)) throw new NekoError('Для неанглийских имён файлов ZIP должен использовать UTF-8.');
    const name = new TextDecoder('utf-8', { fatal: true }).decode(rawName);
    const directory = /[\\/]$/.test(name);
    const relative = safeRelative(directory ? name.slice(0, -1) : name);
    const key = pathKey(relative);
    if (seen.has(key)) throw new NekoError('В архиве есть повторяющиеся имена файлов.');
    seen.add(key);
    if (local + 30 > offset || buffer.readUInt32LE(local) !== 0x04034b50) throw new NekoError('Повреждён заголовок ZIP.');
    const localNameLength = buffer.readUInt16LE(local + 26), localExtraLength = buffer.readUInt16LE(local + 28);
    if (buffer.readUInt16LE(local + 8) !== method || buffer.readUInt16LE(local + 6) !== flags || !buffer.subarray(local + 30, local + 30 + localNameLength).equals(rawName)) throw new NekoError('Заголовки ZIP не совпадают.');
    const start = local + 30 + localNameLength + localExtraLength;
    total += expanded;
    if (start + compressed > offset || total > LIMITS.expanded || expanded > Math.max(1024 * 1024, compressed * LIMITS.ratio)) throw new NekoError('Архив превышает допустимый размер после распаковки.');
    if (!directory) {
      const input = buffer.subarray(start, start + compressed);
      let data;
      try { data = method === 0 ? Buffer.from(input) : inflateRawSync(input, { maxOutputLength: Math.max(1, expanded) }); }
      catch { throw new NekoError('Ошибка распаковки ZIP.'); }
      if (data.length !== expanded || crc32(data) !== expectedCrc) throw new NekoError('Контрольная сумма ZIP не совпадает.');
      result.push({ path: relative, data });
    }
    cursor = next;
  }
  if (cursor !== offset + size || !result.length) throw new NekoError('ZIP пуст или повреждён.');
  return result;
}
