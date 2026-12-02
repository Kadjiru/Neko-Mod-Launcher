import test from 'node:test';
import assert from 'node:assert/strict';
import { updateScanView } from '../public/scan-view.js';
import { createEnhancements } from '../public/enhancements.js';
let parseHTML;
try{({parseHTML}=await import('linkedom'));}catch(error){if(process.env.CI)throw error;}
const h=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const icon=()=>'',found=Array.from({length:80},(_,i)=>({name:'Game '+i,root:'D:/Fixture/Game-'+i,store:'Fixture'}));

test('scan updates retain the scroll container, row identities and scroll offset',t=>{
  if(!parseHTML){t.skip('Install test-only linkedom to exercise DOM regression checks.');return;}
  const {document}=parseHTML('<html><body><div id="scan"></div></body></html>'),root=document.querySelector('#scan');
  const scan={status:'running',startedAt:'one',found,visited:10};
  updateScanView(root,scan,{h,icon});
  const list=root.querySelector('.scan-found'),row=list.firstChild,button=row.querySelector('button');list.scrollTop=600;
  for(let i=0;i<25;i++)updateScanView(root,{...scan,visited:i+11,status:i===24?'completed':'running'},{h,icon});
  assert.equal(root.querySelector('.scan-found'),list);assert.equal(list.scrollTop,600);assert.equal(list.firstChild,row);assert.equal(row.querySelector('button'),button);
  updateScanView(root,{...scan,status:'completed',found:[...found,{name:'Last Game',root:'D:/Fixture/Last'}]},{h,icon});
  assert.equal(list.children.length,81);assert.equal(list.scrollTop,600);
  updateScanView(root,{...scan,startedAt:'two',found:[]},{h,icon});assert.equal(list.children.length,0);assert.equal(list.scrollTop,0);
});

test('polling scan completion and update notices does not rebuild the games page',async t=>{
  if(!parseHTML){t.skip('Install test-only linkedom to exercise DOM regression checks.');return;}
  const {document,window}=parseHTML('<html><body><aside class="sidebar"><nav><button data-view="favorites"></button></nav></aside><header class="topbar"></header><main id="main"></main></body></html>');
  const oldDocument=globalThis.document,oldWindow=globalThis.window;globalThis.document=document;globalThis.window=window;
  const games=[{id:'fixture',name:'Fixture',genre:'Test',theme:'neon'}],state={view:'games',selected:'fixture',catalog:{games,sources:[],adapters:{},state:{games:[],preferences:{}}}};
  let scan={status:'running',startedAt:'one',found,visited:100,games},update={status:'current'};
  const ctx={state,h,icon,bytes:String,renderGameCard:g=>'<button>'+h(g.name)+'</button>',api:async route=>route==='downloads'?[]:route==='update'?update:scan,toast:()=>{},modal:()=>{},closeModal:()=>{},reviewPlan:()=>{},render:()=>{},search:()=>{},currentMods:()=>[],persistPreferences:()=>{}};
  const ui=createEnhancements(ctx);
  try{
    ui.render();await ui.poll();
    const list=document.querySelector('.scan-found'),input=document.querySelector('#library-search');list.scrollTop=450;input.value='typing';
    for(let i=0;i<5;i++){scan={...scan,status:'completed',visited:101+i};update={status:'available',update:{version:'0.3.0'}};await ui.poll();}
    assert.equal(document.querySelector('.scan-found'),list);assert.equal(list.scrollTop,450);
    assert.equal(document.querySelector('#library-search'),input);assert.equal(input.value,'typing');
    assert.ok(document.querySelector('#update-notice'));
    state.view='sources';ui.render();
    assert.equal(document.querySelectorAll('[data-use-provider]').length,5);
    assert.equal(document.querySelectorAll('input[type="password"]').length,0);
    assert.equal(document.querySelectorAll('a[href^="http"]').length,0);
  }finally{window.dispatchEvent(new window.Event('beforeunload'));globalThis.document=oldDocument;globalThis.window=oldWindow;}
});
