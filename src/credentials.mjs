import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { NekoError,readJson,writeJson } from './core/files.mjs';
export const credentialSources=['github','nexus','curseforge','modio'];
export class CredentialVault {
  constructor(directory,helper,codec){this.file=path.join(directory,'credentials.json');this.helper=helper;this.codec=codec;this.queue=Promise.resolve();}
  async transform(mode,value){
    if(this.codec)return this.codec(mode,value);
    if(process.platform!=='win32')throw new NekoError('Для хранения ключей требуется защищённое хранилище Windows.');
    try{await fs.access(this.helper);}catch{throw new NekoError('Сохранение API-ключей доступно в установленной сборке Neko.');}
    return new Promise((resolve,reject)=>{
      const child=spawn(this.helper,[mode],{windowsHide:true,stdio:['pipe','pipe','pipe']});let output='',failed=false;
      const timeout=setTimeout(()=>{failed=true;child.kill();reject(new NekoError('Хранилище Windows не ответило.'));},15000);
      child.stdout.on('data',c=>{output+=c.toString('utf8');if(output.length>65536){failed=true;child.kill();}});
      child.stderr.on('data',()=>{});child.once('error',()=>{clearTimeout(timeout);reject(new NekoError('Не удалось открыть защищённое хранилище.'));});
      child.once('close',code=>{clearTimeout(timeout);if(code||failed)reject(new NekoError('Не удалось прочитать ключ из защищённого хранилища.'));else resolve(output);});
      child.stdin.on('error',()=>{});child.stdin.end(value,'utf8');
    });
  }
  async status(){const values=await readJson(this.file,{});return Object.fromEntries(credentialSources.map(s=>[s,!!values[s]||!!process.env[`NEKO_${s.toUpperCase()}_KEY`]]));}
  async get(source){if(!credentialSources.includes(source))return '';const env=process.env[`NEKO_${source.toUpperCase()}_KEY`];if(env)return env;const data=await readJson(this.file,{});return data[source]?this.transform('unprotect',data[source]):'';}
  save(source,value){
    const task=this.queue.then(async()=>{
      if(!credentialSources.includes(source)||typeof value!=='string'||value.length>8192||/[\r\n\0]/.test(value))throw new NekoError('Некорректный API-ключ.');
      const data=await readJson(this.file,{});value=value.trim();if(value)data[source]=await this.transform('protect',value);else delete data[source];await writeJson(this.file,data);return this.status();
    });this.queue=task.catch(()=>{});return task;
  }
}
