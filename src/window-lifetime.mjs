import { NekoError } from './core/files.mjs';

export class WindowLifetime {
  constructor(onClose,{now=Date.now,graceMs=2500,leaseMs=45000,startupMs=60000}={}) {
    this.onClose=onClose;this.now=now;this.graceMs=graceMs;this.leaseMs=leaseMs;this.startupMs=startupMs;
    this.windows=new Map();this.closed=new Map();this.deadline=null;this.finished=false;this.armed=false;this.pendingUntil=0;
  }
  validate(id){if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(id))throw new NekoError('Некорректная сессия окна.');}
  expect(){this.armed=true;this.pendingUntil=this.now()+this.startupMs;this.deadline=this.pendingUntil;}
  ping(id,hidden=false){
    this.validate(id);if(this.finished||this.closed.has(id))return false;this.armed=true;
    const fresh=!this.windows.has(id);
    if(this.windows.size>=32&&fresh)throw new NekoError('Открыто слишком много окон Neko.');
    this.windows.set(id,{seen:this.now(),hidden:hidden===true});this.deadline=null;if(fresh)this.pendingUntil=0;return true;
  }
  detach(id){
    this.validate(id);this.armed=true;this.closed.set(id,this.now());this.windows.delete(id);
    if(this.closed.size>128)this.closed.delete(this.closed.keys().next().value);
    if(!this.windows.size)this.deadline=Math.max(this.now()+this.graceMs,this.pendingUntil);
  }
  tick(){
    if(this.finished||!this.armed)return;
    for(const [id,window] of this.windows)if(!window.hidden&&this.now()-window.seen>this.leaseMs)this.windows.delete(id);
    if(!this.windows.size&&this.deadline===null)this.deadline=Math.max(this.now()+this.graceMs,this.pendingUntil);
    if(!this.windows.size&&this.deadline!==null&&this.now()>=this.deadline){this.finished=true;this.onClose();}
  }
  dispose(){this.finished=true;this.windows.clear();this.closed.clear();}
}
