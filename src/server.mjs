import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { ModManager } from './core/manager.mjs';
import { NekoError } from './core/files.mjs';
import { games, sources, sourceUrl } from './catalog.mjs';
import { adapters } from './core/adapters.mjs';
import { searchMods, prepareModrinth } from './sources.mjs';
import { chooseFolder, scanSteam, openWindow } from './desktop.mjs';
import { authorized } from './core/session.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dataDirectory = process.env.NEKO_DATA_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'NekoModLauncher');
const manager = await new ModManager(dataDirectory).init();
const token = randomBytes(32).toString('hex');
let origin;
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const assets = new Set(['index.html', 'app.js', 'style.css', 'art.svg', 'favicon.svg']);
function send(response, status, payload) { response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); response.end(JSON.stringify(payload)); }
async function body(request, limit = 128 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > limit) throw new NekoError('Файл слишком большой. Лимит первой версии: 128 МиБ.'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function jsonBody(request) { try { return JSON.parse((await body(request, 128 * 1024)).toString('utf8')); } catch (e) { if (e instanceof NekoError) throw e; throw new NekoError('Некорректные данные запроса.'); } }
const server = http.createServer(async (request, response) => {
  try {
    if (closing) return send(response, 503, { error: 'Neko завершает работу.' });
    if (request.headers.host !== new URL(origin).host) return send(response, 403, { error: 'Неверный адрес приложения.' });
    const url = new URL(request.url, origin);
    if (url.pathname.startsWith('/api/')) {
      if (!authorized(request, origin, token)) return send(response, 403, { error: 'Откройте приложение через Neko.exe или Start-Neko.cmd: сессия недействительна.' });
      const route = `${request.method} ${url.pathname}`;
      if (route === 'GET /api/bootstrap') return send(response, 200, { games, sources, adapters, state: manager.snapshot(), version: '0.1.0', platform: process.platform });
      if (route === 'GET /api/state') return send(response, 200, manager.snapshot());
      if (route === 'GET /api/scan') return send(response, 200, { games: await scanSteam() });
      if (route === 'GET /api/pick-folder') return send(response, 200, { path: await chooseFolder() });
      if (route === 'GET /api/search') {
        const game = games.find(g => g.id === url.searchParams.get('game'));
        if (!game) throw new NekoError('Игра не найдена.');
        return send(response, 200, await searchMods(game, Object.fromEntries(url.searchParams)));
      }
      if (route === 'GET /api/source-links') {
        const game = games.find(g => g.id === url.searchParams.get('game'));
        return send(response, 200, sources.map(source => ({ ...source, relevant: !game || game.sources.includes(source.id), url: sourceUrl(source, game, url.searchParams.get('query') || '') })));
      }
      if (route === 'POST /api/register') { const data = await jsonBody(request); return send(response, 200, await manager.registerGame(data.gameId, data.root)); }
      if (route === 'POST /api/preferences') return send(response, 200, await manager.preferences(await jsonBody(request)));
      if (route === 'POST /api/prepare-import') {
        const filename = decodeURIComponent(String(request.headers['x-neko-filename'] || ''));
        const bytes = await body(request);
        return send(response, 200, await manager.prepare(String(request.headers['x-neko-game'] || ''), filename, bytes));
      }
      if (route === 'POST /api/prepare-modrinth') {
        const { projectId, version, loader } = await jsonBody(request);
        if (!manager.state.games.some(g => g.id === 'minecraft')) throw new NekoError('Сначала подключите экземпляр Minecraft.');
        const downloaded = await prepareModrinth(projectId, version, loader);
        return send(response, 200, await manager.prepare('minecraft', downloaded.filename, downloaded.data, downloaded.metadata));
      }
      if (route === 'POST /api/install') { const { planId } = await jsonBody(request); return send(response, 200, await manager.install(planId)); }
      if (route === 'POST /api/uninstall') { const { modId } = await jsonBody(request); return send(response, 200, await manager.uninstall(modId)); }
      if (route === 'POST /api/verify') return send(response, 200, await manager.verify());
      if (route === 'POST /api/quit') { send(response, 200, { closing: true }); setImmediate(close); return; }
      return send(response, 404, { error: 'Команда не найдена.' });
    }
    if (request.method !== 'GET') return send(response, 405, { error: 'Метод не поддерживается.' });
    const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!assets.has(filename)) return send(response, 404, { error: 'Не найдено.' });
    const data = await fs.readFile(path.join(root, 'public', filename));
    response.writeHead(200, { 'Content-Type': mime[path.extname(filename)], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.modrinth.com https://gcdn.thunderstore.io https://thunderstore.io data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    response.end(data);
  } catch (error) {
    const known = error instanceof NekoError;
    send(response, known ? 400 : 500, { error: known ? error.message : 'Не удалось выполнить операцию. Файлы не следует менять вручную до проверки журнала.', code: error.code || 'INTERNAL', details: known ? error.details : undefined });
    if (!known) console.error(error.message);
  }
});
server.requestTimeout = 120000;
server.headersTimeout = 15000;
server.listen(Number(process.env.NEKO_PORT) || 0, '127.0.0.1', async () => {
  origin = `http://127.0.0.1:${server.address().port}`;
  const url = `${origin}/#${token}`;
  await fs.writeFile(path.join(dataDirectory, 'session.json'), JSON.stringify({ pid: process.pid, port: server.address().port, url }));
  console.log(`Neko Mod Launcher 0.1.0 · ${origin}`);
  if (process.argv.includes('--open')) await openWindow(url);
});
let closing = false;
async function close() { if (closing) return; closing = true; await new Promise(resolve => server.close(resolve)); await manager.close(); process.exit(0); }
process.on('SIGINT', close);
process.on('SIGTERM', close);
