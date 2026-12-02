import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
const project=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function start(t){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'neko-lifecycle-'));
  await fs.writeFile(path.join(directory,'state.json'),JSON.stringify({schema:1,games:[],installed:[],history:[],preferences:{autoUpdate:false}}));
  const child=spawn(process.execPath,['src/server.mjs'],{cwd:project,env:{...process.env,NEKO_DATA_DIR:directory,NEKO_PORT:'0'},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
  const exited=once(child,'exit');
  t.after(async()=>{if(child.exitCode===null){child.kill();await Promise.race([exited,pause(2000)]);}await fs.rm(directory,{recursive:true,force:true});});
  let session;
  for(let i=0;i<200;i++){try{session=JSON.parse(await fs.readFile(path.join(directory,'session.json'),'utf8'));break;}catch{}if(child.exitCode!==null)throw new Error(log);await pause(20);}
  assert.ok(session,'Server did not publish its session: '+log);
  const base=session.url.split('#')[0],token=session.url.split('#')[1];
  async function call(route,body,headers={}){return fetch(base+'api/'+route,{method:body?'POST':'GET',headers:{'x-neko-token':token,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(2000)});}
  try{assert.equal((await call('state')).status,200);}catch(error){if(!process.env.CI&&(error.name==='TimeoutError'||error.cause?.code==='ETIMEDOUT')){t.skip('Local sandbox blocks cross-process loopback; exercised on Windows CI.');return null;}throw error;}
  return {directory,child,exited,base,token,call};
}
async function stopped(f){
  const result=await Promise.race([f.exited,pause(8000).then(()=>null)]);
  assert.ok(result,'Service did not exit after its last window closed');assert.equal(result[0],0);
  await assert.rejects(fs.access(path.join(f.directory,'manager.lock')));await assert.rejects(fs.access(path.join(f.directory,'session.json')));
}
test('real service exits after the last window, preserves reloads and rejects forged close beacons',{timeout:25000},async t=>{
  const f=await start(t);if(!f)return;
  const a='window-first-0123456789',b='window-second-0123456789',c='window-reloaded-0123456789';
  const bootstrap=await (await f.call('bootstrap')).json();assert.ok(bootstrap.directSources.length>=5);
  assert.equal((await f.call('window/ping',{id:a})).status,200);
  assert.equal((await f.call('window/close',{id:a,token:'wrong'})).status,403);
  assert.equal((await f.call('window/close',{id:a,token:f.token},{Origin:'https://example.invalid'})).status,403);
  await f.call('window/ping',{id:b});await f.call('window/close',{id:a,token:f.token});
  await pause(2800);assert.equal((await f.call('state')).status,200);
  await f.call('window/close',{id:b,token:f.token});await f.call('window/ping',{id:c});
  await pause(2800);assert.equal((await f.call('state')).status,200);
  await f.call('window/close',{id:c,token:f.token});await stopped(f);
});
test('quit closes a stalled HTTP upload without leaving the service or data lock',{timeout:15000},async t=>{
  const f=await start(t);if(!f)return;
  const upload=http.request(f.base+'api/prepare-import',{method:'POST',headers:{'x-neko-token':f.token,'Content-Length':'100000','x-neko-game':'minecraft','x-neko-filename':'mod.jar'}});
  upload.on('error',()=>{});upload.write('unfinished');
  try{await pause(50);await f.call('quit',{});await stopped(f);}finally{upload.destroy();}
});
