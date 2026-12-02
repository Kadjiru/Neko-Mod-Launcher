import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicWrite,readJson,writeJson,sha256,inside,safeRelative,NekoError } from './core/files.mjs';
export class DownloadLibrary{
  constructor(directory,providers){this.directory=path.join(directory,'downloads');this.index=path.join(this.directory,'index.json');this.providers=providers;this.records=[];this.running=new Map();this.tasks=new Set();this.saving=Promise.resolve();this.closing=false;}
  async init(){await fs.mkdir(this.directory,{recursive:true});this.records=await readJson(this.index,[]);if(!Array.isArray(this.records))throw new NekoError('Повреждён список загрузок.');for(const r of this.records)if(['queued','downloading'].includes(r.status)){r.status='error';r.error='Загрузка прервана предыдущим завершением приложения.';}return this;}
  snapshot(){return this.records.map(({cacheFile,...r})=>structuredClone(r));}
  persist(){const snapshot=structuredClone(this.records);const task=this.saving.then(()=>writeJson(this.index,snapshot));this.saving=task.catch(()=>{});return task;}
  async start(request,game){
    if(this.closing)throw new NekoError('Neko завершает работу.');
    if(this.records.filter(r=>['queued','downloading'].includes(r.status)).length>=10)throw new NekoError('В очереди уже 10 загрузок. Дождись завершения.');
    const id=randomUUID(),record={id,source:request.source,projectId:request.id,fileId:String(request.fileId),gameId:game.id,name:String(request.title||request.id).slice(0,150),status:'queued',downloaded:0,total:0,createdAt:new Date().toISOString()};
    this.records.unshift(record);await this.persist();
    if(this.closing){record.status='cancelled';await this.persist();return this.snapshot();}
    const controller=new AbortController();this.running.set(id,controller);
    const task=this.perform(record,request,game,controller);this.tasks.add(task);task.finally(()=>this.tasks.delete(task)).catch(()=>{});return this.snapshot();
  }
  async perform(record,request,game,controller){
    try{
      while(this.records.some(r=>r.id!==record.id&&r.status==='downloading')&&this.records.filter(r=>r.status==='downloading').length>=2){if(controller.signal.aborted)throw new NekoError('Загрузка отменена.');await new Promise(r=>setTimeout(r,200));}
      if(controller.signal.aborted)throw new NekoError('Загрузка отменена.');record.status='downloading';await this.persist();
      const result=await this.providers.download(request.source,request.id,request.fileId,game,{title:request.title,version:request.version,loader:request.loader},{signal:controller.signal,progress:(n,total)=>{record.downloaded=n;record.total=total;}});
      if(controller.signal.aborted)throw new NekoError('Загрузка отменена.');
      record.filename=safeRelative(path.basename(result.filename));record.cacheFile=`${record.id}/${record.filename}`;
      await atomicWrite(inside(this.directory,record.cacheFile),result.data);
      record.sha256=sha256(result.data);record.bytes=result.data.length;record.hashVerified=!!result.hashVerified;record.dependencies=result.dependencies||0;record.metadata=result.metadata;record.name=result.metadata.name||record.name;record.status='ready';record.finishedAt=new Date().toISOString();
    }catch(e){record.status=controller.signal.aborted?'cancelled':'error';record.error=e instanceof NekoError?e.message:'Не удалось загрузить файл. Проверь подключение и повтори попытку.';}
    finally{this.running.delete(record.id);await this.persist();}
  }
  cancel(id){this.running.get(id)?.abort();return this.snapshot();}
  async folder(id){const r=this.records.find(r=>r.id===id);if(!r||r.status!=='ready')throw new NekoError('Сначала дождись загрузки файла.');const file=inside(this.directory,r.cacheFile);await fs.access(file);return path.dirname(file);}
  async prepare(id,gameId,manager){const r=this.records.find(r=>r.id===id);if(!r||r.status!=='ready')throw new NekoError('Сначала дождись загрузки файла.');if(r.gameId!==gameId)throw new NekoError('Мод загружен для другой игры.');const data=await fs.readFile(inside(this.directory,r.cacheFile));if(sha256(data)!==r.sha256)throw new NekoError('Скачанный файл изменился. Загрузи его повторно.');return manager.prepare(gameId,r.filename,data,r.metadata);}
  beginClose(){this.closing=true;for(const controller of this.running.values())controller.abort();}
  async close(){this.beginClose();await Promise.allSettled([...this.tasks]);await this.saving;}
}
