import { createHash } from 'node:crypto';
import { NekoError } from './core/files.mjs';

const USER_AGENT = 'NekoModLauncher/0.1.0 (local desktop mod manager)';
const cache = new Map();
const MR = 'https://api.modrinth.com/v2';
export async function fetchBytes(url, allowedHosts, maxBytes = 128 * 1024 * 1024) {
  let target = new URL(url);
  for (let redirects = 0; redirects < 4; redirects++) {
    if (target.protocol !== 'https:' || !allowedHosts.includes(target.hostname) || target.username || target.password || target.port && target.port !== '443') throw new NekoError('Источник вернул неразрешённый адрес загрузки.');
    const response = await fetch(target, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json, */*' }, signal: AbortSignal.timeout(45000), redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) { target = new URL(response.headers.get('location'), target); await response.body?.cancel(); continue; }
    if (!response.ok) throw new NekoError(response.status === 429 ? 'Источник ограничил частоту запросов. Повторите позже.' : `Источник ответил HTTP ${response.status}.`, 'SOURCE');
    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBytes) { await response.body?.cancel(); throw new NekoError('Загрузка превышает допустимый размер.'); }
    const chunks = []; let total = 0;
    for await (const chunk of response.body) { total += chunk.length; if (total > maxBytes) { throw new NekoError('Загрузка превышает допустимый размер.'); } chunks.push(chunk); }
    return Buffer.concat(chunks);
  }
  throw new NekoError('Слишком много перенаправлений.');
}
async function getJson(url, hosts, ttl = 60000, limit = 12 * 1024 * 1024) {
  const cached = cache.get(url);
  if (cached && Date.now() < cached.expires) return cached.value;
  const value = JSON.parse((await fetchBytes(url, hosts, limit)).toString('utf8'));
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  cache.set(url, { value, expires: Date.now() + ttl });
  return value;
}
export async function searchMods(game, { query = '', source = 'all', version = '', loader = '', offset = 0, sort = 'downloads' } = {}) {
  const statuses = [], mods = [];
  const wantModrinth = game.id === 'minecraft' && ['all', 'modrinth'].includes(source);
  const wantThunderstore = !!game.community && ['all', 'thunderstore'].includes(source);
  const tasks = [];
  if (wantModrinth) tasks.push((async () => {
    try {
      const facets = [['project_type:mod']];
      if (version) facets.push([`versions:${version}`]);
      if (loader) facets.push([`categories:${loader}`]);
      const params = new URLSearchParams({ query: query.slice(0, 180), facets: JSON.stringify(facets), index: ['downloads', 'relevance', 'updated', 'newest'].includes(sort) ? sort : 'downloads', limit: '24', offset: String(Math.min(10000, Math.max(0, Number(offset) || 0))) });
      const data = await getJson(`${MR}/search?${params}`, ['api.modrinth.com']);
      mods.push(...data.hits.map(m => ({ id: m.project_id, source: 'modrinth', title: m.title, description: m.description, author: m.author, downloads: m.downloads, icon: m.icon_url, image: m.featured_gallery || m.gallery?.[0], categories: m.display_categories || m.categories, url: `https://modrinth.com/mod/${m.project_id}`, canInstall: true })));
      statuses.push({ source: 'modrinth', status: 'ok', total: data.total_hits });
    } catch (e) { statuses.push({ source: 'modrinth', status: 'error', message: e instanceof NekoError ? e.message : 'Не удалось связаться с Modrinth. Проверьте подключение к интернету.' }); }
  })());
  if (wantThunderstore) tasks.push((async () => {
    try {
      const data = await getJson(`https://thunderstore.io/c/${game.community}/api/v1/package/`, ['thunderstore.io'], 300000, 64 * 1024 * 1024);
      const filtered = data.filter(m => !m.is_deprecated && `${m.name} ${m.versions?.[0]?.description || ''}`.toLowerCase().includes(query.toLowerCase()));
      filtered.sort((a, b) => (b.versions?.reduce((n, v) => n + (v.downloads || 0), 0) || 0) - (a.versions?.reduce((n, v) => n + (v.downloads || 0), 0) || 0));
      mods.push(...filtered.slice(offset, Number(offset) + 24).map(m => ({ id: m.full_name, source: 'thunderstore', title: m.name.replaceAll('_', ' '), author: m.owner, description: m.versions?.[0]?.description || '', downloads: m.versions?.reduce((n, v) => n + (v.downloads || 0), 0) || 0, icon: m.versions?.[0]?.icon, url: `https://thunderstore.io/c/${game.community}/p/${encodeURIComponent(m.owner)}/${encodeURIComponent(m.name)}/`, categories: m.categories, canInstall: false })));
      statuses.push({ source: 'thunderstore', status: 'ok', total: filtered.length });
    } catch (e) { statuses.push({ source: 'thunderstore', status: 'error', message: e instanceof NekoError ? e.message : 'Thunderstore недоступен. Повторите позже или откройте сайт.' }); }
  })());
  await Promise.all(tasks);
  return { mods, statuses, total: statuses.reduce((n, s) => n + (s.total || 0), 0), live: wantModrinth || wantThunderstore };
}
export async function versions(projectId, gameVersion, loader) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(projectId) || !/^[a-z0-9.-]{1,40}$/i.test(gameVersion || '') || !['fabric', 'forge', 'neoforge', 'quilt'].includes(loader)) throw new NekoError('Выберите версию Minecraft и загрузчик.');
  const params = new URLSearchParams({ game_versions: JSON.stringify([gameVersion]), loaders: JSON.stringify([loader]) });
  const list = await getJson(`${MR}/project/${projectId}/version?${params}`, ['api.modrinth.com']);
  return list.filter(v => v.version_type === 'release').slice(0, 20);
}
export async function prepareModrinth(projectId, gameVersion, loader) {
  const list = await versions(projectId, gameVersion, loader);
  const version = list[0];
  if (!version) throw new NekoError('Для выбранных версии игры и загрузчика нет стабильного выпуска.');
  const required = version.dependencies.filter(d => d.dependency_type === 'required');
  // First release fails closed: no guessing dependency versions or deploying a
  // partial graph. A resolver with a review screen is specified in CONCEPT.md.
  if (required.length) throw new NekoError('У этого мода есть обязательные зависимости. Автоматическое разрешение ещё не включено: откройте страницу автора, загрузите нужные файлы и импортируйте их по очереди.', 'DEPENDENCIES', required.map(d => ({ project: d.project_id, version: d.version_id })));
  const file = version.files.find(f => f.primary) || version.files[0];
  if (!file || !file.filename.toLowerCase().endsWith('.jar') || !/^[a-f0-9]{128}$/i.test(file.hashes?.sha512 || '')) throw new NekoError('Источник не предоставил JAR с проверяемой SHA-512.');
  const data = await fetchBytes(file.url, ['cdn.modrinth.com']);
  if (createHash('sha512').update(data).digest('hex') !== file.hashes.sha512.toLowerCase()) throw new NekoError('SHA-512 загруженного файла не совпадает с источником.');
  const project = await getJson(`${MR}/project/${projectId}`, ['api.modrinth.com']);
  return { filename: file.filename, data, metadata: { name: project.title, source: 'Modrinth', version: version.version_number } };
}
