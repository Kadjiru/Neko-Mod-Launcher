import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { ModManager } from './core/manager.mjs';
import { NekoError } from './core/files.mjs';
import { games, sources, sourceUrl } from './catalog.mjs';
import { adapters } from './core/adapters.mjs';
import { searchMods, prepareModrinth } from './sources.mjs';
import { chooseFolder, scanSteam, openWindow } from './desktop.mjs';
import { authorized } from './core/session.mjs';
import { GameScanner,listDrives,detectedDefinition } from './scanner.mjs';
import { CredentialVault } from './credentials.mjs';
import { ProviderService } from './providers.mjs';
import { DownloadLibrary } from './downloads.mjs';
import { AutoUpdater } from './updater.mjs';
import { VERSION } from './version.mjs';
import { WindowLifetime } from './window-lifetime.mjs';
import { abortNetwork } from './network.mjs';
import { DIRECT_SOURCES } from '../public/direct-sources.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dataDirectory = process.env.NEKO_DATA_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'NekoModLauncher');
const manager = await new ModManager(dataDirectory).init();
const scanner=new GameScanner();
const vault=new CredentialVault(dataDirectory,path.join(root,'Neko.Secrets.exe'));
const providers=new ProviderService(vault);
const downloads=await new DownloadLibrary(dataDirectory,providers).init();
const updater=new AutoUpdater(dataDirectory,VERSION,{managed:process.env.NEKO_MANAGED_LAUNCHER==='1'});
const findGame=id=>{const value=manager.definitions().find(g=>g.id===id);if(!value)throw new NekoError('Игра не найдена.');return value;};
const token = randomBytes(32).toString('hex');
let origin;
let desktop=null,closing=false,scanSaving=Promise.resolve();
const windowLifetime=new WindowLifetime(()=>close());
const windowTimer=setInterval(()=>windowLifetime.tick(),500);windowTimer.unref();
const mime = { '.jpg':'image/jpeg', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml','.png':'image/png','.ico':'image/vnd.microsoft.icon' };
const assets = new Set(['index.html','app.js','enhancements.js','scan-view.js','window-lifetime.js','direct-sources.js','style.css','enhancements.css','hero-neko.png','banner-neon.jpg','banner-frost.jpg','banner-ember.jpg','banner-forest.jpg','app-icon.png','app-icon.ico','favicon.svg']);
function send(response, status, payload) { response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); response.end(JSON.stringify(payload)); }
async function body(request, limit = 128 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > limit) throw new NekoError('Файл слишком большой. Лимит первой версии: 128 МиБ.'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function jsonBody(request) { try { return JSON.parse((await body(request, 128 * 1024)).toString('utf8')); } catch (e) { if (e instanceof NekoError) throw e; throw new NekoError('Некорректные данные запроса.'); } }
const activeRequests=new Set();
const server=http.createServer((request,response)=>{
  const task=handleRequest(request,response);activeRequests.add(task);
  task.finally(()=>activeRequests.delete(task)).catch(error=>console.error(error.message));
});
async function handleRequest(request,response){
  try {
    if (closing) return send(response, 503, { error: 'Neko завершает работу.' });
    if (request.headers.host !== new URL(origin).host) return send(response, 403, { error: 'Неверный адрес приложения.' });
    const url = new URL(request.url, origin);
    if (url.pathname.startsWith('/api/')) {
      if(request.method==='POST'&&url.pathname==='/api/window/close'){
        const input=JSON.parse((await body(request,2048)).toString('utf8'));
        const beacon={headers:{...request.headers,'x-neko-token':input.token}};
        if(!authorized(beacon,origin,token))return send(response,403,{error:'Недействительная сессия окна.'});
        windowLifetime.detach(input.id);return send(response,200,{closing:true});
      }
      if (!authorized(request, origin, token)) return send(response, 403, { error: 'Откройте приложение через Neko.exe или Start-Neko.cmd: сессия недействительна.' });
      const route = `${request.method} ${url.pathname}`;
      if(route==='POST /api/window/ping'){const input=await jsonBody(request);return send(response,200,{active:windowLifetime.ping(input.id,input.hidden)});}
      if(route==='POST /api/window/open'){windowLifetime.expect();return send(response,200,{url:`${origin}/#${token}`,profile:desktop?.profile});}
      if (route === 'GET /api/bootstrap') return send(response, 200, { games:manager.definitions(), sources, directSources:DIRECT_SOURCES, adapters, state: manager.snapshot(), version: VERSION, platform: process.platform,updater:updater.snapshot() });
      if (route === 'GET /api/state') return send(response, 200, manager.snapshot());
      if(route==='GET /api/catalog')return send(response,200,manager.definitions());
      if(route==='POST /api/game-definition'){
        const {name}=await jsonBody(request);
        if(typeof name!=='string'||!name.trim()||name.trim().length>150)throw new NekoError('Укажи название игры, до 150 символов.');
        const title=name.trim(),existing=manager.definitions().find(g=>g.name.toLowerCase()===title.toLowerCase());
        const id=existing?.id||'custom-'+createHash('sha256').update(title.toLowerCase()).digest('hex').slice(0,16);
        if(!existing)await manager.discoveries([{id,name:title,genre:'Твоя игра',theme:'sakura',art:'moon',initials:title.slice(0,2).toUpperCase(),sources:['github','gamebanana','nexus','curseforge','modio']}]);
        return send(response,200,{id,games:manager.definitions()});
      }
      if(route==='GET /api/drives')return send(response,200,await listDrives());
      if(route==='GET /api/scan/status')return send(response,200,{...scanner.snapshot(),games:manager.definitions()});
      if(route==='POST /api/scan/start'){
        const input=await jsonBody(request),available=await listDrives();
        const roots=available.filter(d=>!input.drives||input.drives.includes(d.root)).map(d=>d.root);
        if(!roots.length)throw new NekoError('Выбери хотя бы один доступный диск.');
        scanner.start(roots,{maxDepth:input.deep===false?4:9});
        scanSaving=scanner.promise.then(async()=>{const status=scanner.state.status;if(['completed','cancelled'].includes(status)){scanner.state.status='saving';await manager.discoveries(scanner.state.found.map(detectedDefinition));scanner.state.status=status;}}).catch(()=>{scanner.state.status='error';scanner.state.message='Не удалось сохранить результаты сканирования.';});
        return send(response,200,scanner.snapshot());
      }
      if(route==='POST /api/scan/cancel'){scanner.cancel();return send(response,200,scanner.snapshot());}
      if(route==='GET /api/credentials')return send(response,200,await vault.status());
      if(route==='POST /api/credentials'){const input=await jsonBody(request);return send(response,200,await vault.save(input.source,input.key));}
      if(route==='GET /api/downloads')return send(response,200,downloads.snapshot());
      if(route==='POST /api/downloads'){const input=await jsonBody(request);return send(response,200,await downloads.start(input,findGame(input.gameId)));}
      if(route==='POST /api/downloads/cancel'){const {id}=await jsonBody(request);return send(response,200,downloads.cancel(id));}
      if(route==='POST /api/downloads/prepare'){const {id,gameId}=await jsonBody(request);return send(response,200,await downloads.prepare(id,gameId,manager));}
      if(route==='POST /api/downloads/reveal'){
        const {id}=await jsonBody(request),folder=await downloads.folder(id);
        if(process.platform!=='win32')throw new NekoError('Открытие папки доступно в Windows.');
        const child=spawn('explorer.exe',[folder],{detached:true,stdio:'ignore',windowsHide:true});child.on('error',()=>{});child.unref();
        return send(response,200,{opened:true});
      }
      if(route==='GET /api/mod-files'){const q=Object.fromEntries(url.searchParams);return send(response,200,await providers.files(q.source,q.id,findGame(q.gameId),q));}
      if(route==='GET /api/update')return send(response,200,updater.snapshot());
      if(route==='POST /api/update/folder'){
        if(process.platform!=='win32')throw new NekoError('Открытие папки доступно в Windows.');
        const installer=await updater.verifiedInstaller();
        const child=spawn('explorer.exe',[path.dirname(installer)],{detached:true,stdio:'ignore',windowsHide:true});
        await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
        child.unref();
        return send(response,200,{opened:true});
      }
      if(route==='POST /api/update/check')return send(response,200,await updater.check(manager.state.preferences.updateChannel));
      if(route==='POST /api/update/download'){updater.download().catch(()=>{});return send(response,200,updater.snapshot());}
      if(route==='POST /api/update/apply'){await updater.ticket();send(response,200,{restarting:true});setImmediate(()=>close(42));return;}
      if (route === 'GET /api/scan') return send(response, 200, { games: await scanSteam() });
      if (route === 'GET /api/pick-folder') return send(response, 200, { path: await chooseFolder() });
      if (route === 'GET /api/search') {
        const game = findGame(url.searchParams.get('game'));
        if (!game) throw new NekoError('Игра не найдена.');
        return send(response, 200, await providers.search(game, Object.fromEntries(url.searchParams)));
      }
      if (route === 'GET /api/source-links') {
        const game = games.find(g => g.id === url.searchParams.get('game'));
        return send(response, 200, sources.map(source => ({ ...source, relevant: !game || game.sources.includes(source.id), url: sourceUrl(source, game, url.searchParams.get('query') || '') })));
      }
      if (route === 'POST /api/register') { const data = await jsonBody(request); return send(response, 200, await manager.registerGame(data.gameId, data.root,{adapter:data.adapter,modFolder:data.modFolder})); }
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
    response.writeHead(200, { 'Content-Type': mime[path.extname(filename)], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.modrinth.com https://gcdn.thunderstore.io https://thunderstore.io https://images.gamebanana.com https://avatars.githubusercontent.com https://staticdelivery.nexusmods.com https://spacedock.info https://gcdn.nexusmods.com https://media.forgecdn.net https://mediafilez.forgecdn.net https://image.modcdn.io data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    response.end(data);
  } catch (error) {
    const known = error instanceof NekoError;
    send(response, known ? 400 : 500, { error: known ? error.message : 'Не удалось выполнить операцию. Файлы не следует менять вручную до проверки журнала.', code: error.code || 'INTERNAL', details: known ? error.details : undefined });
    if (!known) console.error(error.message);
  }
}
server.requestTimeout = 120000;
server.headersTimeout = 15000;
server.listen(Number(process.env.NEKO_PORT) || 0, '127.0.0.1', async () => {
  origin = `http://127.0.0.1:${server.address().port}`;
  const url = `${origin}/#${token}`;
  console.log(`Neko Mod Launcher ${VERSION} · ${origin}`);
  if(process.argv.includes('--open')){windowLifetime.expect();desktop=await openWindow(url,{directory:dataDirectory,onExit:()=>close()});}
  await fs.writeFile(path.join(dataDirectory,'session.json'),JSON.stringify({pid:process.pid,port:server.address().port,url,profile:desktop?.profile}));
});
async function backgroundUpdate(){if(closing||!manager.state.preferences.autoUpdate)return;const result=await updater.check(manager.state.preferences.updateChannel);if(!closing&&result.status==='available')await updater.download();}
const firstUpdate=setTimeout(()=>backgroundUpdate().catch(()=>{}),3000);firstUpdate.unref();
const updateInterval=setInterval(()=>backgroundUpdate().catch(()=>{}),6*60*60*1000);updateInterval.unref();
async function close(code=0) {
  if(closing)return;closing=true;windowLifetime.dispose();clearInterval(windowTimer);
  scanner.cancel();downloads.beginClose();abortNetwork();clearTimeout(firstUpdate);clearInterval(updateInterval);
  let exitCode=code;
  try {
    const stopped=new Promise(resolve=>server.close(resolve));server.closeAllConnections();
    await Promise.allSettled([...activeRequests]);
    scanner.cancel();await Promise.allSettled([downloads.close(),scanSaving,updater.operation].filter(Boolean));
    await manager.close();await stopped;
  }catch(error){console.error(error.message);exitCode=code||1;}
  finally {
    await desktop?.stop();
    try{const file=path.join(dataDirectory,'session.json');const data=JSON.parse(await fs.readFile(file,'utf8'));if(data.pid===process.pid)await fs.unlink(file);}catch{}
    process.exit(exitCode);
  }
}
process.on('SIGINT',()=>close());
process.on('SIGTERM',()=>close());
