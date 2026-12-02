export function bindWindowLifetime({token,fetcher=fetch,navigatorObject=navigator,windowObject=window,documentObject=document}={}){
  let id=crypto.randomUUID(),ended=false,timer;
  const ping=()=>{if(ended)return;return fetcher('/api/window/ping',{method:'POST',headers:{'x-neko-token':token,'Content-Type':'application/json'},body:JSON.stringify({id,hidden:documentObject.hidden}),keepalive:true}).catch(()=>{});};
  const schedule=()=>{clearInterval(timer);timer=setInterval(ping,5000);};
  const leave=()=>{
    if(ended)return;ended=true;clearInterval(timer);
    const body=JSON.stringify({id,token});let sent=false;
    try{sent=navigatorObject.sendBeacon('/api/window/close',new Blob([body],{type:'application/json'}));}catch{}
    if(!sent)fetcher('/api/window/close',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
  };
  const show=event=>{if(event.persisted){id=crypto.randomUUID();ended=false;schedule();ping();}};
  windowObject.addEventListener('pagehide',leave);windowObject.addEventListener('pageshow',show);documentObject.addEventListener('visibilitychange',ping);
  schedule();ping();
  return {leave,dispose(){ended=true;clearInterval(timer);windowObject.removeEventListener('pagehide',leave);windowObject.removeEventListener('pageshow',show);documentObject.removeEventListener('visibilitychange',ping);}};
}
