const $ = (s, root = document) => root.querySelector(s);
const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const token = location.hash.slice(1) || sessionStorage.getItem('neko-token') || '';
if (location.hash) { sessionStorage.setItem('neko-token', token); history.replaceState(null, '', '/'); }
const state = { view: 'discover', selected: 'minecraft', query: '', modQuery: '', source: 'all', sort: 'downloads', offset: 0, version: stored('neko-version', ''), loader: stored('neko-loader', 'fabric'), theme: stored('neko-theme', 'neon'), autoTheme: stored('neko-auto-theme', false), favorites: stored('neko-favorites', []), catalog: null, results: null, loading: false, searchId: 0, busy: false, modal: null };
const themes = [
  { id: 'neon', name: 'Neon Tokyo', sub: 'Ночной город · киберпанк', colors: ['#b797ff', '#74d9d2', '#242033'] },
  { id: 'sakura', name: 'Sakura Dreams', sub: 'Весна · уют · аниме', colors: ['#eea3c8', '#c9b7ee', '#322331'] },
  { id: 'frost', name: 'Frostbound', sub: 'Север · фэнтези · лёд', colors: ['#91cbe8', '#91d9bd', '#202c3c'] },
  { id: 'ember', name: 'Crimson Eclipse', sub: 'Тёмное фэнтези · пламя', colors: ['#eca17e', '#e0bc6c', '#352727'] },
  { id: 'forest', name: 'Pixel Forest', sub: 'Природа · пиксели · приключения', colors: ['#9ac99a', '#e2ce93', '#27332c'] }
];
const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  game: '<path d="M7 8h10c3 0 5 9 3 11-1 1-4-2-5-3H9c-1 1-4 4-5 3-2-2 0-11 3-11Z"/><path d="M8 10v5m-2.5-2.5h5M16 11h.01M18 14h.01"/>',
  box: '<path d="m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v9M8 5l9 5"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/><path d="m8 12 3 3 5-6"/>',
  settings: '<path d="m9 3-1 3-3 1-2 4 2 2v3l4 3 3-1 3 1 4-3v-3l2-2-2-4-3-1-1-3z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  external: '<path d="M14 3h7v7m-9 2 9-9M10 5H4v15h15v-6"/>',
  check: '<path d="m5 12 4 4L20 5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 1-4c-2-2 2-3 4-3 4 0 2-11-7-11Z"/><path d="M7 10h.01M10 6h.01M15 7h.01M6 14h.01"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
  folder: '<path d="M3 5h7l2 3h9v12H3z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>'
};
const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.box}</svg>`;
const game = () => state.catalog.games.find(g => g.id === state.selected);
const connected = () => state.catalog.state.games.find(g => g.id === state.selected);
const bytes = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} МиБ` : `${Math.ceil(n / 1024)} КиБ`;
const number = n => Intl.NumberFormat('ru', { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
async function api(route, options = {}) {
  const headers = { 'x-neko-token': token, ...options.headers };
  if (options.json) { headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(options.json); }
  const response = await fetch(`/api/${route}`, { ...options, headers });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Не удалось выполнить действие.');
  return data;
}
function toast(message, error = false) {
  const el = document.createElement('div'); el.className = `toast ${error ? 'error' : ''}`; el.innerHTML = `${icon(error ? 'info' : 'check')}<span>${h(message)}</span>`;
  $('#toast-root').append(el); setTimeout(() => el.remove(), 7000);
}
async function busy(task) {
  if (state.busy) return;
  state.busy = true; document.body.classList.add('busy');
  try { return await task(); } catch (e) { toast(e.message, true); }
  finally { state.busy = false; document.body.classList.remove('busy'); }
}
function setTheme(id, save = true) {
  state.theme = id; document.documentElement.dataset.theme = id;
  if (save) localStorage.setItem('neko-theme', JSON.stringify(id));
  if (save && state.catalog) persistPreferences();
}
let preferenceTimer;
function persistPreferences() {
  clearTimeout(preferenceTimer);
  preferenceTimer = setTimeout(() => api('preferences', { method: 'POST', json: { theme: state.theme, autoTheme: state.autoTheme, version: state.version, loader: state.loader, favorites: state.favorites } }).catch(e => toast(`Настройки не сохранены: ${e.message}`, true)), 200);
}
function gameArt(g) {
  const colors = { neon: ['#252543', '#ad7ca6', '#edbd80'], sakura: ['#443b52', '#b38c9d', '#f6d6b3'], frost: ['#1d3342', '#6a99a6', '#c4ded9'], forest: ['#263a39', '#8da48a', '#e6d2a6'], ember: ['#403631', '#a58262', '#efd5a0'] }[g.theme];
  const [bg, mid, light] = colors;
  let shape;
  if (g.art === 'city') shape = `<path d="M0 120h20V58h30v62h14V31h28v89h18V64h23v56h19V17h35v103h20V76h32v44h32V48h25v122H0" fill="${mid}" opacity=".6"/><path d="M72 48h4v58m84-75h3v65m-50-20h16m85 22h13" stroke="${light}" opacity=".8"/>`;
  else if (g.art === 'blocks' || g.art === 'farm') shape = `<path d="M0 124h37v-22h42V79h42v22h36V68h36v25h35v26h34v-19h38v65H0" fill="${mid}"/><path d="M37 102h42v8H37m78-31h41v8h-41m42-19h36v8h-36m36 25h35v8h-35" fill="${light}" opacity=".55"/><path d="M205 46v44m-21-19h42M52 45v34m-15-19h30" stroke="${mid}" stroke-width="12"/>`;
  else if (g.art === 'tree') shape = `<path d="m148 22 9 31 27 17-28-4 22 28-23-15 8 41h-25l4-38-27 14 25-30-29 6 28-21z" fill="${light}" opacity=".6"/><path d="M0 134q70-38 143-14t157 0v50H0" fill="${mid}" opacity=".7"/>`;
  else if (g.art === 'moon') shape = `<circle cx="155" cy="68" r="34" fill="${light}" opacity=".4"/><path d="m0 147 65-45 40 17 51-33 50 26 39-14 55 32v40H0" fill="${mid}" opacity=".75"/><path d="m142 116 6-54 7-18 6 19 7 54z" fill="${bg}"/>`;
  else shape = `<path d="m0 155 57-82 28 25 55-73 49 69 30-35 81 96" fill="${mid}" opacity=".65"/><path d="m115 60 25-35 25 35-23-10-9 9-9-6z" fill="${light}" opacity=".55"/><path d="m0 170 60-52 46 29 67-51 61 44 66-19v49" fill="${bg}" opacity=".7"/>`;
  return `<svg class="game-art" viewBox="0 0 300 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="300" height="170" fill="${bg}"/><circle cx="235" cy="32" r="18" fill="${light}" opacity=".5"/>${shape}<path d="M20 29h18m-9-9v18" stroke="${light}" opacity=".4"/><text x="19" y="149" fill="${light}" font-family="Georgia,serif" font-size="49" font-weight="bold" letter-spacing="-3">${h(g.initials)}</text></svg>`;
}
function navButton(view, name, i, extra = '') { return `<button class="nav-item ${state.view === view ? 'active' : ''}" data-view="${view}">${icon(i)}<span>${name}</span>${extra}</button>`; }
function render() {
  const installed = state.catalog.state.installed;
  $('#app').innerHTML = `<aside class="sidebar">
    <a href="#" class="brand" data-view="discover"><span class="logo-mark">N</span><span>neko<span class="brand-dot">.</span><small>MOD LAUNCHER</small></span></a>
    <div class="workspace-label">ТВОЯ ВСЕЛЕННАЯ <span>01</span></div>
    <nav aria-label="Основная навигация">
      ${navButton('discover', 'Обзор', 'grid')}${navButton('games', 'Мои игры', 'game', `<b>${state.catalog.state.games.length}</b>`)}${navButton('mods', 'Мои моды', 'box', installed.length ? `<b>${installed.length}</b>` : '')}${navButton('favorites', 'Избранное', 'heart')}
      <div class="nav-divider"></div>${navButton('sources', 'Источники', 'globe')}${navButton('security', 'Защита файлов', 'shield')}
    </nav>
    <div class="sidebar-bottom"><div class="neko-note"><div class="note-symbol">✦</div><strong>Новая игра.<br>Твоя версия.</strong><p>Маленькие моды.<br>Большие приключения.</p></div>${navButton('settings', 'Настройки', 'settings')}<div class="sidebar-version"><span class="online-dot"></span> LOCAL FIRST <span>v0.1.0 α</span></div></div>
  </aside>
  <div class="shell"><header class="topbar"><div class="breadcrumb">Моя вселенная <span>/</span> <b>${({ discover: 'Обзор', games: 'Мои игры', mods: 'Мои моды', favorites: 'Избранное', sources: 'Источники', security: 'Защита файлов', settings: 'Настройки' })[state.view]}</b></div><div class="top-actions"><button class="icon-button" data-action="themes" aria-label="Выбрать тему">${icon('palette')}</button><span class="local-pill"><span class="online-dot"></span> На твоём компьютере</span><div class="avatar" title="Локальный профиль Каджи">K<span></span></div></div></header>
  <main id="main">${renderView()}</main><footer><span>СОЗДАЙ СВОЮ ВЕРСИЮ ИГРЫ.</span><span>neko. <span class="footer-star">✦</span> MADE FOR PLAYERS</span></footer></div>`;
  if (state.view === 'discover') { renderModResults(); }
}
function renderView() {
  if (state.view === 'discover') return renderDiscover();
  if (state.view === 'games') return `<div class="page-title"><div><div class="eyebrow">YOUR NEXT ADVENTURE</div><h1>Твоя библиотека</h1><p>Подключи игру, чтобы управлять её модами.</p></div><button class="button" data-action="scan">${icon('search')} Найти игры Steam</button></div><div class="game-grid">${state.catalog.games.map(renderGameCard).join('')}</div><div class="notice">${icon('info')}В каталоге 12 игр. Подключение папки и установка доступны для Minecraft, Stardew Valley и archive-модов Cyberpunk 2077.</div>`;
  if (state.view === 'mods') return renderInstalled();
  if (state.view === 'favorites') return `<div class="page-title"><div><div class="eyebrow">SAVED FOR LATER</div><h1>Избранное</h1><p>Моды, к которым хочется вернуться.</p></div><span class="count-pill">${state.favorites.length}</span></div>${state.favorites.length ? `<div class="mod-grid">${state.favorites.map(renderModCard).join('')}</div>` : empty('heart', 'Здесь начинается твоя коллекция', 'Нажми сердечко на карточке мода — и он останется здесь.')}`;
  if (state.view === 'sources') return renderSources();
  if (state.view === 'security') return renderSecurity();
  return renderSettings();
}
function renderGameCard(g) {
  const connection = state.catalog.state.games.find(c => c.id === g.id);
  return `<button class="game-card ${state.selected === g.id ? 'selected' : ''}" data-game="${g.id}"><div class="game-cover">${gameArt(g)}<span class="game-genre">${h(g.genre)}</span>${connection ? `<span class="connected-badge">${icon('check')}</span>` : ''}</div><div class="game-caption"><strong>${h(g.name)}</strong><span>${connection ? '<i class="online-dot"></i> Подключена' : g.adapter ? 'Доступна установка' : 'Поиск на сайтах'}${icon('arrow')}</span></div></button>`;
}
function renderDiscover() {
  const g = game();
  return `<section class="hero"><div class="hero-art" role="img" aria-label="Неко: аниме-проводница в ночном городе"></div><div class="hero-noise"></div><div class="hero-copy"><div class="hero-label"><span>PLAYER ONE</span><i></i> НОВЫЙ УРОВЕНЬ СВОБОДЫ</div><h1>Твоя игра.<br>Твои <em>правила.</em></h1><p>Находи моды. Меняй миры.<br>Возвращайся к оригиналу, когда захочешь.</p><button class="button primary" data-action="explore">Найти свой мод ${icon('arrow')}</button></div><div class="hero-signature"><span>ネコ</span> YOUR MODDING COMPANION <b>✦</b></div><div class="hero-index">01 <span>/ 05</span><i></i><i></i><i></i></div></section>
    <div class="feature-strip"><span>${icon('globe')} <b>${state.catalog.sources.length} источника</b> в каталоге</span><span>${icon('shield')} Копия перед заменой</span><span>${icon('refresh')} Удаление с восстановлением</span><button data-action="themes">${icon('palette')} 5 тем оформления ${icon('arrow')}</button></div>
    <section class="games-section"><div class="section-heading"><div><span class="section-kicker">CHOOSE YOUR WORLD</span><h2>С чего начнём<span class="accent">?</span></h2></div><div class="section-tools"><label class="search compact">${icon('search')}<input id="game-search" placeholder="Найти игру…" aria-label="Найти игру"></label><button class="text-button" data-view="games">Все игры ${icon('arrow')}</button></div></div><div id="game-strip" class="game-strip">${state.catalog.games.slice(0, 6).map(renderGameCard).join('')}</div></section>
    <section id="mod-section"><div class="section-heading mod-heading"><div><span class="section-kicker">MAKE IT YOURS</span><h2>Моды для <span class="accent">${h(g.name)}</span></h2></div><button class="button small" data-action="connect">${icon(connected() ? 'folder' : 'plus')} ${connected() ? 'Папка подключена' : 'Подключить игру'}</button></div>
    <div class="catalog-tools"><label class="search mod-search">${icon('search')}<input id="mod-search" value="${h(state.modQuery)}" placeholder="Название мода, идея, новый мир…" aria-label="Поиск модов"><kbd>↵</kbd></label><select id="source-select" aria-label="Источник"><option value="all">Все источники</option>${g.sources.map(s => { const source = state.catalog.sources.find(x => x.id === s); return `<option value="${s}" ${state.source === s ? 'selected' : ''}>${h(source.name)}</option>`; }).join('')}</select><select id="sort-select" aria-label="Сортировка"><option value="downloads">Популярные</option><option value="relevance" ${state.sort === 'relevance' ? 'selected' : ''}>По совпадению</option><option value="updated" ${state.sort === 'updated' ? 'selected' : ''}>Обновлённые</option></select></div>
    <div class="catalog-context">${g.adapter ? `<span>${icon('box')} ${h(state.catalog.adapters[g.adapter].title)}</span>` : `<span>${icon('external')} Установка через сайт автора</span>`}${g.id === 'minecraft' ? `<label>Версия <input id="mc-version" placeholder="Например, 1.21.1" value="${h(state.version)}" aria-label="Версия Minecraft"></label><label>Загрузчик <select id="mc-loader" aria-label="Загрузчик Minecraft">${['fabric', 'forge', 'neoforge', 'quilt'].map(l => `<option ${l === state.loader ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}<button class="text-button import-button" data-action="import">${icon('upload')} Импорт файла</button></div><div id="mod-results"></div></section>`;
}
const starters = [
  { id: 'sodium', title: 'Sodium', description: 'Новый движок рендеринга для более плавного Minecraft.', categories: ['Оптимизация'], symbol: 'Na', color: 'mint' },
  { id: 'iris', title: 'Iris Shaders', description: 'Загрузчик шейдеров, чтобы увидеть привычный мир в новом свете.', categories: ['Графика'], symbol: '◈', color: 'purple' },
  { id: 'lithium', title: 'Lithium', description: 'Оптимизация игровой логики на клиенте и сервере.', categories: ['Оптимизация'], symbol: 'Li', color: 'blue' },
  { id: 'jade', title: 'Jade', description: 'Показывает информацию о блоках и объектах, на которые ты смотришь.', categories: ['Интерфейс'], symbol: '◇', color: 'mint' },
  { id: 'ferrite-core', title: 'FerriteCore', description: 'Оптимизирует использование оперативной памяти.', categories: ['Оптимизация'], symbol: 'Fe', color: 'orange' },
  { id: 'fabric-api', title: 'Fabric API', description: 'Библиотека, которая нужна многим модам для Fabric.', categories: ['Библиотека'], symbol: 'F', color: 'purple' }
].map(m => ({ ...m, source: 'modrinth', url: `https://modrinth.com/mod/${m.id}`, starter: true, canInstall: true }));
function renderModCard(m) {
  const saved = state.favorites.some(f => f.id === m.id && f.source === m.source);
  const source = state.catalog.sources.find(s => s.id === m.source);
  return `<article class="mod-card"><div class="mod-card-top"><div class="mod-symbol ${m.color || 'purple'}">${m.icon && /^https:\/\//.test(m.icon) ? `<img src="${h(m.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : h(m.symbol || m.title.slice(0, 2))}</div><div class="mod-name"><h3>${h(m.title)}</h3><span>${h(m.author || 'Minecraft · Java Edition')}</span></div><button class="icon-button favorite ${saved ? 'saved' : ''}" data-favorite="${h(m.id)}" data-source="${h(m.source)}" aria-label="${saved ? 'Убрать из избранного' : 'В избранное'}">${icon('heart')}</button></div><p>${h(m.description)}</p><div class="mod-tags">${(m.categories || []).slice(0, 2).map(c => `<span>${h(c)}</span>`).join('')}</div><div class="mod-card-footer"><a class="source-name" href="${h(safeLink(m.url))}" target="_blank" rel="noreferrer"><i style="--source-color:${h(source?.color || '#aaa')}"></i>${h(source?.name || m.source)} ${icon('external')}</a>${m.downloads !== undefined ? `<span class="download-count">${icon('download')}${number(m.downloads)}</span>` : ''}<button class="install-mini" data-mod="${h(m.id)}" data-source="${h(m.source)}" aria-label="${m.canInstall ? 'Подготовить установку' : 'Открыть на сайте'} ${h(m.title)}">${icon(m.canInstall ? 'plus' : 'external')}</button></div></article>`;
}
function safeLink(url) { try { const u = new URL(url); return u.protocol === 'https:' ? u.href : '#'; } catch { return '#'; } }
function empty(i, title, description, action = '') { return `<div class="empty-state">${icon(i)}<h3>${h(title)}</h3><p>${h(description)}</p>${action}</div>`; }
function renderModResults() {
  if (!$('#mod-results')) return;
  const r = state.results;
  if (state.loading) { $('#mod-results').innerHTML = `<div class="results-meta"><span class="loading-dot"></span> Ищем в доступных источниках…</div><div class="mod-grid">${Array.from({ length: 3 }, () => '<div class="skeleton"></div>').join('')}</div>`; return; }
  const failures = r?.statuses.filter(s => s.status === 'error') || [];
  const isStarter = !r?.mods.length && !state.modQuery && game().id === 'minecraft' && ['all', 'modrinth'].includes(state.source);
  const mods = isStarter ? starters : r?.mods || [];
  const relevant = game().sources.map(id => state.catalog.sources.find(s => s.id === id));
  $('#mod-results').innerHTML = `${failures.map(f => `<div class="source-warning">${icon('info')}<span>${h(f.message)}</span><button class="text-button" data-action="retry">Повторить ${icon('refresh')}</button></div>`).join('')}
    <div class="results-meta"><span>${isStarter ? 'ПОДБОРКА ДЛЯ НАЧАЛА' : r?.live ? `РЕЗУЛЬТАТОВ: ${number(r.total)}` : 'ДОСТУПНЫЕ ПЛОЩАДКИ'}</span><span>${isStarter ? 'Справочные карточки · совместимость проверяется перед загрузкой' : 'Оригинальные файлы · оригинальные авторы'}</span></div>
    ${mods.length ? `<div class="mod-grid">${mods.map(renderModCard).join('')}</div>` : empty('search', r?.live ? 'Пока ничего не нашлось' : 'Продолжи поиск на площадке', r?.live ? 'Попробуй другое название или проверь выбранные фильтры.' : 'Для этой игры пока доступны каталоги на сайтах. Список ниже поможет найти мод.')}
    ${r?.mods.length === 24 ? `<div class="pagination"><button class="button" data-action="previous" ${state.offset === 0 ? 'disabled' : ''}>Назад</button><span>Страница ${state.offset / 24 + 1}</span><button class="button" data-action="next">Далее ${icon('arrow')}</button></div>` : ''}
    <div class="other-sources"><span>Продолжить поиск:</span>${relevant.map(s => `<button class="source-chip" data-open-source="${s.id}"><i style="--source-color:${s.color}"></i>${h(s.name)} ${icon('external')}</button>`).join('')}<button class="text-button" data-view="sources">Все ${state.catalog.sources.length} ${icon('arrow')}</button></div>`;
}
async function search() {
  const id = ++state.searchId; state.loading = true; renderModResults();
  try {
    const params = new URLSearchParams({ game: state.selected, query: state.modQuery, source: state.source, version: state.version, loader: state.loader, offset: String(state.offset), sort: state.sort });
    const results = await api(`search?${params}`);
    if (id === state.searchId) { state.results = results; state.loading = false; renderModResults(); }
  } catch (e) { if (id === state.searchId) { state.loading = false; state.results = null; renderModResults(); toast(e.message, true); } }
}
function renderInstalled() {
  const mods = state.catalog.state.installed;
  return `<div class="page-title"><div><div class="eyebrow">YOUR MOD COLLECTION</div><h1>Мои моды</h1><p>Каждая установка помнит, какие файлы она изменила.</p></div><button class="button" data-view="discover">${icon('plus')} Найти моды</button></div>${mods.length ? `<div class="installed-list">${mods.map(m => `<article class="installed-card"><div class="mod-symbol purple">${icon('box')}</div><div><h3>${h(m.name)}</h3><p>${h(state.catalog.games.find(g => g.id === m.gameId)?.name)} <span>·</span> ${h(m.source)} ${h(m.version)}</p><small>${m.files.length} файлов · ${bytes(m.files.reduce((n, f) => n + f.size, 0))} · ${new Date(m.installedAt).toLocaleDateString('ru')}</small></div><button class="button danger small" data-uninstall="${h(m.id)}">${icon('trash')} Удалить</button></article>`).join('')}</div>` : empty('box', 'Твой первый мод уже где-то рядом', 'Подключи папку игры, найди мод или импортируй скачанный файл.', '<button class="button primary" data-view="discover">Перейти к модам</button>')}`;
}
function renderSources() {
  return `<div class="page-title"><div><div class="eyebrow">ONE LAUNCHER. MANY WORLDS.</div><h1>Вся карта моддинга</h1><p>Известные площадки в одном месте. Режим подключения указан честно.</p></div><span class="count-pill">${state.catalog.sources.length} источника</span></div><div class="catalog-tools"><label class="search mod-search">${icon('search')}<input id="web-query" placeholder="Любая игра или мод — даже вне стартового каталога" aria-label="Поиск по всем сайтам"></label><button class="button primary" data-action="web-search">Поиск по 23 сайтам ${icon('external')}</button></div><p class="field-help">Откроется веб-поиск Bing по доменам реестра. Результаты ограничены индексом поисковика.</p><div class="notice">${icon('info')}Живой поиск: Modrinth и Thunderstore. Остальные записи открывают сайт. Это расширяемый каталог, а не полный индекс всех модов интернета.</div><div class="source-grid">${state.catalog.sources.map(s => `<article class="source-card"><div class="source-card-heading"><span class="source-logo" style="--source-color:${s.color}">${h(s.name.slice(0, 1))}</span><div><h3>${h(s.name)}</h3><small>${h(s.host)}</small></div><span class="mode-badge ${s.mode}">${s.mode === 'live' ? 'Живой поиск' : 'Через сайт'}</span></div><p>${h(s.about)}</p><button class="text-button" data-open-source="${s.id}">Открыть источник ${icon('external')}</button></article>`).join('')}</div>`;
}
function renderSecurity() {
  const count = state.catalog.state.installed.reduce((n, m) => n + m.files.length, 0);
  return `<div class="page-title"><div><div class="eyebrow">PEACE OF MIND</div><h1>Файлы под контролем</h1><p>Резервные копии и история вместо догадок.</p></div><button class="button primary" data-action="verify">${icon('shield')} Проверить файлы</button></div><div class="security-stats"><div>${icon('box')}<strong>${state.catalog.state.installed.length}</strong><span>Управляемых модов</span></div><div>${icon('shield')}<strong>${count}</strong><span>Файлов в манифестах</span></div><div>${icon('clock')}<strong>${state.catalog.state.history.length}</strong><span>Завершённых операций</span></div></div><div class="safety-grid"><article class="panel"><span class="panel-icon">${icon('shield')}</span><h3>Сначала копия. Потом мод.</h3><p>Перед заменой сохраняем исходный файл и его SHA-256. Запись начинается только после подготовки всех копий.</p></article><article class="panel"><span class="panel-icon">${icon('refresh')}</span><h3>Удаление без сюрпризов</h3><p>Вернём исходные файлы. Если ты или игра изменили мод после установки, остановимся и сохраним изменения.</p></article><article class="panel"><span class="panel-icon">${icon('folder')}</span><h3>Только разрешённые папки</h3><p>Пути задаёт адаптер игры. Установщики не запускаются. Сохранения и файлы вне разрешённых папок не затрагиваются установкой.</p></article></div><div id="verify-results"></div><div class="section-heading"><h2>История операций</h2></div>${state.catalog.state.history.length ? `<div class="history-list">${state.catalog.state.history.slice(0, 30).map(e => `<div>${icon(e.action === 'install' ? 'download' : 'refresh')}<strong>${h(e.name)}</strong><span>${e.action === 'install' ? 'Установлен' : 'Удалён с восстановлением'}</span><small>${new Date(e.at).toLocaleString('ru')}</small></div>`).join('')}</div>` : empty('clock', 'Чистая история', 'Здесь появятся завершённые установки и удаления.')}<div class="notice">${icon('info')}Резервные копии защищают файлы, которые меняет Neko. Мод во время работы игры может менять сохранения и другие данные: это требует отдельного резервного копирования. Пока закрой игру перед установкой или удалением.</div>`;
}
function themeCards() { return themes.map(t => `<button class="theme-card ${state.theme === t.id ? 'selected' : ''}" data-theme-choice="${t.id}"><div class="theme-preview" style="--preview:${t.colors[2]};--preview-accent:${t.colors[0]}"><div></div><i></i><i></i><i></i><span>✦</span></div><div class="theme-card-label"><strong>${t.name}</strong>${state.theme === t.id ? icon('check') : ''}</div><small>${t.sub}</small><div class="swatches">${t.colors.map(c => `<i style="background:${c}"></i>`).join('')}</div></button>`).join(''); }
function renderSettings() {
  return `<div class="page-title"><div><div class="eyebrow">A LITTLE MORE YOU</div><h1>Твой вайб</h1><p>Один лаунчер. Пять настроений.</p></div>${icon('palette', 'large-icon')}</div><div class="theme-grid">${themeCards()}</div><div class="setting-row"><div><h3>Тема под выбранную игру</h3><p>Лес для Minecraft, неон для Cyberpunk, север для Skyrim.</p></div><button class="switch ${state.autoTheme ? 'on' : ''}" data-action="auto-theme" aria-pressed="${state.autoTheme}" aria-label="Тема под выбранную игру"><span></span></button></div><div class="panel about-panel"><div class="logo-mark">N</div><div><h3>Neko Mod Launcher <span class="alpha-label">0.1.0 · ALPHA</span></h3><p>Локальное приложение без аккаунта Neko. Тема и избранное хранятся на этом компьютере. Моды загружаются с оригинальных площадок.</p></div></div>`;
}
function modal(title, content, footer = '') {
  state.modal = { title, content, footer };
  $('#modal-root').innerHTML = `<div class="modal-overlay"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"><div class="modal-heading"><div><span class="section-kicker">NEKO MOD LAUNCHER</span><h2 id="modal-title">${h(title)}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Закрыть">${icon('close')}</button></div><div class="modal-content">${content}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ''}</section></div>`;
  $('.modal').focus();
}
function closeModal() { state.modal = null; $('#modal-root').innerHTML = ''; }
async function connectDialog() {
  const g = game(), adapter = state.catalog.adapters[g.adapter];
  if (!adapter) { toast('Для этой игры доступен поиск на сайтах. Адаптер установки ещё не добавлен.'); return; }
  modal(`Подключить ${g.name}`, `<p class="modal-description">${h(adapter.rootHint)}</p><div class="notice">${icon('info')}${h(adapter.requirement)}</div><label class="field-label" for="game-path">Папка игры или экземпляра</label><div class="path-input"><input id="game-path" placeholder="D:\Games\…" value="${h(connected()?.root || '')}"><button class="button" data-action="pick-folder">${icon('folder')} Обзор</button></div><p class="field-help">Neko будет изменять только <code>${h(adapter.prefix)}</code> внутри выбранной папки. Подключение ничего не устанавливает.</p>`, '<button class="button" data-action="close-modal">Отмена</button><button class="button primary" data-action="save-game">Подключить игру</button>');
}
async function reviewPlan(plan) {
  modal('Всё готово к установке', `<div class="plan-heading"><div class="mod-symbol purple">${icon('box')}</div><div><h3>${h(plan.name)}</h3><p>${plan.fileCount} файлов · ${bytes(plan.totalBytes)}</p></div></div><div class="plan-summary"><span>${icon('plus')} ${plan.fileCount - plan.replacements} новых файлов</span><span>${icon('shield')} ${plan.replacements} замен с резервной копией</span></div><div class="file-preview">${plan.files.slice(0, 100).map(f => `<div>${icon('box')}<code>${h(f.path)}</code><span>${f.replaces ? 'Копия + замена' : 'Новый файл'}</span></div>`).join('')}${plan.files.length > 100 ? `<p>Ещё ${plan.files.length - 100} файлов</p>` : ''}</div><div class="notice">${icon('info')}${h(plan.requirement)}</div><label class="checkbox-row"><input id="install-ack" type="checkbox">Игра закрыта. Я проверил требования и доверяю автору мода.</label>`, `<button class="button" data-action="close-modal">Отмена</button><button class="button primary" data-commit="${plan.id}" disabled>${icon('download')} Установить</button>`);
}
async function importFile() {
  if (!game().adapter) return toast('Импорт для этой игры пока не поддерживается.');
  if (!connected()) return connectDialog();
  const input = document.createElement('input'); input.type = 'file'; input.accept = state.catalog.adapters[game().adapter].accepts;
  input.addEventListener('change', () => busy(async () => {
    if (!input.files[0]) return;
    const file = input.files[0];
    if (file.size > 128 * 1024 * 1024) throw new Error('Лимит пакета — 128 МиБ.');
    toast('Проверяем структуру и готовим список файлов…');
    const plan = await api('prepare-import', { method: 'POST', body: file, headers: { 'x-neko-filename': encodeURIComponent(file.name), 'x-neko-game': state.selected } });
    await reviewPlan(plan);
  }));
  input.click();
}
function currentMods() { return [...(state.results?.mods || []), ...starters, ...state.favorites]; }
let debounce;
document.addEventListener('input', event => {
  if (event.target.id === 'game-search') {
    const q = event.target.value.toLowerCase();
    $('#game-strip').innerHTML = state.catalog.games.filter(g => g.name.toLowerCase().includes(q)).map(renderGameCard).join('') || '<div class="inline-empty">Игра не найдена в стартовом каталоге.</div>';
  }
  if (event.target.id === 'mod-search') { state.modQuery = event.target.value; state.offset = 0; clearTimeout(debounce); debounce = setTimeout(search, 500); }
  if (event.target.id === 'mc-version') { state.version = event.target.value.trim(); localStorage.setItem('neko-version', JSON.stringify(state.version)); persistPreferences(); clearTimeout(debounce); debounce = setTimeout(search, 700); }
});
document.addEventListener('change', event => {
  if (event.target.id === 'source-select') { state.source = event.target.value; state.offset = 0; search(); }
  if (event.target.id === 'sort-select') { state.sort = event.target.value; state.offset = 0; search(); }
  if (event.target.id === 'mc-loader') { state.loader = event.target.value; localStorage.setItem('neko-loader', JSON.stringify(state.loader)); persistPreferences(); search(); }
  if (event.target.id === 'install-ack') $('[data-commit]').disabled = !event.target.checked;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !state.busy) closeModal();
  if (event.key === 'Enter' && event.target.id === 'mod-search') { clearTimeout(debounce); search(); }
  if (event.key === 'Enter' && event.target.id === 'web-query') $('[data-action="web-search"]').click();
  if (event.key === 'Tab' && state.modal) {
    const focusable = [...$('.modal').querySelectorAll('button:not([disabled]),input,select,a[href]')];
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
});
document.addEventListener('click', async event => {
  const target = event.target.closest('button,a'); if (!target || state.busy) return;
  if (target.dataset.view) {
    event.preventDefault(); closeModal(); state.view = target.dataset.view; render(); window.scrollTo({ top: 0, behavior: 'instant' });
    if (state.view === 'discover') search(); return;
  }
  if (target.dataset.game) {
    state.selected = target.dataset.game; state.view = 'discover'; state.source = 'all'; state.offset = 0; state.modQuery = ''; state.results = null;
    if (state.autoTheme) setTheme(game().theme);
    render(); search(); return;
  }
  if (target.dataset.themeChoice) { setTheme(target.dataset.themeChoice); if (state.view === 'settings') render(); if (state.modal) showThemes(); return; }
  if (target.dataset.favorite) {
    const id = target.dataset.favorite, source = target.dataset.source;
    const index = state.favorites.findIndex(m => m.id === id && m.source === source);
    if (index >= 0) state.favorites.splice(index, 1); else { const m = currentMods().find(m => m.id === id && m.source === source); if (m) state.favorites.push({ ...m, gameId: state.selected }); }
    localStorage.setItem('neko-favorites', JSON.stringify(state.favorites));
    persistPreferences();
    if (state.view === 'favorites') render(); else renderModResults(); return;
  }
  if (target.dataset.openSource) {
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    const links = await api(`source-links?game=${encodeURIComponent(state.selected)}&query=${encodeURIComponent(state.modQuery)}`).catch(e => { toast(e.message, true); return []; });
    const source = links.find(s => s.id === target.dataset.openSource);
    if (source && popup) { popup.location.replace(safeLink(source.url)); } else { popup?.close(); if (!popup) toast('Разреши открытие вкладки для перехода на сайт.'); } return;
  }
  if (target.dataset.mod) {
    const m = currentMods().find(m => m.id === target.dataset.mod && m.source === target.dataset.source);
    if (!m) return;
    if (!m.canInstall) { window.open(safeLink(m.url), '_blank', 'noopener,noreferrer'); return; }
    if (state.view === 'favorites' && m.gameId && m.gameId !== state.selected) { state.selected = m.gameId; }
    if (!connected()) return connectDialog();
    if (!state.version) { toast('Укажи точную версию Minecraft рядом с загрузчиком.', true); if (state.view !== 'discover') { state.view = 'discover'; render(); } $('#mc-version')?.focus(); return; }
    await busy(async () => { toast('Ищем совместимый выпуск и проверяем зависимости…'); const plan = await api('prepare-modrinth', { method: 'POST', json: { projectId: m.id, version: state.version, loader: state.loader } }); await reviewPlan(plan); }); return;
  }
  if (target.dataset.commit) {
    if (!$('#install-ack').checked) return;
    await busy(async () => { state.catalog.state = await api('install', { method: 'POST', json: { planId: target.dataset.commit } }); closeModal(); state.view = 'mods'; render(); toast('Мод установлен. Манифест и резервные копии сохранены.'); }); return;
  }
  if (target.dataset.uninstall) {
    const mod = state.catalog.state.installed.find(m => m.id === target.dataset.uninstall);
    modal(`Удалить ${mod.name}?`, '<p class="modal-description">Neko проверит файлы мода и восстановит заменённые оригиналы из резервной копии. Если файлы изменились после установки, операция остановится.</p>', `<button class="button" data-action="close-modal">Оставить</button><button class="button danger" data-remove="${h(mod.id)}">${icon('trash')} Удалить мод</button>`); return;
  }
  if (target.dataset.remove) { await busy(async () => { state.catalog.state = await api('uninstall', { method: 'POST', json: { modId: target.dataset.remove } }); closeModal(); render(); toast('Мод удалён. Заменённые оригиналы восстановлены.'); }); return; }
  const action = target.dataset.action;
  if (action === 'close-modal') closeModal();
  if (action === 'themes') showThemes();
  if (action === 'explore') { $('#mod-section').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#mod-search')?.focus({ preventScroll: true }); }
  if (action === 'connect') connectDialog();
  if (action === 'import') importFile();
  if (action === 'retry') search();
  if (action === 'web-search') {
    const query = $('#web-query').value.trim();
    if (!query) { $('#web-query').focus(); return; }
    const domains = state.catalog.sources.map(s => `site:${s.host}`).join(' OR ');
    window.open(`https://www.bing.com/search?q=${encodeURIComponent(`${query} (${domains})`)}`, '_blank', 'noopener,noreferrer');
  }
  if (action === 'next' || action === 'previous') { state.offset = Math.max(0, state.offset + (action === 'next' ? 24 : -24)); search(); }
  if (action === 'auto-theme') { state.autoTheme = !state.autoTheme; localStorage.setItem('neko-auto-theme', JSON.stringify(state.autoTheme)); if (state.autoTheme) setTheme(game().theme); persistPreferences(); render(); }
  if (action === 'pick-folder') await busy(async () => { const result = await api('pick-folder'); if (result.path) $('#game-path').value = result.path; });
  if (action === 'save-game') await busy(async () => { state.catalog.state = await api('register', { method: 'POST', json: { gameId: state.selected, root: $('#game-path').value.trim() } }); closeModal(); render(); toast('Папка игры подключена. Можно устанавливать моды.'); });
  if (action === 'scan') await busy(async () => {
    const result = await api('scan');
    modal('Игры из Steam', result.games.length ? `<p class="modal-description">Найдено: ${result.games.length}. Neko читает манифесты Steam, без сканирования всего диска.</p>${result.games.map(g => { const known = state.catalog.games.find(k => k.steam === g.appid); return `<div class="scan-result"><div><strong>${h(g.name)}</strong><small>${h(g.root)}</small></div>${known?.adapter ? `<button class="button small" data-scan-game="${known.id}" data-root="${h(g.root)}">Подключить</button>` : '<span class="mode-badge">Адаптер позже</span>'}</div>`; }).join('')}` : empty('game', 'Steam-игры не найдены', 'Папку Minecraft или другой игры можно подключить вручную.'));
  });
  if (target.dataset.scanGame) { state.selected = target.dataset.scanGame; await connectDialog(); $('#game-path').value = target.dataset.root; }
  if (action === 'verify') await busy(async () => {
    const result = await api('verify', { method: 'POST' });
    $('#verify-results').innerHTML = result.results.length ? `<div class="panel verification"><h3>Результат проверки</h3>${result.results.map(m => `<div class="verification-row ${m.status}">${icon(m.status === 'ok' ? 'check' : 'info')}<strong>${h(m.name)}</strong><span>${m.status === 'ok' ? 'Файлы совпадают' : `Изменено: ${m.changed.length}`}</span>${m.changed.length ? `<small>${m.changed.map(h).join(', ')}</small>` : ''}</div>`).join('')}</div>` : '<div class="notice">Пока нет установленных через Neko модов. Проверять нечего.</div>';
  });
});
function showThemes() { modal('Выбери своё настроение', `<div class="theme-grid modal-themes">${themeCards()}</div><p class="field-help">Тему можно менять в любое время. Для автоматического оформления под игру включи опцию в настройках.</p>`); }
setTheme(state.theme, false);
try { state.catalog = await api('bootstrap'); const prefs = state.catalog.state.preferences; if (prefs) { for (const key of ['theme', 'autoTheme', 'version', 'loader', 'favorites']) if (prefs[key] !== undefined) state[key] = prefs[key]; setTheme(state.theme, false); } render(); if (state.catalog.state.recovery.some(r => r.status === 'blocked')) toast('Есть прерванная операция. Новые изменения заблокированы до восстановления.', true); await search(); }
catch (e) { $('#app').innerHTML = `<div class="boot"><span class="logo-mark">N</span><h2>Не удалось открыть Neko</h2><p>${h(e.message)}</p><p>Запусти Start-Neko.cmd и открой новое окно приложения.</p></div>`; }
