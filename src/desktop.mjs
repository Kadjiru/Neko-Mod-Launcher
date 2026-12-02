import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { NekoError } from './core/files.mjs';
import { shutdownSignal } from './shutdown.mjs';
const runFile=promisify(execFile);
const run=(file,args,options={})=>runFile(file,args,{...options,signal:options.signal?AbortSignal.any([shutdownSignal,options.signal]):shutdownSignal});

export async function chooseFolder() {
  if (process.platform !== 'win32') throw new NekoError('На этой системе укажите путь к папке вручную.');
  const script = "Add-Type -AssemblyName System.Windows.Forms; $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = 'Neko — выберите папку игры'; $dialog.ShowNewFolderButton = $false; if ($dialog.ShowDialog() -eq 'OK') { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::Write($dialog.SelectedPath) }";
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { windowsHide: true, timeout: 300000, maxBuffer: 8192 });
  return stdout.replace(/^\uFEFF/, '').trim();
}
export async function scanSteam({signal}={}) {
  const roots = new Set();
  if (process.platform === 'win32') {
    try {
      const { stdout } = await run('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 5000,signal });
      const match = stdout.match(/SteamPath\s+REG_SZ\s+(.+)/i);
      if (match) roots.add(match[1].trim().replaceAll('/', '\\'));
    } catch { /* Steam is optional. */ }
    if (process.env['ProgramFiles(x86)']) roots.add(path.join(process.env['ProgramFiles(x86)'], 'Steam'));
  }
  const libraries = new Set(roots);
  for (const root of roots) {
    try {
      const text = await fs.readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const match of text.matchAll(/"path"\s+"([^"\r\n]+)"/g)) libraries.add(match[1].replaceAll('\\\\', '\\'));
    } catch { /* Absent library. */ }
  }
  const found = [];
  for (const library of libraries) {
    try {
      const folder = path.join(library, 'steamapps');
      for (const filename of await fs.readdir(folder)) {
        if (!/^appmanifest_\d+\.acf$/.test(filename)) continue;
        const text = await fs.readFile(path.join(folder, filename), 'utf8');
        const appid = text.match(/"appid"\s+"(\d+)"/)?.[1];
        const name = text.match(/"name"\s+"([^"\r\n]+)"/)?.[1];
        const install = text.match(/"installdir"\s+"([^"\r\n]+)"/)?.[1];
        if (appid && name && install && !/[\\/]|\.\./.test(install)) {
          const root = path.join(folder, 'common', install);
          try { if ((await fs.stat(root)).isDirectory()) found.push({ appid, name, root }); } catch { /* uninstalled */ }
        }
      }
    } catch { /* No Steam at this path. */ }
  }
  return found;
}
export async function openWindow(url,{directory,onExit=()=>{}}={}) {
  if(process.platform==='win32'){
    const candidates=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(r=>path.join(r,'Microsoft','Edge','Application','msedge.exe'));
    for(const executable of candidates){
      try{
        await fs.access(executable);
        const ownerRoot=path.resolve(directory),profile=await fs.mkdtemp(path.join(ownerRoot,'.browser-'));
        const child=spawn(executable,[`--user-data-dir=${profile}`,'--no-first-run','--disable-background-mode',`--app=${url}`,'--window-size=1480,960'],{stdio:'ignore',windowsHide:false});
        child.once('error',onExit);child.once('exit',onExit);let stopping;
        return {profile,pid:child.pid,stop(){return stopping||=(async()=>{
          if(child.exitCode===null&&!child.killed){try{await runFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:5000});}catch{}}
          // Remove only the randomly created, private profile owned by this launch.
          if(path.dirname(path.resolve(profile))===ownerRoot){try{const st=await fs.lstat(profile);if(!st.isSymbolicLink())await fs.rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}
        })();}};
      }catch{}
    }
    const child=spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{detached:true,stdio:'ignore',windowsHide:false});child.on('error',()=>{});child.unref();
  }
  return null;
}
