import { createHash } from 'node:crypto';
import { NekoError } from './core/files.mjs';
import { shutdownSignal,abortWork } from './shutdown.mjs';
const cache=new Map();
export const abortNetwork=abortWork;
export function allowedUrl(value,hosts){
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443'||!hosts.some(h=>h.startsWith('*.')?u.hostname.endsWith(h.slice(1))&&u.hostname!==h.slice(2):u.hostname===h))throw new NekoError('Источник вернул неразрешённый адрес.','URL');
  return u;
}
export async function requestBytes(url,{hosts,headers={},body,limit=128*1024*1024,signal,progress,timeout=45000}={}){
  let target=allowedUrl(url,hosts);const first=target.hostname;
  const combined=AbortSignal.any([shutdownSignal,AbortSignal.timeout(timeout),...(signal?[signal]:[])]);
  for(let redirects=0;redirects<5;redirects++){
    const authHeaders=target.hostname===first?headers:{};
    const response=await fetch(target,{method:body?'POST':'GET',headers:{'User-Agent':'NekoModLauncher/0.2.0',Accept:'application/json, */*',...authHeaders,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'manual',signal:combined});
    if([301,302,303,307,308].includes(response.status)){const location=response.headers.get('location');await response.body?.cancel();if(!location||body)throw new NekoError('Неожиданное перенаправление API.');target=allowedUrl(new URL(location,target),hosts);continue;}
    if(!response.ok){await response.body?.cancel();throw new NekoError(response.status===429?'Лимит запросов источника исчерпан. Повтори позже.':response.status===401||response.status===403?'Площадка временно не разрешила доступ. Попробуй другой доступный файл.':`Источник ответил HTTP ${response.status}.`,response.status===401||response.status===403?'AUTH':'SOURCE');}
    const length=Number(response.headers.get('content-length'))||0;if(length>limit){await response.body?.cancel();throw new NekoError('Файл превышает лимит этой версии приложения.');}
    const chunks=[];let size=0;
    for await(const chunk of response.body){size+=chunk.length;if(size>limit)throw new NekoError('Файл превышает допустимый размер.');chunks.push(chunk);progress?.(size,length);}
    return Buffer.concat(chunks);
  }
  throw new NekoError('Слишком много перенаправлений.');
}
export async function requestJson(url,options={}){
  const key=createHash('sha256').update(JSON.stringify([url,options.headers||{},options.body||null])).digest('hex');
  if(cache.has(key)&&cache.get(key).until>Date.now())return structuredClone(cache.get(key).data);
  const bytes=await requestBytes(url,{limit:12*1024*1024,timeout:16000,...options});
  let data;try{data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));}catch{throw new NekoError('Источник вернул данные в неизвестном формате.');}
  if(data?.error===true)throw new NekoError('Источник сообщил об ошибке запроса.');
  if(cache.size>150)cache.delete(cache.keys().next().value);
  cache.set(key,{until:Date.now()+(options.cacheMs??60000),data});return structuredClone(data);
}
