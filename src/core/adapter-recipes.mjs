import path from 'node:path';
import { readZip } from './archive.mjs';
import { NekoError, safeRelative, pathKey } from './files.mjs';
export const additionalAdapters={
  bepinex:{title:'BepInEx · пакеты и плагины',prefix:'BepInEx/',accepts:'.zip,.dll',rootHint:'Корневая папка игры. Для плагинов нужен соответствующий BepInEx; пакеты BepInExPack могут включать загрузчик.',requirement:'Версия BepInEx, Mono/IL2CPP и архитектура должны соответствовать игре. DLL — исполняемый код автора мода.'},
  melonloader:{title:'MelonLoader · Mods',prefix:'Mods/',accepts:'.zip,.dll',rootHint:'Корневая папка игры с уже установленным MelonLoader.',requirement:'Нужен подходящий MelonLoader. Установщик загрузчика не запускается автоматически.'},
  unreal:{title:'Unreal Engine · PAK',prefix:'Content/Paks/~mods/',accepts:'.zip,.pak,.ucas,.utoc',rootHint:'Корневая папка игры. Путь Paks определяется рецептом конкретной игры.',requirement:'Нужна поддержка сторонних PAK этой версией игры. IoStore-пакеты должны включать все необходимые .utoc/.ucas/.pak.'},
  skyrim:{title:'Bethesda · Data',prefix:'Data/',accepts:'.zip,.esp,.esm,.esl,.bsa',rootHint:'Корневая папка игры с папкой Data.',requirement:'ZIP с FOMOD требует выбора вариантов и не устанавливается этим рецептом. Плагины нужно активировать и упорядочить в поддерживаемой игрой системе.'},
  bg3:{title:'Baldur’s Gate 3 · PAK',prefix:'Mods/',accepts:'.zip,.pak',rootHint:'Папка профиля Baldur’s Gate 3 в LocalAppData/Larian Studios, внутри которой находится Mods. Это не папка Steam.',requirement:'Проверь версию игры и требования автора. Активация мода выполняется через менеджер модов игры.'},
  witcher:{title:'The Witcher · Mods и DLC',prefix:'Mods/',accepts:'.zip',rootHint:'Корневая папка игры.',requirement:'Скриптовые конфликты могут требовать слияния отдельно. Автоматического слияния скриптов нет.'},
  sims4:{title:'The Sims 4 · Mods',prefix:'Mods/',accepts:'.zip,.package,.ts4script',rootHint:'Папка Documents/Electronic Arts/The Sims 4, внутри которой находится Mods.',requirement:'Нужно разрешить пользовательские и скриптовые моды в настройках игры. .ts4script остаётся цельным файлом.'},
  ksp:{title:'Kerbal Space Program · GameData',prefix:'GameData/',accepts:'.zip',rootHint:'Корневая папка KSP.',requirement:'Пакет должен содержать папку GameData. Проверь версию KSP и требования автора.'},
  terraria:{title:'tModLoader · TMOD',prefix:'Mods/',accepts:'.zip,.tmod',rootHint:'Папка профиля tModLoader с папкой Mods.',requirement:'Нужен tModLoader. Для обычной Terraria этот формат не подходит.'},
  factorio:{title:'Factorio · ZIP',prefix:'mods/',accepts:'.zip',rootHint:'Папка профиля Factorio с папкой mods.',requirement:'ZIP остаётся архивом, как требует Factorio. Версия и зависимости мода должны соответствовать игре.'},
  generic:{title:'Настраиваемая папка Mods',prefix:'Mods/',accepts:'.zip',rootHint:'Корневая папка игры, для которой автор мода явно указал установку в Mods.',requirement:'Универсальный рецепт копирует файлы в Mods. Он не подтверждает, что неизвестная игра загружает этот формат; сверяйся с инструкцией автора.'}
};
const executable=/\.(exe|bat|cmd|ps1|vbs|msi|com|scr|lnk|sys|reg)$/i;
const protectedFolder=/(^|\/)(saves?|savegames?|screenshots?|backups?)(\/|$)/i;
const documentFile=/(^|\/)(readme[^/]*|license[^/]*|icon\.png)$/i;
export function mapAdditional(game,filename,data) {
  const recipe=additionalAdapters[game.adapter]; if(!recipe)throw new NekoError('Выбери подходящий способ установки в настройках игры.');
  const extension=path.extname(filename).toLowerCase();
  if(game.adapter==='factorio') {
    if(extension!=='.zip')throw new NekoError('Factorio использует ZIP-архивы модов.');
    const checked=readZip(data);
    if(!checked.some(f=>/^[^/]+\/info\.json$/i.test(f.path)))throw new NekoError('В архиве не найден info.json Factorio.');
    return [{path:`mods/${safeRelative(path.basename(filename))}`,data}];
  }
  const files=extension==='.zip'?readZip(data):[{path:safeRelative(path.basename(filename)),data}];
  const result=[], seen=new Set();
  const push=(relative,bytes)=>{relative=safeRelative(relative);if(seen.has(pathKey(relative)))throw new NekoError('После преобразования путей файлы совпадают.');seen.add(pathKey(relative));result.push({path:relative,data:bytes});};
  for(const file of files) {
    let p=file.path;
    if(executable.test(p)||protectedFolder.test(p))throw new NekoError('Пакет содержит установщик, командный файл или защищённую папку. Установка остановлена.');
    if((documentFile.test(p)||game.adapter==='bepinex'&&/^manifest\.json$/i.test(p))&&!/^.*\/(plugins|core|patchers)\//i.test(p))continue;
    if(game.adapter==='bepinex') {
      p=p.replace(/^BepInExPack[^/]*\//i,'');
      if(/^BepInEx\/(core|plugins|patchers|config)\//i.test(p)) push(p,file.data);
      else if(/^(winhttp\.dll|doorstop_config\.ini|\.doorstop_version)$/i.test(p))push(p,file.data);
      else if(/^BepInEx\//i.test(p))throw new NekoError('Неизвестная структура пакета BepInEx.');
      else {p=p.replace(/^plugins\//i,'');push(`BepInEx/plugins/${p}`,file.data);}
    } else if(game.adapter==='unreal') {
      if(!/\.(pak|ucas|utoc|sig)$/i.test(p))throw new NekoError('Рецепт Unreal принимает только PAK/UCAS/UTOC/SIG.');
      if(!game.modFolder)throw new NekoError('Укажи подтверждённую папку Content/Paks/~mods для этой игры.');
      push(`${game.modFolder.replace(/\/$/,'')}/${path.posix.basename(p)}`,file.data);
    } else if(game.adapter==='skyrim') {
      if(/(^|\/)fomod\//i.test(p))throw new NekoError('FOMOD требует выбора варианта установки. Такой пакет пока нельзя устанавливать автоматически.');
      p=p.replace(/^Data\//i,'');
      if(/(^|\/)SKSE\/Plugins\//i.test(p)||/\.(esp|esm|esl|bsa|ba2|nif|dds|pex|psc|hkx|wav|xwm|fuz|strings|dlstrings|ilstrings|ini|json|toml|xml|txt|swf|tri|bgsm|bgem)$/i.test(p))push(`Data/${p}`,file.data);
      else throw new NekoError(`Неподдерживаемый файл Data: ${p}`);
    } else if(game.adapter==='witcher') {
      if(/^DLC\//i.test(p))push(p,file.data);
      else {p=p.replace(/^Mods\//i,'');if(!/^mod[^/]+\//i.test(p))throw new NekoError('Ожидается папка modName внутри Mods.');push(`Mods/${p}`,file.data);}
    } else if(game.adapter==='ksp') {
      const match=p.match(/(?:^|\/)GameData\/(.+)$/i);if(!match)throw new NekoError('В пакете KSP есть файлы вне GameData.');push(`GameData/${match[1]}`,file.data);
    } else if(game.adapter==='sims4') {
      if(!/\.(package|ts4script)$/i.test(p))throw new NekoError('Рецепт The Sims принимает только .package и .ts4script.');push(`Mods/${p.replace(/^Mods\//i,'')}`,file.data);
    } else if(game.adapter==='bg3') {
      if(!/\.pak$/i.test(p))throw new NekoError('Baldur’s Gate 3: ожидается PAK.');push(`Mods/${path.posix.basename(p)}`,file.data);
    } else if(game.adapter==='terraria') {
      if(!/\.tmod$/i.test(p))throw new NekoError('tModLoader: ожидается .tmod.');push(`Mods/${path.posix.basename(p)}`,file.data);
    } else if(game.adapter==='melonloader') {p=p.replace(/^Mods\//i,'');push(`Mods/${p}`,file.data);}
    else {p=p.replace(/^Mods\//i,'');push(`Mods/${p}`,file.data);}
  }
  if(!result.length)throw new NekoError('В пакете нет файлов для выбранного способа установки.');
  return result;
}
