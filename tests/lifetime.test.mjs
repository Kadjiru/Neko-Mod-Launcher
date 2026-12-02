import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { WindowLifetime } from '../src/window-lifetime.mjs';
import { bindWindowLifetime } from '../public/window-lifetime.js';
import { DownloadLibrary } from '../src/downloads.mjs';
import { fixture } from './helpers.mjs';
const first='first-window-0123456789',second='second-window-0123456789';

test('closing the last window exits once; late heartbeats cannot resurrect it',()=>{
  let now=0,closed=0;const life=new WindowLifetime(()=>closed++,{now:()=>now,graceMs:100});
  life.ping(first);life.ping(second);life.detach(first);now=101;life.tick();assert.equal(closed,0);
  life.detach(second);assert.equal(life.ping(second),false);now=202;life.tick();life.tick();assert.equal(closed,1);
});
test('reload reconnects and minimized windows stay alive; a lost visible window expires',()=>{
  let now=0,closed=0;const life=new WindowLifetime(()=>closed++,{now:()=>now,graceMs:100,leaseMs:1000});
  life.ping(first);life.detach(first);now=50;life.ping(second,true);now=999999;life.tick();assert.equal(closed,0);
  life.ping(second,false);now+=1001;life.tick();now+=101;life.tick();assert.equal(closed,1);
});
test('headless development stays alive before attachment and failed GUI startup expires',()=>{
  let now=0,closed=0;const life=new WindowLifetime(()=>closed++,{now:()=>now,startupMs:200});now=9000;life.tick();assert.equal(closed,0);
  life.expect();now+=201;life.tick();assert.equal(closed,1);
});
test('existing-window heartbeats do not cancel the reservation for a new window',()=>{
  let now=0,closed=0;const life=new WindowLifetime(()=>closed++,{now:()=>now,graceMs:100,startupMs:1000});
  life.ping(first);life.expect();now=100;life.ping(first);life.detach(first);now=300;life.tick();assert.equal(closed,0);
  life.ping(second);life.detach(second);now=401;life.tick();assert.equal(closed,1);
});
test('page close sends authenticated keepalive and reload gets a fresh identity',async()=>{
  const events=new EventTarget(),doc=new EventTarget(),requests=[],beacons=[];doc.hidden=false;
  const binding=bindWindowLifetime({token:'TOKEN',windowObject:events,documentObject:doc,fetcher:async(url,options)=>{requests.push({url,...options});},navigatorObject:{sendBeacon(url,body){beacons.push({url,body});return true;}}});
  try{
    const id=JSON.parse(requests[0].body).id;events.dispatchEvent(new Event('pagehide'));events.dispatchEvent(new Event('pagehide'));
    assert.equal(beacons.length,1);assert.deepEqual(JSON.parse(await beacons[0].body.text()),{id,token:'TOKEN'});
    const show=new Event('pageshow');Object.defineProperty(show,'persisted',{value:true});events.dispatchEvent(show);
    assert.notEqual(JSON.parse(requests.at(-1).body).id,id);
  }finally{binding.dispose();}
});
test('closing downloads waits for cancellation to persist and refuses new work',async()=>{
  const f=await fixture();try{
    let started;const entered=new Promise(r=>started=r);
    const library=await new DownloadLibrary(f.data,{download:async(_s,_id,_file,_game,_opts,{signal})=>new Promise((_resolve,reject)=>{started();signal.addEventListener('abort',()=>setTimeout(()=>reject(new Error('cancelled')),30),{once:true});})}).init();
    await library.start({source:'test',id:'demo',fileId:'1'},{id:'minecraft'});await entered;await library.close();
    const stored=JSON.parse(await fs.readFile(library.index,'utf8'));assert.equal(stored[0].status,'cancelled');assert.equal(library.tasks.size,0);
    await assert.rejects(library.start({source:'test',id:'demo',fileId:'1'},{id:'minecraft'}));
  }finally{await f.dispose();}
});
