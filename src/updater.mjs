import fs from 'node:fs/promises';
import path from 'node:path';
import { requestJson,requestBytes,allowedUrl } from './network.mjs';
import { sha256,atomicWrite,writeJson,readJson,inside,NekoError } from './core/files.mjs';
export const UPDATE_REPOSITORY='Kadjiru/Neko-Mod-Launcher';
export function versionNumber(value){const m=String(value).match(/^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);if(!m)throw new NekoError('Некорректная версия обновления.');return m.slice(1).map(Number);}
export function newerVersion(candidate,current){const a=versionNumber(candidate),b=versionNumber(current);for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]>b[i];}return false;}
export function validateUpdate(manifest,release){
  const version=versionNumber(manifest.version).join('.'),name=`Neko-Mod-Launcher-Setup-${version}-x64.exe`;
  if(versionNumber(release.tag_name).join('.')!==version)throw new NekoError('Версия релиза не совпадает с манифестом.');
  if(manifest.schema!==1||manifest.repository!==UPDATE_REPOSITORY||manifest.filename!==name||!/^[a-f0-9]{64}$/i.test(manifest.sha256||'')||!Number.isSafeInteger(manifest.bytes)||manifest.bytes<=0||manifest.bytes>256*1024*1024)throw new NekoError('Манифест обновления не прошёл проверку.');
  const asset=release.assets?.find(a=>a.name===name);
  if(!asset||asset.size!==manifest.bytes)throw new NekoError('Файл обновления не совпадает с манифестом.');
  const url=allowedUrl(asset.browser_download_url,['github.com']);
  if(!url.pathname.startsWith(`/${UPDATE_REPOSITORY}/releases/download/`)||decodeURIComponent(url.pathname.split('/').at(-1))!==name)throw new NekoError('Обновление указывает на другой репозиторий.');
  return {...manifest,url:url.href,releaseUrl:release.html_url};
}
export class AutoUpdater{
  constructor(directory,current,{managed=false,fetchJson=requestJson,fetchData=requestBytes}={}){this.directory=path.join(directory,'updates');this.current=current;this.managed=managed;this.fetchJson=fetchJson;this.fetchData=fetchData;this.state={status:'idle',current,managed};this.operation=null;}
  snapshot(){const {localFile,...value}=this.state;return structuredClone(value);}
  async check(channel='alpha'){
    if(this.operation)return this.snapshot();
    this.state={...this.state,status:'checking',error:undefined};
    try{
      const list=await this.fetchJson(`https://api.github.com/repos/${UPDATE_REPOSITORY}/releases?per_page=20`,{hosts:['api.github.com'],cacheMs:60000});
      const releases=list.filter(r=>!r.draft&&(channel==='alpha'||!r.prerelease)&&r.assets?.some(a=>a.name==='update.json'));
      const candidates=[];for(const r of releases){try{const tag=r.tag_name.replace(/^v/,'').split('-')[0];if(newerVersion(tag,this.current))candidates.push(r);}catch{}}
      candidates.sort((a,b)=>{const aa=versionNumber(a.tag_name),bb=versionNumber(b.tag_name);return bb[0]-aa[0]||bb[1]-aa[1]||bb[2]-aa[2]||Date.parse(b.published_at)-Date.parse(a.published_at);});
      if(!candidates.length){this.state={status:'current',current:this.current,managed:this.managed,checkedAt:new Date().toISOString()};return this.snapshot();}
      const release=candidates[0],asset=release.assets.find(a=>a.name==='update.json');allowedUrl(asset.browser_download_url,['github.com']);
      if(!new URL(asset.browser_download_url).pathname.startsWith(`/${UPDATE_REPOSITORY}/releases/download/`))throw new NekoError('Неверный адрес манифеста обновления.');
      const manifest=await this.fetchJson(asset.browser_download_url,{hosts:['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'],limit:32768,cacheMs:60000});
      const update=validateUpdate(manifest,release);if(!newerVersion(update.version,this.current))throw new NekoError('Версия из манифеста не новее установленной.');
      this.state={status:'available',current:this.current,managed:this.managed,update,checkedAt:new Date().toISOString()};
    }catch(e){this.state={...this.state,status:'error',error:e instanceof NekoError?e.message:'Не удалось проверить обновления. Проверь подключение.'};}
    return this.snapshot();
  }
  download(){
    if(this.operation)return this.operation;
    this.operation=this.performDownload().finally(()=>{this.operation=null;});return this.operation;
  }
  async performDownload(){
    if(!['available','error'].includes(this.state.status)||!this.state.update)throw new NekoError('Сначала проверь наличие обновления.');
    const update=this.state.update;this.state.status='downloading';this.state.error=undefined;
    try{
      const data=await this.fetchData(update.url,{hosts:['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'],limit:256*1024*1024,timeout:180000,progress:(downloaded,total)=>{this.state.downloaded=downloaded;this.state.total=total;}});
      if(data.length!==update.bytes||sha256(data)!==update.sha256.toLowerCase())throw new NekoError('Контрольная сумма обновления не совпадает. Установка запрещена.');
      const file=inside(this.directory,`${update.version}/${update.filename}`);await atomicWrite(file,data);this.state.localFile=file;this.state.status='ready';
    }catch(e){this.state.status='error';this.state.error=e instanceof NekoError?e.message:'Не удалось скачать обновление.';}
    return this.snapshot();
  }
  async verifiedInstaller(){
    if(this.state.status!=='ready'||!this.state.localFile)throw new NekoError('Обновление ещё не готово.');
    const bytes=await fs.readFile(this.state.localFile);if(sha256(bytes)!==this.state.update.sha256.toLowerCase())throw new NekoError('Файл обновления изменился.');
    return this.state.localFile;
  }
  async ticket(){
    if(!this.managed)throw new NekoError('Автоматический перезапуск доступен в установленной версии Neko.');
    const installer=await this.verifiedInstaller();
    await writeJson(path.join(this.directory,'pending.json'),{installer,sha256:this.state.update.sha256.toLowerCase(),version:this.state.update.version});return true;
  }
}
