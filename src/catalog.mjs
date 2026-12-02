import { extendCatalog } from './catalog-extra.mjs';
export const games = [
  { id: 'minecraft', name: 'Minecraft', subtitle: 'JAVA EDITION', initials: 'MC', genre: 'Песочница', theme: 'forest', adapter: 'minecraft', sources: ['modrinth', 'curseforge', 'planetminecraft', 'github'], art: 'blocks' },
  { id: 'cyberpunk2077', name: 'Cyberpunk 2077', subtitle: 'NIGHT CITY AWAITS', initials: 'CP', genre: 'RPG', theme: 'neon', adapter: 'cyberpunk', steam: '1091500', nexus: 'cyberpunk2077', sources: ['nexus', 'github'], art: 'city' },
  { id: 'skyrimspecialedition', name: 'Skyrim Special Edition', subtitle: 'THE ELDER SCROLLS V', initials: 'V', genre: 'RPG', theme: 'frost', steam: '489830', nexus: 'skyrimspecialedition', sources: ['nexus', 'afkmods', 'bethesda', 'moddb'], art: 'mountain' },
  { id: 'stardewvalley', name: 'Stardew Valley', subtitle: 'MAKE YOURSELF AT HOME', initials: 'SV', genre: 'Симулятор', theme: 'sakura', adapter: 'stardew', steam: '413150', nexus: 'stardewvalley', sources: ['nexus', 'curseforge', 'github'], art: 'farm' },
  { id: 'baldursgate3', name: "Baldur’s Gate 3", subtitle: 'GATHER YOUR PARTY', initials: 'BG', genre: 'RPG', theme: 'ember', steam: '1086940', nexus: 'baldursgate3', sources: ['nexus', 'modio', 'github'], art: 'moon' },
  { id: 'valheim', name: 'Valheim', subtitle: 'THE TENTH WORLD', initials: 'VH', genre: 'Выживание', theme: 'frost', steam: '892970', community: 'valheim', sources: ['thunderstore', 'nexus'], art: 'mountain' },
  { id: 'lethalcompany', name: 'Lethal Company', subtitle: 'GREAT ASSET TO THE COMPANY', initials: 'LC', genre: 'Кооператив', theme: 'neon', steam: '1966720', community: 'lethal-company', sources: ['thunderstore', 'nexus'], art: 'moon' },
  { id: 'eldenring', name: 'Elden Ring', subtitle: 'RISE, TARNISHED', initials: 'ER', genre: 'Action RPG', theme: 'ember', steam: '1245620', nexus: 'eldenring', sources: ['nexus', 'github'], art: 'tree' },
  { id: 'witcher3', name: 'The Witcher 3', subtitle: 'WILD HUNT', initials: 'W3', genre: 'RPG', theme: 'ember', steam: '292030', nexus: 'witcher3', sources: ['nexus', 'moddb'], art: 'mountain' },
  { id: 'terraria', name: 'Terraria', subtitle: 'DIG. FIGHT. EXPLORE.', initials: 'TR', genre: 'Песочница', theme: 'forest', steam: '105600', sources: ['workshop', 'curseforge', 'github'], art: 'tree' },
  { id: 'sims4', name: 'The Sims 4', subtitle: 'PLAY WITH LIFE', initials: 'S4', genre: 'Симулятор', theme: 'sakura', steam: '1222670', sources: ['curseforge', 'modthesims', 'thesimsresource'], art: 'blocks' },
  { id: 'gtav', name: 'Grand Theft Auto V', subtitle: 'LOS SANTOS', initials: 'V', genre: 'Экшен', theme: 'neon', steam: '271590', sources: ['gta5mods', 'nexus', 'libertycity', 'gtainside'], art: 'city' }
];

export const sources = [
  { id: 'modrinth', name: 'Modrinth', host: 'modrinth.com', mode: 'live', color: '#3ddb98', about: 'Живой поиск и установка JAR для выбранных версии Minecraft и загрузчика.', docs: 'https://docs.modrinth.com/api/' },
  { id: 'thunderstore', name: 'Thunderstore', host: 'thunderstore.io', mode: 'live', color: '#55d0ff', about: 'Живой поиск по сообществу игры. Установка пакетов и BepInEx пока через сайт.', docs: 'https://thunderstore.io/api/docs/' },
  { id: 'nexus', name: 'Nexus Mods', host: 'nexusmods.com', mode: 'website', color: '#ef9b49', about: 'Переход к игре на сайте. API и NXM планируются; доступны ручные загрузка и импорт.', docs: 'https://help.nexusmods.com/article/114-api-acceptable-use-policy' },
  { id: 'curseforge', name: 'CurseForge', host: 'curseforge.com', mode: 'website', color: '#f17a51', about: 'Поиск на сайте. Для интеграции нужны API-ключ и разрешение автора на распространение.', docs: 'https://docs.curseforge.com/' },
  { id: 'workshop', name: 'Steam Workshop', host: 'steamcommunity.com', mode: 'website', color: '#7da7d7', about: 'Открывает поиск Workshop. Подпиской и загрузкой управляет Steam.', docs: 'https://partner.steamgames.com/doc/features/workshop/implementation' },
  { id: 'modio', name: 'mod.io', host: 'mod.io', mode: 'website', color: '#d9bcef', about: 'Каталог на сайте. API будет подключён после получения доступа и проверки игровых правил.', docs: 'https://docs.mod.io/restapiref/' },
  { id: 'gamebanana', name: 'GameBanana', host: 'gamebanana.com', mode: 'website', color: '#f7cf60', about: 'Скины, карты и модификации. Поиск на сайте и ручной импорт.' },
  { id: 'moddb', name: 'Mod DB', host: 'moddb.com', mode: 'website', color: '#d16d62', about: 'Моды и большие конверсии. Поиск на сайте и ручной импорт.' },
  { id: 'github', name: 'GitHub Releases', host: 'github.com', mode: 'website', color: '#d5d7e3', about: 'Поиск репозиториев. Берите собранный мод из Releases, а не архив исходного кода.' },
  { id: 'gta5mods', name: 'GTA5-Mods', host: 'gta5-mods.com', mode: 'website', color: '#77cba1', about: 'Каталог GTA V. В первой версии установка вручную по инструкции автора.' },
  { id: 'planetminecraft', name: 'Planet Minecraft', host: 'planetminecraft.com', mode: 'website', color: '#8cc97a', about: 'Карты, ресурспаки и моды Minecraft. Поиск на сайте.' },
  { id: 'modthesims', name: 'Mod The Sims', host: 'modthesims.info', mode: 'website', color: '#78b5e3', about: 'Моды The Sims. Поиск на сайте.' },
  { id: 'thesimsresource', name: 'The Sims Resource', host: 'thesimsresource.com', mode: 'website', color: '#ef9ac4', about: 'Пользовательский контент The Sims. Загрузка через сайт.' },
  { id: 'bethesda', name: 'Bethesda Creations', host: 'creations.bethesda.net', mode: 'website', color: '#a0b7d6', about: 'Официальный каталог. Установка управляется игрой или сервисом Bethesda.' },
  { id: 'afkmods', name: 'AFK Mods', host: 'afkmods.com', mode: 'website', color: '#b9a489', about: 'Сообщество модификаций Bethesda. Каталог на сайте.' },
  { id: 'libertycity', name: 'LibertyCity', host: 'libertycity.net', mode: 'website', color: '#d5bd69', about: 'Модификации GTA. Поиск на сайте.' },
  { id: 'gtainside', name: 'GTAinside', host: 'gtainside.com', mode: 'website', color: '#81b69e', about: 'Модификации серии GTA. Поиск на сайте.' },
  { id: 'nfsmods', name: 'NFSMods', host: 'nfsmods.xyz', mode: 'website', color: '#ed8f6b', about: 'Моды Need for Speed. Каталог на сайте.' },
  { id: 'racedepartment', name: 'OverTake', host: 'overtake.gg', mode: 'website', color: '#ef6666', about: 'Модификации гоночных симуляторов. Загрузка через сайт.' },
  { id: 'beamng', name: 'BeamNG Repository', host: 'beamng.com', mode: 'website', color: '#eb995d', about: 'Официальный репозиторий BeamNG. Каталог на сайте.' },
  { id: 'factorio', name: 'Factorio Mod Portal', host: 'mods.factorio.com', mode: 'website', color: '#dcb86f', about: 'Официальный портал Factorio. Каталог на сайте.' },
  { id: 'satisfactory', name: 'ficsit.app', host: 'ficsit.app', mode: 'website', color: '#f8ad53', about: 'Сообщество Satisfactory. Каталог на сайте.' },
  { id: 'paradox', name: 'Paradox Mods', host: 'mods.paradoxplaza.com', mode: 'website', color: '#a2b0da', about: 'Каталог Paradox. Установка через поддерживаемую игрой систему.' }
];

extendCatalog(games,sources);

export function sourceUrl(source, game, query = '') {
  const q = encodeURIComponent([game?.name, query].filter(Boolean).join(' '));
  if (source.id === 'modrinth') return `https://modrinth.com/mods?q=${encodeURIComponent(query)}`;
  if (source.id === 'thunderstore' && game?.community) return `https://thunderstore.io/c/${game.community}/?q=${encodeURIComponent(query)}`;
  if (source.id === 'nexus' && game?.nexus) return `https://www.nexusmods.com/${game.nexus}/mods/`;
  if (source.id === 'workshop') return `https://steamcommunity.com/workshop/browse/?searchtext=${q}${game?.steam ? `&appid=${game.steam}` : ''}`;
  if (source.id === 'github') return `https://github.com/search?q=${q}+mod&type=repositories`;
  if (source.id === 'gamebanana') return `https://gamebanana.com/search?_sSearchString=${q}`;
  if (source.id === 'moddb') return `https://www.moddb.com/search?q=${q}`;
  if (source.id === 'curseforge' && game?.id === 'minecraft') return `https://www.curseforge.com/minecraft/search?class=mc-mods&search=${encodeURIComponent(query)}`;
  return `https://${source.host}/`;
}
