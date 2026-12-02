import test from 'node:test';
import assert from 'node:assert/strict';
import { ProviderService } from '../src/providers.mjs';
import { DIRECT_SOURCES } from '../public/direct-sources.js';
import { readZip } from '../src/core/archive.mjs';
import { zip } from './helpers.mjs';

test('default search uses only public direct-download providers and never requests credentials',async()=>{
  const p=new ProviderService({get:async()=>{throw new Error('No credentials should be needed');}});
  const calls=[];p.searchOne=async source=>{calls.push(source);return {mods:[],total:0};};
  const result=await p.search({id:'test',name:'Test'});
  assert.deepEqual(calls,DIRECT_SOURCES);assert.ok(result.statuses.every(s=>s.status==='ok'));
  assert.ok(!calls.some(s=>['nexus','curseforge','modio'].includes(s)));
});
test('Thunderstore downloads exact selected and dependency versions without using latest metadata',async()=>{
  const previous=globalThis.fetch,calls=[];
  globalThis.fetch=async value=>{
    const u=new URL(value);calls.push(u.href);
    if(u.pathname==='/api/experimental/package/Neko/Main/2.0.0/')return Response.json({version_number:'2.0.0',dependencies:['Neko-Dep-1.0.0'],download_url:'https://gcdn.thunderstore.io/main.zip'});
    if(u.pathname==='/api/experimental/package/Neko/Dep/1.0.0/')return Response.json({version_number:'1.0.0',dependencies:[],download_url:'https://gcdn.thunderstore.io/dep.zip'});
    if(u.hostname==='gcdn.thunderstore.io')return new Response(zip([{path:u.pathname.includes('dep')?'dep.dll':'main.dll',data:'DLL'}]));
    throw new Error('Unexpected request: '+u.href);
  };
  try{
    const p=new ProviderService({get:async()=>''}),r=await p.thunderstoreBundle('Neko/Main','2.0.0',{id:'valheim'});
    assert.equal(r.dependencies,1);assert.equal(readZip(r.data).length,2);
    assert.ok(calls.some(u=>u.endsWith('/Neko/Dep/1.0.0/')));
  }finally{globalThis.fetch=previous;}
});
