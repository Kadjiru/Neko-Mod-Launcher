import path from 'node:path';
import { readZip } from './archive.mjs';
import { NekoError, safeRelative, pathKey } from './files.mjs';
import { additionalAdapters, mapAdditional } from './adapter-recipes.mjs';

export const adapters = {
  ...additionalAdapters,
  minecraft: { title: 'Minecraft · JAR', rootHint: 'Папка экземпляра Minecraft, где находится папка mods. Нужен уже установленный Fabric / Forge / NeoForge / Quilt.', prefix: 'mods/', accepts: '.jar,.zip', requirement: 'Установите нужный загрузчик отдельно. Версия и загрузчик должны совпадать с модом.' },
  stardew: { title: 'Stardew Valley · SMAPI', rootHint: 'Корневая папка Stardew Valley с уже установленным SMAPI.', prefix: 'Mods/', accepts: '.zip', requirement: 'Нужен SMAPI. Зависимости сторонних ZIP-модов проверяйте по странице автора.' },
  cyberpunk: { title: 'Cyberpunk 2077 · archive', rootHint: 'Корневая папка Cyberpunk 2077. Поддерживаются только обычные archive-моды.', prefix: 'archive/pc/mod/', accepts: '.archive,.zip', requirement: 'Только .archive. REDmod, redscript, CET и RED4ext требуют других адаптеров.' }
};
export function mapPackage(game, filename, data) {
  if(additionalAdapters[game.adapter]) return mapAdditional(game,filename,data);
  const adapter = adapters[game.adapter];
  if (!adapter) throw new NekoError('Для этой игры пока доступен только поиск на сайтах.');
  filename = safeRelative(path.basename(filename));
  const extension = path.extname(filename).toLowerCase();
  let files = extension === '.zip' ? readZip(data) : [{ path: filename, data }];
  const result = [], seen = new Set();
  for (const file of files) {
    let relative = file.path;
    if (/\.(md|txt|png|jpg|jpeg|gif|webp|pdf)$/i.test(relative) && game.adapter !== 'stardew') continue;
    if (game.adapter === 'minecraft') {
      if (!relative.toLowerCase().endsWith('.jar')) throw new NekoError('Minecraft: этот адаптер устанавливает только JAR-моды.');
      relative = `mods/${safeRelative(path.posix.basename(relative))}`;
    } else if (game.adapter === 'stardew') {
      if (extension !== '.zip') throw new NekoError('Для SMAPI нужен ZIP-архив.');
      relative = relative.replace(/^mods\//i, '');
      if (/\.(exe|bat|cmd|ps1|vbs|msi|com|scr|lnk|sys)$/i.test(relative)) throw new NekoError('Архив содержит исполняемый установщик или скрипт. Он не будет запущен или установлен.');
      if (/(^|\/)(saves?|savegames?|screenshots?|backups?)(\/|$)/i.test(relative)) throw new NekoError('Пакет содержит защищённую папку сохранений или резервных копий.');
      relative = `Mods/${relative}`;
    } else if (game.adapter === 'cyberpunk') {
      if (!relative.toLowerCase().endsWith('.archive')) throw new NekoError('Этот адаптер Cyberpunk поддерживает только .archive.');
      relative = `archive/pc/mod/${safeRelative(path.posix.basename(relative))}`;
    }
    relative = safeRelative(relative);
    if (seen.has(pathKey(relative))) throw new NekoError('После сопоставления путей два файла мода совпадают.');
    seen.add(pathKey(relative));
    result.push({ path: relative, data: file.data });
  }
  if (!result.length) throw new NekoError('В пакете нет поддерживаемых файлов.');
  if (game.adapter === 'stardew' && !result.some(f => /^Mods\/[^/]+\/manifest\.json$/i.test(f.path))) throw new NekoError('Не найден manifest.json в папке SMAPI-мода. Неизвестная структура ZIP: установка остановлена.');
  return result;
}
