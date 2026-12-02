import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ModManager } from '../src/core/manager.mjs';
import { ProviderService } from '../src/providers.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'neko-direct-'));
const service=new ProviderService({get:async()=>''});let manager;
try{
  manager=await new ModManager(path.join(root,'data')).init();
  for(const id of ['minecraft','valheim'])await fs.mkdir(path.join(root,id));
  await manager.registerGame('minecraft',path.join(root,'minecraft'));
  await manager.registerGame('valheim',path.join(root,'valheim'));
  const cases=[{game:{id:'minecraft',name:'Minecraft'},source:'modrinth',id:'sodium',file:'compatible',options:{version:'1.21.1',loader:'fabric'}},{game:{id:'valheim',name:'Valheim'},source:'thunderstore',id:'denikson/BepInExPack_Valheim',options:{}}];
  for(const item of cases){
    await test(`download, install and remove a mod from ${item.source}`, async () => {
      const files=await service.files(item.source,item.id,item.game,item.options);
      const result=await service.download(item.source,item.id,item.file||files[0].id,item.game,item.options);
      assert.ok(result.data.length);const plan=await manager.prepare(item.game.id,result.filename,result.data,result.metadata);
      await manager.install(plan.id);assert.ok((await manager.verify()).results.every(r=>r.status==='ok'));
      await manager.uninstall(plan.id);assert.equal(manager.state.installed.length,0);
      console.log(`PASS: ${item.source}, no API key, ${result.data.length} downloaded bytes, ${plan.fileCount} installed files, verified and removed in an isolated test directory.`);
    });
  }
}finally{await manager?.close();await fs.rm(root,{recursive:true,force:true});}
