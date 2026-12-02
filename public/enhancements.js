import { updateScanView } from './scan-view.js';
import { DIRECT_SOURCES } from './direct-sources.js';
export function createEnhancements(ctx){
  const {state,api,h,icon,toast,modal,closeModal,reviewPlan,renderGameCard,bytes}=ctx;
  const $=(s,root=document)=>root.querySelector(s);
  const local={downloads:[],update:null,scan:null,keys:{},gameFilter:'',pendingInstall:null,polling:false,lastReady:null};
  const providerNames={modrinth:'Modrinth',thunderstore:'Thunderstore',nexus:'Nexus Mods',github:'GitHub Releases',gamebanana:'GameBanana',spacedock:'SpaceDock',curseforge:'CurseForge',modio:'mod.io'};
  const providerCopy={modrinth:'Minecraft: стабильные версии, загрузчики и обязательные зависимости.',thunderstore:'Игровые сообщества, пакеты, выбор версии и загрузка зависимостей.',nexus:'Поиск в приложении. Для файлов нужен API-ключ и разрешённая аккаунту загрузка.',github:'Поиск проектов и скачивание готовых файлов из Releases. Совместимость проверяй по автору.',gamebanana:'Поиск по игре, версии файлов и прямая загрузка с серверов GameBanana.',spacedock:'Модификации KSP, выбор версии и загрузка из SpaceDock.',curseforge:'Поиск и файлы через API-ключ. Учитываются ограничения автора на распространение.',modio:'Поиск игр и файлов через API-ключ mod.io.'};
  const currentGame=()=>state.catalog.games.find(g=>g.id===state.selected);
  const connected=()=>state.catalog.state.games.find(g=>g.id===state.selected);
  const statusName={queued:'В очереди',downloading:'Загружается',ready:'Готов к установке',error:'Ошибка',cancelled:'Отменён'};
  function updatePanel(){
    const u=local.update||state.catalog.updater||{status:'idle'},prefs=state.catalog.state.preferences;
    const label={idle:'Ещё не проверено',checking:'Проверяем новую версию…',current:'Установлена актуальная версия',available:'Доступно обновление',downloading:'Скачиваем обновление…',ready:'Обновление готово',error:'Не удалось проверить или скачать обновление'}[u.status]||u.status;
    return `<div class="panel update-panel"><div class="update-heading">${icon('refresh')}<div><h3>Обновления приложения</h3><p>Версия ${h(state.catalog.version)} · ${h(label)}</p></div><button class="button small" data-action="check-updates">Проверить</button></div>${u.error?`<p class="update-error">${h(u.error)}</p>`:''}${u.update?`<div class="update-release"><strong>Neko ${h(u.update.version)}</strong><span>${bytes(u.update.bytes)}</span>${u.status==='available'||u.status==='error'?'<button class="button primary small" data-action="download-update">Скачать обновление</button>':''}${u.status==='ready'?`<button class="button primary small" data-action="apply-update" ${!u.managed?'disabled':''}>Перезапустить и обновить</button>`:''}</div>`:''}${u.status==='ready'&&!u.managed?'<p class="field-help">Перезапуск с установкой доступен в версии, установленной через Setup EXE.</p>':''}<div class="update-options"><label><input id="auto-update" type="checkbox" ${prefs.autoUpdate!==false?'checked':''}> Автоматически проверять и скачивать</label><label>Канал <select id="update-channel"><option value="alpha" ${prefs.updateChannel==='alpha'?'selected':''}>Альфа и стабильные</option><option value="stable" ${prefs.updateChannel==='stable'?'selected':''}>Только стабильные</option></select></label></div></div>`;
  }
  function renderSources(){
    const cards=DIRECT_SOURCES.map(id=>{
      const name=providerNames[id],source=state.catalog.sources.find(s=>s.id===id);
      return `<article class="source-card"><div class="source-card-heading"><span class="source-logo" style="--source-color:${h(source?.color||'#b69aee')}">${h(name[0])}</span><div><h3>${name}</h3><small>${h(source?.host||'')}</small></div><span class="mode-badge live">Прямая загрузка</span></div><p>${providerCopy[id]}</p><button class="button small" data-use-provider="${id}">${icon('search')} Найти моды в Neko</button></article>`;
    }).join('');
    $('#main').innerHTML=`<div class="page-title"><div><div class="eyebrow">MODS WITHOUT LEAVING NEKO</div><h1>Найти. Скачать. Установить.</h1><p>Без перехода на сайты, регистрации и обязательных ключей.</p></div></div><div class="source-game-picker"><label>Игра <select id="provider-game">${state.catalog.games.map(g=>`<option value="${g.id}" ${g.id===state.selected?'selected':''}>${h(g.name)}</option>`).join('')}</select></label><button class="button small" data-action="add-game">${icon('plus')} Добавить игру</button></div><div class="source-grid">${cards}</div><details class="source-registry"><summary>Другие площадки</summary><p>Прямое подключение этих площадок без авторизации ещё не реализовано. Neko не открывает их в браузере.</p><div class="registry-list">${state.catalog.sources.filter(s=>!DIRECT_SOURCES.includes(s.id)).map(s=>`<span>${h(s.name)}</span>`).join('')}</div></details>`;
  }
  function updateGameGrid(){
    const grid=$('#library-grid');if(!grid)return;
    const games=state.catalog.games.filter(g=>`${g.name} ${g.genre}`.toLowerCase().includes(local.gameFilter.toLowerCase()));
    const key=JSON.stringify([state.selected,local.gameFilter,state.catalog.state.games,games.map(g=>[g.id,g.name,g.adapter,g.theme,g.genre])]);
    if(local.gridElement!==grid||local.gridKey!==key){grid.innerHTML=games.map(renderGameCard).join('');local.gridElement=grid;local.gridKey=key;}
    $('#game-library-count').textContent=`${games.length} игр · ${state.catalog.state.games.length} подключено`;
  }
  function renderGames(){
    $('#main').innerHTML=`<div class="page-title"><div><div class="eyebrow">YOUR GAME LIBRARY</div><h1>Твои игры</h1><p>Steam, Epic, GOG, отдельные экземпляры и найденные на дисках игры.</p></div><div class="page-buttons"><button class="button" data-action="add-game">${icon('plus')} Добавить</button><button class="button primary" data-action="scan">${icon('search')} Сканировать диски</button></div></div><div class="library-tools"><label class="search">${icon('search')}<input id="library-search" value="${h(local.gameFilter)}" placeholder="Найти игру в библиотеке…"></label><span id="game-library-count"></span></div><div id="scan-status"></div><div id="library-grid" class="game-grid"></div><p class="field-help">Сканирование читает папки и манифесты; игровые программы не запускаются. Подключение и способ установки выбираются отдельно.</p>`;
    updateScanView($('#scan-status'),local.scan,{h,icon});updateGameGrid();
  }
  function renderUpdateNotice(){
    const status=local.update?.status;
    if(!['available','downloading','ready'].includes(status)){$('#update-notice')?.remove();return;}
    let bar=$('#update-notice');if(!bar){bar=document.createElement('button');bar.id='update-notice';bar.className='update-notice';bar.dataset.openUpdates='1';$('.topbar')?.after(bar);}
    if(bar.dataset.status!==status){bar.innerHTML=`${icon('refresh')} ${status==='ready'?'Обновление готово — открыть':status==='downloading'?'Загружаем обновление…':'Доступна новая версия Neko'}`;bar.dataset.status=status;}
  }
  function renderDownloads(){
    $('#main').innerHTML=`<div class="page-title"><div><div class="eyebrow">YOUR DOWNLOADS</div><h1>Загрузки</h1><p>Файлы остаются в Neko. Установка начинается после просмотра плана.</p></div><span class="count-pill">${local.downloads.length}</span></div>${local.downloads.length?local.downloads.map(r=>`<article class="download-row"><div class="mod-symbol purple">${icon(r.status==='ready'?'check':'download')}</div><div class="download-info"><h3>${h(r.name)}</h3><p>${h(providerNames[r.source]||r.source)} · ${h(state.catalog.games.find(g=>g.id===r.gameId)?.name||r.gameId)} · ${h(statusName[r.status]||r.status)}</p>${r.status==='downloading'?`<div class="download-progress"><i style="width:${r.total?Math.min(100,r.downloaded/r.total*100):8}%"></i></div><small>${bytes(r.downloaded||0)}${r.total?' / '+bytes(r.total):''} · текущий файл</small>`:''}${r.status==='ready'?`<small>${h(r.filename)} · ${bytes(r.bytes)}${r.dependencies?' · зависимости: '+r.dependencies:''} · ${r.hashVerified?'хэш источника проверен':'SHA-256 сохранён после загрузки'}</small>`:''}${r.error?`<p class="update-error">${h(r.error)}</p>`:''}</div>${['queued','downloading'].includes(r.status)?`<button class="button small" data-cancel-download="${r.id}">Отменить</button>`:''}${r.status==='ready'?`<div class="download-actions"><button class="button primary small" data-install-download="${r.id}">${icon('download')} Установить</button><button class="text-button" data-reveal-download="${r.id}">Показать файл</button></div>`:''}</article>`).join(''):'<div class="empty-state"><h3>Здесь появятся скачанные моды</h3><p>Выбери игру, найди мод и скачай подходящий файл.</p></div>'}`;
  }
  function decorate(){
    if(!state.catalog)return;
    local.keys={...state.catalog.credentials,...local.keys};
    const nav=$('.sidebar nav');if(nav&&!$('[data-view="downloads"]',nav)){const button=document.createElement('button');button.className=`nav-item ${state.view==='downloads'?'active':''}`;button.dataset.view='downloads';button.innerHTML=`${icon('download')}<span>Загрузки</span>`;nav.insertBefore(button,nav.querySelector('[data-view="favorites"]'));}
    if(state.view==='games')renderGames();
    if(state.view==='sources')renderSources();
    if(state.view==='downloads')renderDownloads();
    if(state.view==='settings'&&!$('#update-panel')){const panel=document.createElement('div');panel.id='update-panel';panel.innerHTML=updatePanel();$('#main').append(panel);}
    renderUpdateNotice();
    if(state.view==='discover'){$('.hero-art')?.setAttribute('aria-label','Неко в лунном саду');}
  }
  function results(){const root=$('#mod-results');if(!root||!state.results)return;const missing=state.results.statuses?.filter(s=>s.status==='key-required')||[];if(missing.length&&!$('.key-notice',root)){const el=document.createElement('div');el.className='key-notice';el.innerHTML=`${icon('info')} Для ${missing.map(s=>h(providerNames[s.source])).join(', ')} нужен API-ключ. <button class="text-button" data-view="sources">Настроить источники</button>`;root.prepend(el);}if(state.results.more&&!$('.pagination',root)){const el=document.createElement('div');el.className='pagination';el.innerHTML=`<button class="button" data-action="previous" ${state.offset===0?'disabled':''}>Назад</button><span>Страница ${state.offset/24+1}</span><button class="button" data-action="next">Далее</button>`;root.append(el);}}
  async function connect(prefill){
    const g=currentGame(),profile=['bg3','sims4','terraria','factorio'].includes(g.adapter),saved=connected();
    modal(`Подключить ${g.name}`,`<label class="field-label">Способ установки</label><select id="recipe-select" class="wide-select"><option value="">Выбери формат модов этой игры</option>${Object.entries(state.catalog.adapters).map(([id,r])=>`<option value="${id}" ${g.adapter===id?'selected':''}>${h(r.title)}</option>`).join('')}</select><p id="recipe-description" class="field-help">${h(state.catalog.adapters[g.adapter]?.requirement||'Выбери способ, указанный автором мода. Неизвестная структура не устанавливается наугад.')}</p><label class="field-label">Папка игры или её профиля модов</label><div class="path-input"><input id="game-path" value="${h(saved?.root||(!profile?(prefill||g.detectedRoot||''):''))}" placeholder="Выбрать правильную папку"><button class="button" data-action="pick-folder">${icon('folder')} Обзор</button></div><p id="recipe-root-hint" class="field-help">${h(state.catalog.adapters[g.adapter]?.rootHint||'Для части игр нужна папка профиля в Documents/LocalAppData, а не каталог Steam.')}</p><div id="unreal-folder" ${g.adapter==='unreal'?'':'hidden'}><label class="field-label">Относительная папка PAK</label><input class="wide-input" id="mod-folder" value="${h(g.modFolder||'')}" placeholder="Project/Content/Paks/~mods/"></div>`, '<button class="button" data-action="close-modal">Отмена</button><button class="button primary" data-action="save-game">Подключить</button>');
  }
  async function scan(){
    const drives=await api('drives');
    modal('Найти игры на дисках',`<p class="modal-description">Читаем манифесты Steam/Epic/GOG и ищем известные игровые файлы. Файлы игр не изменяются.</p><div class="drive-list">${drives.map(d=>`<label><input type="checkbox" class="scan-drive" value="${h(d.root)}" checked><strong>${h(d.root)}</strong><span>${h(d.label||'Локальный диск')}</span></label>`).join('')}</div><label class="checkbox-row"><input id="deep-scan" type="checkbox" checked> Обходить вложенные папки выбранных дисков</label>`, '<button class="button" data-action="close-modal">Отмена</button><button class="button primary" data-action="start-scan">Начать поиск</button>');
  }
  async function modDialog(m){
    if(!DIRECT_SOURCES.includes(m.source)){
      modal('Найти доступный файл','<p class="modal-description">У сохранённого источника нет прямой загрузки без авторизации. Можно найти публичный выпуск этого мода в Neko и проверить автора перед установкой.</p>','<button class="button" data-action="close-modal">Закрыть</button><button class="button primary" data-public-query="'+h(m.title)+'" data-game-id="'+h(m.gameId||state.selected)+'">Искать в Neko</button>');return;
    }
    if(m.source==='modrinth'&&!state.version){toast('Укажи точную версию Minecraft рядом с загрузчиком.',true);if(state.view!=='discover'){state.view='discover';ctx.render();}$('#mc-version')?.focus();return;}
    const params=new URLSearchParams({source:m.source,id:m.id,gameId:m.gameId||state.selected,version:state.version,loader:state.loader});
    toast('Получаем список файлов из источника…');const files=await api(`mod-files?${params}`);
    modal(m.title,`<p class="modal-description">${h(m.description)}</p><div class="mod-file-list">${files.length?files.map((f,i)=>`<label><input type="radio" name="mod-file" value="${h(f.id)}" ${i===0?'checked':''}><span><strong>${h(f.name)}</strong><small>${h(f.version||'')}${f.gameVersion?' · игра '+h(f.gameVersion):''}${f.size?' · '+bytes(f.size):''}</small></span></label>`).join(''):'<p>Источник не предоставил готовых файлов для прямой загрузки. Возможно, проект содержит только исходный код или доступ ограничен.</p>'}</div><p class="field-help">Скачивание сохраняет файл в Neko. Перед установкой будут проверка пакета и список изменений.</p>`, `<button class="button" data-action="close-modal">Закрыть</button>${files.length?`<button class="button primary" id="download-selected" data-source="${h(m.source)}" data-project="${h(m.id)}" data-title="${h(m.title)}" data-game-id="${h(m.gameId||state.selected)}">${icon('download')} Скачать в Neko</button>`:''}`);
  }
  async function installDownload(id){const record=local.downloads.find(r=>r.id===id);if(!record)return;state.selected=record.gameId;local.pendingInstall=id;if(!state.catalog.state.games.some(g=>g.id===record.gameId))return connect();const plan=await api('downloads/prepare',{method:'POST',json:{id,gameId:record.gameId}});local.pendingInstall=null;await reviewPlan(plan);}
  async function poll(){
    if(local.polling||!state.catalog)return;local.polling=true;
    try{
      const results=await Promise.allSettled([api('downloads'),api('update'),api('scan/status')]);
      if(results[0].status==='fulfilled'){
        const changed=JSON.stringify(local.downloads)!==JSON.stringify(results[0].value);local.downloads=results[0].value;
        if(changed&&state.view==='downloads'&&!state.modal){const y=window.scrollY;renderDownloads();window.scrollTo({top:y,behavior:'instant'});}
      }
      if(results[1].status==='fulfilled'){
        const before=local.update?.status;local.update=results[1].value;
        if(state.view==='settings'&&$('#update-panel')&&before!==local.update.status)$('#update-panel').innerHTML=updatePanel();
        if(local.update.status==='ready'&&local.lastReady!==local.update.update?.version){local.lastReady=local.update.update?.version;toast('Обновление Neko скачано. Перезапуск доступен в настройках.');}
        renderUpdateNotice();
      }
      if(results[2].status==='fulfilled'){
        const s=results[2].value,previous=local.scan?.status;local.scan=s;if(s.games)state.catalog.games=s.games;
        if(state.view==='games'){updateScanView($('#scan-status'),s,{h,icon});updateGameGrid();}
        if(['completed','cancelled'].includes(s.status)&&['running','saving'].includes(previous))toast(`Поиск завершён: найдено ${s.found.length} игр.`);
      }
    }catch{}finally{local.polling=false;}
  }
  document.addEventListener('input',event=>{if(event.target.id==='library-search'){local.gameFilter=event.target.value;updateGameGrid();}});
  document.addEventListener('change',e=>{
    if(e.target.id==='recipe-select'){const r=state.catalog.adapters[e.target.value];$('#recipe-description').textContent=r?.requirement||'Выбери формат модов.';$('#recipe-root-hint').textContent=r?.rootHint||'';$('#unreal-folder').hidden=e.target.value!=='unreal';}
    if(e.target.id==='provider-game')state.selected=e.target.value;
    if(e.target.id==='auto-update'){state.catalog.state.preferences.autoUpdate=e.target.checked;ctx.persistPreferences();}
    if(e.target.id==='update-channel'){state.catalog.state.preferences.updateChannel=e.target.value;ctx.persistPreferences();}
  });
  const captures=new Set(['scan','start-scan','cancel-scan','connect','save-game','web-search','add-game','save-custom-game','check-updates','download-update','apply-update']);
  document.addEventListener('click',event=>{
    const button=event.target.closest('button,a');if(!button)return;
    const special=button.dataset.publicQuery!==undefined||button.dataset.mod||button.dataset.openSource||button.dataset.saveKey||button.dataset.removeKey||button.dataset.useProvider||button.dataset.installDownload||button.dataset.cancelDownload||button.dataset.revealDownload||button.dataset.foundRoot!==undefined||button.dataset.openUpdates||button.id==='download-selected'||button.classList.contains('source-name')||captures.has(button.dataset.action);
    if(!special)return;event.preventDefault();event.stopImmediatePropagation();
    Promise.resolve().then(async()=>{
      if(button.dataset.publicQuery!==undefined){state.selected=button.dataset.gameId||state.selected;state.modQuery=button.dataset.publicQuery;state.source='all';state.offset=0;state.view='discover';closeModal();ctx.render();await ctx.search();return;}
      if(button.dataset.mod){const m=ctx.currentMods().find(m=>m.id===button.dataset.mod&&m.source===button.dataset.source);if(m)await modDialog(m);return;}
      if(button.classList.contains('source-name')){const m=button.closest('.mod-card')?.querySelector('[data-mod]');if(m&&DIRECT_SOURCES.includes(m.dataset.source)){state.source=m.dataset.source;await ctx.search();}return;}
      const source=button.dataset.openSource||button.dataset.useProvider;
      if(source){if(!DIRECT_SOURCES.includes(source)){toast('У этой площадки пока нет прямого коннектора.',true);return;}state.source=source;state.view='discover';ctx.render();await ctx.search();return;}
      if(button.dataset.saveKey||button.dataset.removeKey){const id=button.dataset.saveKey||button.dataset.removeKey,key=button.dataset.removeKey?'':$(`#key-${id}`).value;local.keys=await api('credentials',{method:'POST',json:{source:id,key}});state.catalog.credentials=local.keys;if(state.view==='sources')renderSources();toast(key?'Ключ сохранён в защищённом хранилище.':'Ключ удалён.');return;}
      if(button.id==='download-selected'){const selected=$('input[name="mod-file"]:checked');if(!selected)return;local.downloads=await api('downloads',{method:'POST',json:{source:button.dataset.source,id:button.dataset.project,fileId:selected.value,title:button.dataset.title,gameId:button.dataset.gameId,version:state.version,loader:state.loader}});closeModal();state.view='downloads';ctx.render();return;}
      if(button.dataset.installDownload){await installDownload(button.dataset.installDownload);return;}
      if(button.dataset.cancelDownload){local.downloads=await api('downloads/cancel',{method:'POST',json:{id:button.dataset.cancelDownload}});renderDownloads();return;}
      if(button.dataset.revealDownload){await api('downloads/reveal',{method:'POST',json:{id:button.dataset.revealDownload}});return;}
      if(button.dataset.foundRoot!==undefined){const candidate=local.scan.found.find(g=>g.root===button.dataset.foundRoot),g=state.catalog.games.find(g=>g.detectedRoot?.toLowerCase()===candidate.root.toLowerCase()||candidate.appid&&g.steam===String(candidate.appid)||g.id===candidate.id);if(!g)throw new Error('Результат сканирования ещё сохраняется. Повтори через секунду.');state.selected=g.id;await connect(candidate.root);return;}
      if(button.dataset.openUpdates){state.view='settings';ctx.render();$('#update-panel')?.scrollIntoView({behavior:'smooth'});return;}
      const action=button.dataset.action;
      if(action==='scan')return scan();
      if(action==='start-scan'){const drives=[...document.querySelectorAll('.scan-drive:checked')].map(x=>x.value);local.scan=await api('scan/start',{method:'POST',json:{drives,deep:$('#deep-scan').checked}});closeModal();state.view='games';ctx.render();return;}
      if(action==='cancel-scan'){await api('scan/cancel',{method:'POST'});return;}
      if(action==='connect')return connect();
      if(action==='save-game'){const adapter=$('#recipe-select').value;if(!adapter)throw new Error('Выбери способ установки.');state.catalog.state=await api('register',{method:'POST',json:{gameId:state.selected,root:$('#game-path').value.trim(),adapter,modFolder:adapter==='unreal'?$('#mod-folder').value.trim():undefined}});state.catalog.games=await api('catalog');closeModal();ctx.render();toast('Игра подключена.');if(local.pendingInstall)await installDownload(local.pendingInstall);return;}
      if(action==='add-game'){modal('Добавить игру',`<p class="modal-description">Можно искать моды для любого названия. Папку и формат установки подключишь отдельно.</p><label class="field-label">Название игры</label><input id="custom-game-name" class="wide-input" placeholder="Например, My Summer Car">`,'<button class="button" data-action="close-modal">Отмена</button><button class="button primary" data-action="save-custom-game">Добавить</button>');return;}
      if(action==='save-custom-game'){const result=await api('game-definition',{method:'POST',json:{name:$('#custom-game-name').value.trim()}});state.catalog.games=result.games;state.selected=result.id;closeModal();state.view='discover';ctx.render();await ctx.search();return;}
      if(action==='check-updates'){local.update=await api('update/check',{method:'POST'});$('#update-panel').innerHTML=updatePanel();return;}
      if(action==='download-update'){local.update=await api('update/download',{method:'POST'});$('#update-panel').innerHTML=updatePanel();return;}
      if(action==='apply-update'){await api('update/apply',{method:'POST'});toast('Neko перезапускается для установки обновления.');return;}
      if(action==='web-search'){state.view='discover';ctx.render();await ctx.search();}
    }).catch(e=>toast(e.message,true));
  },true);
  const timer=setInterval(poll,1500);window.addEventListener('beforeunload',()=>clearInterval(timer));
  return {render:decorate,results,connect,poll};
}
