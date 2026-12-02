import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { games } from './catalog.mjs';
import { scanSteam } from './desktop.mjs';
import { NekoError } from './core/files.mjs';
import { shutdownSignal } from './shutdown.mjs';
const run = promisify(execFile);
const excluded = /^(windows|\$recycle\.bin|system volume information|recovery|\.git|node_modules|\.neko-data|\.build|\.installer-tests|appdata|winsxs|installer|package cache|temp|tmp|cache|caches|downloads)$/i;
const ignoredExe = /^(unins\d*|uninstall|setup|install|update|updater|crashreport.*|unitycrashhandler.*|vc_redist.*|dxsetup|node|java|javaw|steam|epicgameslauncher|goggalaxy|launcher)\.exe$/i;
const signatures = {
  'Stardew Valley.exe': 'stardewvalley', 'Cyberpunk2077.exe': 'cyberpunk2077', 'SkyrimSE.exe': 'skyrimspecialedition', 'valheim.exe': 'valheim', 'Lethal Company.exe': 'lethalcompany', 'eldenring.exe': 'eldenring', 'witcher3.exe': 'witcher3', 'Terraria.exe': 'terraria', 'TS4_x64.exe': 'sims4', 'GTA5.exe': 'gtav', 'Palworld-Win64-Shipping.exe': 'palworld', 'HogwartsLegacy.exe': 'hogwartslegacy', 'Baldur.exe': 'baldursgate3', 'bg3.exe': 'baldursgate3', 'bg3_dx11.exe': 'baldursgate3', 'Risk of Rain 2.exe': 'riskofrain2', 'Subnautica.exe': 'subnautica', 'SonsOfTheForest.exe': 'sonsoftheforest', '7DaysToDie.exe': '7daystodie', 'BepInEx.Preloader.dll': null
};
const signatureMap = new Map(Object.entries(signatures).map(([k,v]) => [k.toLowerCase(),v]));
async function isDir(p) { try { const s = await fs.lstat(p); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } }
export async function listDrives() {
  if (process.platform !== 'win32') return [{ root: '/', label: 'Диск', type: 'Fixed' }];
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; @([IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and $_.DriveType -eq 'Fixed' } | ForEach-Object { @{ root=$_.Name; label=$_.VolumeLabel; freeBytes=$_.AvailableFreeSpace; totalBytes=$_.TotalSize; type='Fixed' } }) | ConvertTo-Json -Compress";
  const { stdout } = await run('powershell.exe', ['-NoProfile','-Command',script], { windowsHide:true, timeout:10000, maxBuffer:65536,signal:shutdownSignal });
  const parsed = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
  return (Array.isArray(parsed) ? parsed : [parsed]).filter(Boolean);
}
export function detectedDefinition(candidate) {
  const known = games.find(g => g.id === candidate.id || candidate.appid && g.steam === String(candidate.appid));
  if (known) return { ...known, detectedRoot: candidate.root, store: candidate.store };
  const id = candidate.appid ? `steam-${candidate.appid}` : `local-${createHash('sha256').update(candidate.root.toLowerCase()).digest('hex').slice(0,16)}`;
  return { id, name:candidate.name.slice(0,150), initials:candidate.name.replace(/[^\p{L}\p{N}]/gu,'').slice(0,2).toUpperCase(), genre:'Найденная игра', theme:'neon', art:'moon', sources:['github','gamebanana','nexus','modio','curseforge'], ...(candidate.appid ? { steam:String(candidate.appid) } : {}), ...(candidate.adapter ? {adapter:candidate.adapter} : {}), detectedRoot:candidate.root, store:candidate.store||'Диск' };
}
export class GameScanner {
  constructor() { this.state = { status:'idle', found:[], visited:0, inaccessible:0 }; this.abort = null; }
  snapshot() { return structuredClone(this.state); }
  cancel() { this.abort?.abort(); }
  start(roots, options={}) {
    if (['running','saving'].includes(this.state.status)) throw new NekoError('Сканирование уже идёт.');
    this.abort = new AbortController();
    this.state = { status:'running', found:[], visited:0, inaccessible:0, startedAt:new Date().toISOString(), current:'Манифесты игровых клиентов', truncated:false };
    this.promise = this.scan(roots, options, this.abort.signal).catch(e => { this.state.status='error'; this.state.message=e.message; });
    return this.snapshot();
  }
  async scan(roots, { maxDepth=9, maxDirectories=180000, stores=true }={}, signal=new AbortController().signal) {
    const found = new Map();
    const add = candidate => { if (!candidate?.root || !candidate.name) return; const key=path.resolve(candidate.root).toLowerCase(); if (!found.has(key)) { found.set(key,candidate); this.state.found=[...found.values()]; } };
    if (stores) {
      for (const candidate of await scanSteam({signal})) add({...candidate,store:'Steam'});
      const epicRoot = path.join(process.env.ProgramData || 'C:\\ProgramData','Epic','EpicGamesLauncher','Data','Manifests');
      try { for (const item of await fs.readdir(epicRoot)) if (item.endsWith('.item')) { try { const m=JSON.parse(await fs.readFile(path.join(epicRoot,item),'utf8')); if (m.InstallLocation && await isDir(m.InstallLocation)) add({root:m.InstallLocation,name:m.DisplayName||m.AppName,store:'Epic Games'}); } catch {} } } catch {}
      if (process.platform==='win32') {
        try {
          const script="[Console]::OutputEncoding=[Text.Encoding]::UTF8; @('HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games','HKLM:\\SOFTWARE\\GOG.com\\Games') | ForEach-Object { Get-ChildItem -LiteralPath $_ -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath | Select-Object gameName,path } } | ConvertTo-Json -Compress";
          const {stdout}=await run('powershell.exe',['-NoProfile','-Command',script],{windowsHide:true,timeout:10000,maxBuffer:1024*1024,signal:AbortSignal.any([shutdownSignal,signal])});
          if(stdout.trim()) for(const m of [JSON.parse(stdout.replace(/^\uFEFF/,''))].flat()) if(m.path && await isDir(m.path)) add({root:m.path,name:m.gameName||path.basename(m.path),store:'GOG'});
        } catch {}
      }
      const minecraft = path.join(process.env.APPDATA||'','.minecraft');
      if (process.env.APPDATA && await isDir(minecraft)) add({id:'minecraft',name:'Minecraft',root:minecraft,store:'Экземпляр Minecraft'});
    }
    const queue=roots.map(root=>({root:path.resolve(root),depth:0}));
    while(queue.length && !signal.aborted && this.state.visited<maxDirectories) {
      const batch=queue.splice(0,8);
      await Promise.all(batch.map(async ({root,depth})=>{
        if(signal.aborted)return;
        this.state.visited++; this.state.current=root;
        let entries;
        try { const st=await fs.lstat(root); if(st.isSymbolicLink())return; entries=await fs.readdir(root,{withFileTypes:true}); } catch {this.state.inaccessible++;return;}
        const names=new Set(entries.map(e=>e.name.toLowerCase()));
        for(const e of entries) {
          if(e.isSymbolicLink())continue;
          if(e.isFile()&&e.name.toLowerCase().startsWith('appmanifest_')&&e.name.endsWith('.acf')) {
            try { const text=await fs.readFile(path.join(root,e.name),'utf8'), appid=text.match(/"appid"\s+"(\d+)"/)?.[1], name=text.match(/"name"\s+"([^"\r\n]+)"/)?.[1], dir=text.match(/"installdir"\s+"([^"\r\n]+)"/)?.[1]; if(appid&&name&&dir&&!/[\\/]|\.\./.test(dir)){const location=path.join(root,'common',dir);if(await isDir(location))add({appid,name,root:location,store:'Steam'});} } catch {}
          }
          if(e.isFile()&&e.name.toLowerCase().endsWith('.exe')&&!ignoredExe.test(e.name)) {
            const knownId=signatureMap.get(e.name.toLowerCase());
            let location=root;
            if(/^(win64|x64)$/i.test(path.basename(root))&&/^binaries$/i.test(path.basename(path.dirname(root)))) location=path.dirname(path.dirname(root));
            if(/^(win64|x64)$/i.test(path.basename(root))&&/^bin$/i.test(path.basename(path.dirname(root)))) location=path.dirname(path.dirname(root));
            if(knownId) { const g=games.find(g=>g.id===knownId); if(g){if(g.modFolder?.split('/')[0].toLowerCase()===path.basename(location).toLowerCase())location=path.dirname(location);add({id:g.id,appid:g.steam,name:g.name,root:location,store:'Диск'});} }
            else if(names.has(`${e.name.slice(0,-4).toLowerCase()}_data`)) add({name:e.name.slice(0,-4).replaceAll('_',' '),root,store:'Unity · проверь название',...(names.has('bepinex')?{adapter:'bepinex'}:{})});
          }
          if(e.isDirectory()&&depth<maxDepth&&!excluded.test(e.name)) queue.push({root:path.join(root,e.name),depth:depth+1});
        }
        if(names.has('instance.cfg')&&await isDir(path.join(root,'.minecraft'))) add({id:'minecraft',name:path.basename(root),root:path.join(root,'.minecraft'),store:'Экземпляр Minecraft'});
      }));
      await new Promise(resolve=>setImmediate(resolve));
    }
    this.state.truncated=queue.length>0&&!signal.aborted;
    this.state.status=signal.aborted?'cancelled':'completed'; this.state.finishedAt=new Date().toISOString(); this.state.current='';
    return this.snapshot();
  }
}
