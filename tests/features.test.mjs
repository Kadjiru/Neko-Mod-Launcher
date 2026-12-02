import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fixture,zip } from './helpers.mjs';
import { mapAdditional } from '../src/core/adapter-recipes.mjs';
import { makeBundle } from '../src/core/bundle.mjs';
import { readZip } from '../src/core/archive.mjs';
import { sha256 } from '../src/core/files.mjs';
import { GameScanner,detectedDefinition } from '../src/scanner.mjs';
import { CredentialVault } from '../src/credentials.mjs';
import { DownloadLibrary } from '../src/downloads.mjs';
import { AutoUpdater,validateUpdate,newerVersion,UPDATE_REPOSITORY } from '../src/updater.mjs';
import { ProviderService } from '../src/providers.mjs';
import { requestBytes,allowedUrl } from '../src/network.mjs';

test('installation recipes keep opaque formats and reject saves, executables and FOMOD',()=>{
  const map=(adapter,name,data,extra={})=>mapAdditional({adapter,...extra},name,Buffer.isBuffer(data)?data:Buffer.from(data));
  assert.equal(map('bepinex','plugin.dll','DLL')[0].path,'BepInEx/plugins/plugin.dll');
  assert.equal(map('bepinex','pack.zip',zip([{path:'BepInExPack_Test/BepInEx/core/a.dll',data:'A'}]))[0].path,'BepInEx/core/a.dll');
  assert.equal(map('unreal','a.pak','PAK',{modFolder:'Pal/Content/Paks/~mods/'})[0].path,'Pal/Content/Paks/~mods/a.pak');
  assert.throws(()=>map('unreal','a.pak','PAK'));
  assert.equal(map('skyrim','pack.zip',zip([{path:'Data/Meshes/a.nif',data:'A'}]))[0].path,'Data/Meshes/a.nif');
  assert.throws(()=>map('skyrim','pack.zip',zip([{path:'fomod/ModuleConfig.xml',data:'A'}])));
  assert.throws(()=>map('generic','pack.zip',zip([{path:'Saves/a.dat',data:'A'}])));
  assert.throws(()=>map('melonloader','setup.exe','A'));
  assert.equal(map('generic','pack.zip',zip([{path:'manifest.json',data:'{}'}]))[0].path,'Mods/manifest.json');
  assert.deepEqual(map('sims4','a.ts4script','ZIP')[0],{path:'Mods/a.ts4script',data:Buffer.from('ZIP')});
  const factorio=zip([{path:'Demo_1.0.0/info.json',data:'{}'}]);
  assert.deepEqual(map('factorio','Demo_1.0.0.zip',factorio)[0],{path:'mods/Demo_1.0.0.zip',data:factorio});
  assert.throws(()=>map('factorio','a.zip',zip([{path:'x.txt',data:'A'}])));
  assert.equal(map('ksp','pack.zip',zip([{path:'Release/GameData/Demo/a.cfg',data:'A'}]))[0].path,'GameData/Demo/a.cfg');
  assert.equal(map('bg3','Demo.pak','A')[0].path,'Mods/Demo.pak');
  assert.equal(map('terraria','Demo.tmod','A')[0].path,'Mods/Demo.tmod');
});

test('shared dependencies cannot be removed while another managed mod needs them',async()=>{
  const f=await fixture();try{
    const common=await f.manager.prepare('minecraft','dependency.jar',Buffer.from('DEPENDENCY'));
    await f.manager.install(common.id);
    const plan=await f.manager.prepare('minecraft','bundle.zip',zip([{path:'dependency.jar',data:'DEPENDENCY'},{path:'new.jar',data:'NEW'}]),{reuseDependencies:true});
    assert.equal(plan.reused,1);assert.equal(plan.fileCount,1);
    await f.manager.install(plan.id);
    await assert.rejects(f.manager.uninstall(common.id),{code:'DEPENDENCIES'});
    assert.equal(await fs.readFile(path.join(f.game,'mods/dependency.jar'),'utf8'),'DEPENDENCY');
    await f.manager.uninstall(plan.id);await f.manager.uninstall(common.id);
    assert.equal(f.manager.state.installed.length,0);
  }finally{await f.dispose();}
});

test('custom game recipes persist and cannot change with installed mods',async()=>{
  const f=await fixture();try{
    const customRoot=path.join(f.root,'custom');await fs.mkdir(customRoot);
    await f.manager.discoveries([{id:'custom-test',name:'My Game',sources:['github']}]);
    await assert.rejects(f.manager.registerGame('custom-test',customRoot));
    await f.manager.registerGame('custom-test',customRoot,{adapter:'bepinex'});
    const p=await f.manager.prepare('custom-test','demo.dll',Buffer.from('DLL'));await f.manager.install(p.id);
    await assert.rejects(f.manager.registerGame('custom-test',customRoot,{adapter:'generic'}));
    assert.equal(f.manager.definitions().find(g=>g.id==='custom-test').adapter,'bepinex');
  }finally{await f.dispose();}
});

test('disk scan finds Steam and Unity games and uses the correct Unreal root',async()=>{
  const f=await fixture();try{
    const acf=path.join(f.root,'SteamLibrary/steamapps');await fs.mkdir(path.join(acf,'common/HiddenGame'),{recursive:true});
    await fs.writeFile(path.join(acf,'appmanifest_999999.acf'),'"appid" "999999"\n"name" "Hidden Game"\n"installdir" "HiddenGame"');
    const unity=path.join(f.root,'Other/SoftGame');await fs.mkdir(path.join(unity,'SoftGame_Data'),{recursive:true});await fs.writeFile(path.join(unity,'SoftGame.exe'),'');
    const unreal=path.join(f.root,'Palworld/Pal/Binaries/Win64');await fs.mkdir(unreal,{recursive:true});await fs.writeFile(path.join(unreal,'Palworld-Win64-Shipping.exe'),'');
    const scanner=new GameScanner();scanner.start([f.root],{stores:false});await scanner.promise;
    assert.equal(scanner.state.status,'completed');
    assert.ok(scanner.state.found.some(g=>g.appid==='999999'));
    assert.ok(scanner.state.found.some(g=>g.name==='SoftGame'));
    assert.equal(scanner.state.found.find(g=>g.id==='palworld').root,path.join(f.root,'Palworld'));
    assert.equal(detectedDefinition(scanner.state.found.find(g=>g.appid==='999999')).id,'steam-999999');
    scanner.start([f.root],{stores:false,maxDirectories:1});await scanner.promise;assert.equal(scanner.state.truncated,true);
    scanner.start([f.root],{stores:false});scanner.cancel();await scanner.promise;assert.equal(scanner.state.status,'cancelled');
  }finally{await f.dispose();}
});

test('credentials are encrypted before persistence and only presence reaches the UI',async()=>{
  const f=await fixture();try{
    const vault=new CredentialVault(f.data,'',async(mode,value)=>mode==='protect'?'encrypted:'+Buffer.from(value).toString('base64'):Buffer.from(value.slice(10),'base64').toString());
    const state=await vault.save('nexus','SECRET-NEKO-KEY');assert.equal(state.nexus,true);
    assert.ok(!(await fs.readFile(vault.file,'utf8')).includes('SECRET-NEKO-KEY'));
    assert.equal(await vault.get('nexus'),'SECRET-NEKO-KEY');
    await assert.rejects(vault.save('nexus','x\nheader: y'));
    await vault.save('nexus','');assert.equal((await vault.status()).nexus,false);
  }finally{await f.dispose();}
});

async function ready(library){for(let i=0;i<100;i++){if(library.records.every(r=>!['queued','downloading'].includes(r.status)))return;await new Promise(r=>setTimeout(r,5));}throw new Error('Download did not finish');}
test('download library binds files to the game and rejects modified cached bytes',async()=>{
  const f=await fixture();try{
    const provider={download:async()=>({filename:'a.jar',data:Buffer.from('JAR'),metadata:{name:'Demo',source:'test'},hashVerified:true})};
    const library=await new DownloadLibrary(f.data,provider).init();
    await library.start({source:'test',id:'demo',fileId:'1'}, {id:'minecraft'});await ready(library);
    const record=library.records[0];assert.equal(record.status,'ready');assert.equal(library.snapshot()[0].cacheFile,undefined);
    await assert.rejects(library.prepare(record.id,'other',f.manager));
    assert.equal((await library.prepare(record.id,'minecraft',f.manager)).fileCount,1);
    await fs.writeFile(path.join(library.directory,record.cacheFile),'CHANGED');
    await assert.rejects(library.prepare(record.id,'minecraft',f.manager));await library.close();
  }finally{await f.dispose();}
});

function releaseFixture(data,version='0.3.0'){
  const filename=`Neko-Mod-Launcher-Setup-${version}-x64.exe`,base=`https://github.com/${UPDATE_REPOSITORY}/releases/download/v${version}-alpha.1/`;
  const manifest={schema:1,repository:UPDATE_REPOSITORY,version,filename,sha256:sha256(data),bytes:data.length};
  const release={tag_name:`v${version}-alpha.1`,prerelease:true,html_url:'https://github.com/'+UPDATE_REPOSITORY+'/releases',assets:[{name:'update.json',browser_download_url:base+'update.json'},{name:filename,size:data.length,browser_download_url:base+filename}]};
  return {manifest,release};
}
test('updater validates repository, version, size and SHA before creating a restart ticket',async()=>{
  const f=await fixture();try{
    const data=Buffer.from('MZ-TEST-INSTALLER'),{manifest,release}=releaseFixture(data);
    assert.equal(newerVersion('0.3.0-alpha.1','0.2.0'),true);assert.equal(newerVersion('0.2.0-alpha.99','0.2.0'),false);
    assert.throws(()=>validateUpdate({...manifest,repository:'wrong/repo'},release));
    assert.throws(()=>validateUpdate(manifest,{...release,tag_name:'v0.4.0'}));
    assert.throws(()=>validateUpdate({...manifest,bytes:999},release));
    const options={managed:true,fetchJson:async url=>url.includes('api.github.com')?[release]:manifest,fetchData:async()=>data};
    const updater=new AutoUpdater(f.data,'0.2.0',options);assert.equal((await updater.check()).status,'available');
    assert.equal((await updater.download()).status,'ready');assert.equal(updater.snapshot().localFile,undefined);
    await updater.ticket();assert.equal(JSON.parse(await fs.readFile(path.join(f.data,'updates/pending.json'),'utf8')).sha256,manifest.sha256);
    await fs.writeFile(updater.state.localFile,'CORRUPT');await assert.rejects(updater.ticket());
    const corrupt=new AutoUpdater(f.data,'0.2.0',{...options,fetchData:async()=>Buffer.from('BAD')});await corrupt.check();assert.equal((await corrupt.download()).status,'error');
    const stable=new AutoUpdater(f.data,'0.2.0',options);assert.equal((await stable.check('stable')).status,'current');
  }finally{await f.dispose();}
});

test('bundle builder rejects conflicting versions and deduplicates identical shared files',()=>{
  assert.equal(readZip(makeBundle([{path:'x.jar',data:'A'},{path:'X.jar',data:'A'}])).length,1);
  assert.throws(()=>makeBundle([{path:'x.jar',data:'A'},{path:'X.jar',data:'B'}]),{code:'DEPENDENCIES'});
});

test('new providers normalize search, resolve required dependencies and verify original hashes',async()=>{
  const previous=globalThis.fetch,calls=[];const a=Buffer.from('A'),b=Buffer.from('B');
  const item=(id,project,bytes,deps=[])=>({id,project_id:project,version_type:'release',game_versions:['1.21.3'],loaders:['fabric'],dependencies:deps,files:[{filename:project+'.jar',url:'https://cdn.modrinth.com/'+project+'.jar',hashes:{sha512:createHash('sha512').update(bytes).digest('hex')}}]});
  globalThis.fetch=async(url,options)=>{const u=new URL(url);calls.push([u.href,options]);let value;
    if(u.pathname==='/v2/search')value={total_hits:1,hits:[{project_id:'nekoMain',title:'Soft Mod',description:'Demo',author:'Cat',downloads:1,categories:[]}]};
    else if(u.pathname==='/v2/project/nekoMain/version')value=[item('mainV','nekoMain',a,[{project_id:'nekoDep',dependency_type:'required'}])];
    else if(u.pathname==='/v2/project/nekoDep/version')value=[item('depV','nekoDep',b)];
    else if(u.pathname==='/v2/project/nekoMain')value={title:'Soft Mod'};
    else if(u.hostname==='cdn.modrinth.com')return new Response(u.pathname.includes('nekoDep')?b:a);
    else if(u.hostname==='api.github.com')value=[{tag_name:'1.0',draft:false,prerelease:false,assets:[{id:17,name:'Mod.zip',size:3},{id:18,name:'setup.exe',size:4}]}];
    else throw new Error('Unexpected URL '+u.href);
    return Response.json(value);
  };
  try{
    const p=new ProviderService({get:async()=>''}),game={id:'minecraft',name:'Minecraft'};
    const result=await p.search(game,{source:'modrinth'});assert.equal(result.mods[0].gameId,'minecraft');
    const bundle=await p.modrinthBundle('nekoMain','1.21.3','fabric');assert.equal(bundle.dependencies,1);assert.equal(bundle.hashVerified,true);assert.equal(readZip(bundle.data).length,2);
    assert.equal((await p.files('github','Cat/Soft',game)).length,1);
    const denied=await p.search(game,{source:'curseforge'});assert.equal(denied.statuses[0].status,'key-required');
    assert.ok(calls.some(([u])=>u.includes('nekoDep/version')));
  }finally{globalThis.fetch=previous;}
});

test('network redirects discard credentials and block unapproved destinations',async()=>{
  const previous=globalThis.fetch,calls=[];
  try{
    globalThis.fetch=async(url,options)=>{calls.push(options.headers);return calls.length===1?new Response(null,{status:302,headers:{location:'https://cdn.neko.test/file'}}):new Response('OK');};
    assert.equal((await requestBytes('https://api.neko.test/file',{hosts:['api.neko.test','cdn.neko.test'],headers:{Authorization:'SECRET'}})).toString(),'OK');
    assert.equal(calls[0].Authorization,'SECRET');assert.equal(calls[1].Authorization,undefined);
    assert.throws(()=>allowedUrl('https://cdn.neko.test.evil.invalid/a',['*.neko.test']));
    assert.throws(()=>allowedUrl('http://127.0.0.1/a',['127.0.0.1']));
  }finally{globalThis.fetch=previous;}
});

test('Thunderstore uses the current paginated API and GameBanana sends name-filter operators',async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async value=>{const u=new URL(value);
    if(u.hostname==='thunderstore.io'){assert.equal(u.pathname,'/api/cyberstorm/listing/neko-test/');return Response.json({count:21,next:'next',results:[{namespace:'Cat',name:'Soft_Plugin',description:'Soft',categories:[]}]});}
    if(u.pathname==='/apiv11/Game/Index'){assert.equal(u.searchParams.get('_aFilters[Generic_Name]'),'contains,Neko Test');return Response.json({_aRecords:[{_idRow:99991,_sName:'Neko Test'}]});}
    assert.equal(u.searchParams.get('_aFilters[Generic_Name]'),'contains,flower');return Response.json({_aMetadata:{_nRecordCount:1,_bIsComplete:true},_aRecords:[{_idRow:77771,_sName:'Flower',_aGame:{_idRow:99991}}]});
  };
  try{const service=new ProviderService({get:async()=>''});const ts=await service.search({id:'neko-test',name:'Neko Test',community:'neko-test'},{source:'thunderstore'});assert.equal(ts.mods[0].id,'Cat/Soft_Plugin');assert.equal(ts.more,true);const gb=await service.search({id:'neko-test',name:'Neko Test'},{source:'gamebanana',query:'flower'});assert.equal(gb.mods[0].id,'77771');}finally{globalThis.fetch=previous;}
});

test('SpaceDock discovers game IDs instead of relying on documentation example IDs',async()=>{
  const previous=globalThis.fetch;
  globalThis.fetch=async value=>{const u=new URL(value);if(u.pathname==='/api/games')return Response.json([{id:3102,name:'Kerbal Space Program'}]);if(u.pathname==='/api/search/mod')return Response.json([{id:1,game_id:3102,name:'Rocket'},{id:2,game_id:9,name:'Other Game'}]);assert.equal(u.searchParams.get('game_id'),'3102');return Response.json({total:100,count:24,pages:5,result:[{id:1,game_id:3102,name:'Rocket'}]});};
  try{const p=new ProviderService({get:async()=>''}),game={id:'ksp',name:'Kerbal Space Program'};const a=await p.search(game,{source:'spacedock'});assert.equal(a.total,100);assert.equal(a.mods.length,1);const b=await p.search(game,{source:'spacedock',query:'Rocket'});assert.equal(b.mods.length,1);}finally{globalThis.fetch=previous;}
});
