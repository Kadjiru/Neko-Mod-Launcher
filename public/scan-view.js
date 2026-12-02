const views=new WeakMap();
export function updateScanView(root,status,{h,icon}){
  if(!root)return;
  if(!status||status.status==='idle'){if(root.firstChild)root.replaceChildren();views.delete(root);return;}
  let view=views.get(root);
  if(!view||!root.firstChild){
    root.innerHTML=`<div class="scan-panel"><div class="scan-title">${icon('search')}<strong data-scan-label></strong><button class="button small" data-action="cancel-scan">Остановить</button></div><p data-scan-count></p><small data-scan-current></small><p data-scan-message hidden></p><div class="scan-found" tabindex="0" aria-label="Найденные игры"></div></div>`;
    view={scanId:status.startedAt,rows:new Map(),list:root.querySelector('.scan-found')};views.set(root,view);
  }
  if(view.scanId!==status.startedAt){view.list.replaceChildren();view.list.scrollTop=0;view.rows.clear();view.scanId=status.startedAt;}
  const active=['running','saving'].includes(status.status);
  root.querySelector('[data-scan-label]').textContent=active?'Ищем игры на дисках…':status.status==='cancelled'?'Сканирование остановлено':status.status==='error'?'Не удалось завершить сканирование':'Сканирование завершено';
  root.querySelector('[data-action="cancel-scan"]').hidden=!active;
  root.querySelector('[data-scan-count]').textContent=`Папок проверено: ${status.visited||0} · игр найдено: ${status.found?.length||0}`;
  root.querySelector('[data-scan-current]').textContent=status.current||'\u00a0';
  const message=root.querySelector('[data-scan-message]');message.textContent=status.message||(status.truncated?'Достигнут лимит обхода. Найденные игры сохранены; можно повторить поиск на выбранном диске.':'');message.hidden=!message.textContent;
  // Never replace the existing scroll container when status or results change.
  for(const game of status.found||[]){
    const key=game.root.toLowerCase();let row=view.rows.get(key);const signature=JSON.stringify([game.name,game.root,game.store]);
    if(!row){row=root.ownerDocument.createElement('div');row.className='scan-result';view.rows.set(key,row);view.list.append(row);}
    if(row.dataset.signature!==signature){row.innerHTML=`<div><strong>${h(game.name)}</strong><small>${h(game.store||'Диск')} · ${h(game.root)}</small></div><button class="button small" data-found-root="${h(game.root)}">Подключить</button>`;row.dataset.signature=signature;}
  }
}
