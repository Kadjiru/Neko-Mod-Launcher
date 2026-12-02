import path from 'node:path';
import { createHash } from 'node:crypto';
import { requestJson,requestBytes } from './network.mjs';
import { makeBundle } from './core/bundle.mjs';
import { readZip } from './core/archive.mjs';
import { safeRelative,NekoError } from './core/files.mjs';
import { DIRECT_SOURCES } from '../public/direct-sources.js';
const MR='https://api.modrinth.com/v2',TS='https://thunderstore.io',GH='https://api.github.com',GB='https://gamebanana.com/apiv11',SD='https://spacedock.info';
export const liveProviders=['modrinth','thunderstore','nexus','github','gamebanana','spacedock','curseforge','modio'];
const enc=encodeURIComponent;
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const numeric=s=>{if(!/^\d{1,16}$/.test(String(s)))throw new NekoError('Некорректный ID мода.');return String(s);};
const slug=s=>{if(!/^[a-zA-Z0-9_-]{1,120}$/.test(String(s)))throw new NekoError('Некорректный ID проекта.');return String(s);};
const repository=s=>{if(!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(s)||s.split('/').some(p=>p==='.'||p==='..'))throw new NekoError('Некорректный репозиторий.');return s;};
const card=(source,id,title,description,extra={})=>({source,id:String(id),title:String(title||id),description:String(description||'').replace(/<[^>]+>/g,'').slice(0,1500),canInstall:true,categories:[],...extra});
export class ProviderService {
  constructor(vault){this.vault=vault;}
  async key(source,required=false){const value=await this.vault.get(source);if(required&&!value)throw new NekoError(`Для ${source} нужен API-ключ в разделе «Источники».`,'KEY_REQUIRED');return value;}
  async githubHeaders(){const key=await this.key('github');return key?{Authorization:`Bearer ${key}`}:{ };}
  async community(game){
    if(game.community)return game.community;
    const data=await requestJson(`${TS}/api/experimental/community/`,{hosts:['thunderstore.io'],cacheMs:3600000});
    return (data.results||data).find(x=>norm(x.name)===norm(game.name)||norm(x.identifier)===norm(game.name))?.identifier;
  }
  async gamebananaGame(game){
    if(game.gamebanana)return game.gamebanana;
    const params=new URLSearchParams({_nPerpage:'50','_aFilters[Generic_Name]':`contains,${game.name}`});
    const data=await requestJson(`${GB}/Game/Index?${params}`,{hosts:['gamebanana.com'],cacheMs:3600000});
    const found=(data._aRecords||[]).find(x=>norm(x._sName)===norm(game.name));return found?._idRow;
  }
  async curseGame(game,key){
    if(game.id==='minecraft')return 432;
    const data=await requestJson('https://api.curseforge.com/v1/games?pageSize=50',{hosts:['api.curseforge.com'],headers:{'x-api-key':key},cacheMs:3600000});
    return data.data?.find(g=>norm(g.name)===norm(game.name))?.id;
  }
  async modioGame(game,key){
    const params=new URLSearchParams({api_key:key,name:game.name,_limit:'20'});
    const data=await requestJson(`https://api.mod.io/v1/games?${params}`,{hosts:['api.mod.io'],cacheMs:3600000});return data.data?.find(g=>norm(g.name)===norm(game.name))?.id;
  }
  async spacedockGame(game){
    const games=await requestJson(`${SD}/api/games`,{hosts:['spacedock.info'],cacheMs:3600000});
    return games.find(g=>norm(g.name)===norm(game.name))?.id;
  }
  async search(game,{query='',source='all',version='',loader='',offset=0,sort='downloads'}={}){
    query=String(query).slice(0,180);offset=Math.max(0,Math.min(10000,Number(offset)||0));
    const wanted=source==='all'?DIRECT_SOURCES:[source];const statuses=[],mods=[];
    await Promise.all(wanted.map(async id=>{
      try{const result=await this.searchOne(id,game,{query,version,loader,offset,sort});if(result){mods.push(...result.mods.map(m=>({...m,gameId:game.id})));statuses.push({source:id,status:'ok',total:result.total??result.mods.length,more:!!result.more});}}
      catch(e){statuses.push({source:id,status:e.code==='KEY_REQUIRED'?'key-required':'error',message:e instanceof NekoError?e.message:`${id}: соединение не установлено.`,total:0});}
    }));
    return {mods,statuses,total:statuses.reduce((n,s)=>n+(s.total||0),0),live:true,more:statuses.some(s=>s.more)};
  }
  async searchOne(source,game,p){
    const {query,version,loader,offset,sort}=p,page=Math.floor(offset/24)+1;
    if(source==='modrinth'){
      if(game.id!=='minecraft')return null;
      const facets=[['project_type:mod']];if(version)facets.push([`versions:${version}`]);if(loader)facets.push([`categories:${loader}`]);
      const params=new URLSearchParams({query,facets:JSON.stringify(facets),index:['downloads','relevance','updated','newest'].includes(sort)?sort:'downloads',limit:'24',offset:String(offset)});
      const data=await requestJson(`${MR}/search?${params}`,{hosts:['api.modrinth.com']});
      return {total:data.total_hits,more:offset+24<data.total_hits,mods:data.hits.map(m=>card(source,m.project_id,m.title,m.description,{author:m.author,downloads:m.downloads,icon:m.icon_url,categories:m.display_categories||m.categories,url:`https://modrinth.com/mod/${m.project_id}`}))};
    }
    if(source==='thunderstore'){
      const community=await this.community(game);if(!community)return null;
      const params=new URLSearchParams({q:query,page:String(page),ordering:sort==='updated'?'last-updated':'most-downloaded'});
      const data=await requestJson(`${TS}/api/cyberstorm/listing/${slug(community)}/?${params}`,{hosts:['thunderstore.io']});
      return {total:data.count,more:!!data.next,mods:(data.results||[]).map(m=>card(source,`${m.namespace}/${m.name}`,m.name.replaceAll('_',' '),m.description,{author:m.namespace,downloads:m.download_count,icon:m.icon_url,categories:m.categories?.map(c=>c.name||c.slug),url:`${TS}/c/${community}/p/${m.namespace}/${m.name}/`,community}))};
    }
    if(source==='github'){
      const params=new URLSearchParams({q:`${game.name} ${query} mod in:name,description archived:false`,per_page:'24',page:String(page),sort:'stars',order:'desc'});
      const data=await requestJson(`${GH}/search/repositories?${params}`,{hosts:['api.github.com'],headers:await this.githubHeaders()});
      return {total:data.total_count,more:offset+24<data.total_count,mods:(data.items||[]).map(m=>card(source,m.full_name,m.name,m.description,{author:m.owner?.login,icon:m.owner?.avatar_url,url:m.html_url,categories:['Совместимость указана автором']}))};
    }
    if(source==='gamebanana'){
      const gameId=await this.gamebananaGame(game);if(!gameId)return null;
      const params=new URLSearchParams({_nPerpage:'24',_nPage:String(page),'_aFilters[Generic_Game]':String(gameId),...(query?{'_aFilters[Generic_Name]':`contains,${query}`}:{})});
      const data=await requestJson(`${GB}/Mod/Index?${params}`,{hosts:['gamebanana.com']});
      return {total:data._aMetadata?._nRecordCount,more:!data._aMetadata?._bIsComplete,mods:(data._aRecords||[]).filter(m=>!m._bIsObsolete&&m._aGame?._idRow===gameId).map(m=>{const image=m._aPreviewMedia?._aImages?.[0];return card(source,m._idRow,m._sName,m._aRootCategory?._sName,{author:m._aSubmitter?._sName,icon:image?`${image._sBaseUrl}/${image._sFile220||image._sFile}`:m._aGame?._sIconUrl,url:m._sProfileUrl,categories:[m._aRootCategory?._sName].filter(Boolean)});})};
    }
    if(source==='spacedock'){
      const gameId=await this.spacedockGame(game);if(!gameId)return null;
      const url=query?`${SD}/api/search/mod?${new URLSearchParams({query,page:String(page)})}`:`${SD}/api/browse?${new URLSearchParams({game_id:String(gameId),page:String(page),count:'24',orderby:'updated',order:'desc'})}`;
      const data=await requestJson(url,{hosts:['spacedock.info']});const list=Array.isArray(data)?data:data.result||[];
      return {total:data.total??list.length,more:data.pages?page<data.pages:list.length>=24,mods:list.filter(m=>String(m.game_id)===String(gameId)).map(m=>card(source,m.id,m.name,m.short_description,{author:m.author,downloads:m.downloads,icon:m.background?.startsWith('/')?SD+m.background:m.background,url:`${SD}/mod/${m.id}`}))};
    }
    if(source==='nexus'){
      const filter={...(game.nexus?{gameDomainName:[{op:'EQUALS',value:game.nexus}]}:{gameName:[{op:'EQUALS',value:game.name}]}),...(query?{nameStemmed:[{op:'WILDCARD',value:`*${query}*`}]}:{})};
      const data=await requestJson('https://api.nexusmods.com/v2/graphql',{hosts:['api.nexusmods.com'],body:{query:'query($filter:ModsFilter,$offset:Int){mods(filter:$filter,offset:$offset,count:24){totalCount nodes{modId name summary author downloads thumbnailUrl game{domainName}}}}',variables:{filter,offset}}});
      if(data.errors)throw new NekoError('Nexus изменил или ограничил API поиска. Повтори позже.','SOURCE');
      return {total:data.data.mods.totalCount,more:offset+24<data.data.mods.totalCount,mods:data.data.mods.nodes.map(m=>card(source,`${m.game.domainName}/${m.modId}`,m.name,m.summary,{author:m.author,downloads:m.downloads,icon:m.thumbnailUrl,url:`https://www.nexusmods.com/${m.game.domainName}/mods/${m.modId}`}))};
    }
    if(source==='curseforge'){
      const key=await this.key(source,true),gameId=await this.curseGame(game,key);if(!gameId)return null;
      const params=new URLSearchParams({gameId:String(gameId),searchFilter:query,pageSize:'24',index:String(offset),sortField:'2',sortOrder:'desc',...(version&&game.id==='minecraft'?{gameVersion:version}:{})});
      const data=await requestJson(`https://api.curseforge.com/v1/mods/search?${params}`,{hosts:['api.curseforge.com'],headers:{'x-api-key':key}});
      return {total:data.pagination?.totalCount,more:offset+24<(data.pagination?.totalCount||0),mods:(data.data||[]).map(m=>card(source,m.id,m.name,m.summary,{author:m.authors?.map(a=>a.name).join(', '),downloads:m.downloadCount,icon:m.logo?.thumbnailUrl,url:m.links?.websiteUrl}))};
    }
    if(source==='modio'){
      const key=await this.key(source,true),gameId=await this.modioGame(game,key);if(!gameId)return null;
      const params=new URLSearchParams({api_key:key,_q:query,_limit:'24',_offset:String(offset),_sort:'-downloads'});
      const data=await requestJson(`https://api.mod.io/v1/games/${gameId}/mods?${params}`,{hosts:['api.mod.io']});
      return {total:data.result_total,more:offset+24<data.result_total,mods:(data.data||[]).map(m=>card(source,`${gameId}/${m.id}`,m.name,m.summary,{author:m.submitted_by?.username,downloads:m.stats?.downloads_total,icon:m.logo?.thumb_320x180,url:m.profile_url}))};
    }
    throw new NekoError('Этот источник ещё не имеет встроенного API-коннектора.','UNSUPPORTED');
  }
  async files(source,id,game,options={}){
    if(source==='modrinth'){slug(id);return [{id:'compatible',name:'Совместимый стабильный выпуск и обязательные зависимости',size:0}];}
    if(source==='thunderstore'){
      const [owner,name]=repository(id).split('/');
      const data=await requestJson(`${TS}/api/experimental/package/${owner}/${name}/`,{hosts:['thunderstore.io']});
      const versions=data.versions||[data.latest].filter(Boolean);return versions.slice(0,20).map(v=>({id:v.version_number,name:`${name} ${v.version_number}.zip`,size:v.file_size||0,version:v.version_number}));
    }
    if(source==='github'){
      const data=await requestJson(`${GH}/repos/${repository(id)}/releases?per_page=10`,{hosts:['api.github.com'],headers:await this.githubHeaders()});
      return data.filter(r=>!r.draft&&!r.prerelease).flatMap(r=>r.assets.filter(a=>/\.(zip|jar|pak|archive|tmod|package|ts4script|dll|7z|rar)$/i.test(a.name)).map(a=>({id:String(a.id),name:a.name,size:a.size,version:r.tag_name,digest:a.digest}))).slice(0,40);
    }
    if(source==='gamebanana'){
      const data=await requestJson(`${GB}/Mod/${numeric(id)}?_csvProperties=_aFiles`,{hosts:['gamebanana.com']});
      return (data._aFiles||[]).filter(f=>!f._bIsArchived).map(f=>({id:String(f._idRow),name:f._sFile,size:f._nFilesize||0}));
    }
    if(source==='spacedock'){
      const data=await requestJson(`${SD}/api/mod/${numeric(id)}`,{hosts:['spacedock.info']});return (data.versions||[]).slice(0,20).map(v=>({id:String(v.id),name:`${data.name}-${v.friendly_version}.zip`,version:v.friendly_version,gameVersion:v.game_version}));
    }
    if(source==='nexus'){
      const [domain,modId]=id.split('/');slug(domain);numeric(modId);const key=await this.key(source,true);
      const data=await requestJson(`https://api.nexusmods.com/v1/games/${domain}/mods/${modId}/files.json`,{hosts:['api.nexusmods.com'],headers:{apikey:key}});
      return (data.files||[]).filter(f=>![6,7].includes(f.category_id)).map(f=>({id:String(f.file_id),name:f.file_name,size:f.size_in_bytes||f.size*1024,version:f.version}));
    }
    if(source==='curseforge'){
      const key=await this.key(source,true),params=new URLSearchParams({pageSize:'30',...(options.version&&game.id==='minecraft'?{gameVersion:options.version}:{})});
      const data=await requestJson(`https://api.curseforge.com/v1/mods/${numeric(id)}/files?${params}`,{hosts:['api.curseforge.com'],headers:{'x-api-key':key}});return (data.data||[]).filter(f=>f.isAvailable).map(f=>({id:String(f.id),name:f.fileName,size:f.fileLength,version:f.displayName}));
    }
    if(source==='modio'){
      const [gameId,modId]=id.split('/');numeric(gameId);numeric(modId);const key=await this.key(source,true);
      const data=await requestJson(`https://api.mod.io/v1/games/${gameId}/mods/${modId}/files?${new URLSearchParams({api_key:key,_limit:'20'})}`,{hosts:['api.mod.io']});return (data.data||[]).map(f=>({id:String(f.id),name:f.filename,size:f.filesize,version:f.version}));
    }
    throw new NekoError('Источник не поддерживает прямую загрузку.');
  }
  async download(source,id,fileId,game,options={},transfer={}){
    const title=String(options.title||id).slice(0,150);
    if(source==='modrinth')return this.modrinthBundle(id,options.version,options.loader,transfer);
    if(source==='thunderstore')return this.thunderstoreBundle(id,String(fileId),game,transfer);
    const available=await this.files(source,id,game,options),selected=available.find(f=>f.id===String(fileId));
    if(!selected)throw new NekoError('Файл больше не доступен в выбранном выпуске.');
    let url,hosts,headers={},expected;
    if(source==='github'){
      const data=await requestJson(`${GH}/repos/${repository(id)}/releases?per_page=10`,{hosts:['api.github.com'],headers:await this.githubHeaders()});
      const asset=data.flatMap(r=>r.assets).find(a=>String(a.id)===String(fileId));url=asset.browser_download_url;hosts=['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'];if(asset.digest?.startsWith('sha256:'))expected={algorithm:'sha256',value:asset.digest.slice(7)};
    }else if(source==='gamebanana'){
      const data=await requestJson(`${GB}/Mod/${numeric(id)}?_csvProperties=_aFiles`,{hosts:['gamebanana.com']});const file=data._aFiles.find(f=>String(f._idRow)===String(fileId));url=file._sDownloadUrl;hosts=['gamebanana.com','files.gamebanana.com','*.gamebanana.com'];if(file._sMd5Checksum)expected={algorithm:'md5',value:file._sMd5Checksum};
    }else if(source==='spacedock'){
      const data=await requestJson(`${SD}/api/mod/${numeric(id)}`,{hosts:['spacedock.info']});const file=data.versions.find(f=>String(f.id)===String(fileId));url=new URL(file.download_path,SD).href;hosts=['spacedock.info','*.spacedock.info'];
    }else if(source==='nexus'){
      const [domain,modId]=id.split('/'),key=await this.key(source,true);
      const data=await requestJson(`https://api.nexusmods.com/v1/games/${slug(domain)}/mods/${numeric(modId)}/files/${numeric(fileId)}/download_link.json`,{hosts:['api.nexusmods.com'],headers:{apikey:key}});
      if(!data[0]?.URI)throw new NekoError('Аккаунт Nexus не разрешил прямую загрузку этого файла. Нужны соответствующие права источника.','AUTH');url=data[0].URI;hosts=['*.nexusmods.com','*.nexus-cdn.com'];
    }else if(source==='curseforge'){
      const key=await this.key(source,true),fileData=await requestJson(`https://api.curseforge.com/v1/mods/${numeric(id)}/files/${numeric(fileId)}`,{hosts:['api.curseforge.com'],headers:{'x-api-key':key}}),file=fileData.data;
      if(file.dependencies?.some(d=>d.relationType===3))throw new NekoError('У файла CurseForge есть обязательные зависимости. Сначала установи их внутри приложения; автоматическое согласование этого формата пока недоступно.','DEPENDENCIES');
      url=file.downloadUrl;if(!url)throw new NekoError('Автор не разрешил прямую загрузку через сторонние приложения.','AUTH');hosts=['edge.forgecdn.net','mediafilez.forgecdn.net'];const hash=file.hashes?.find(h=>h.algo===1);if(hash)expected={algorithm:'sha1',value:hash.value};
    }else if(source==='modio'){
      const [gameId,modId]=id.split('/'),key=await this.key(source,true),file=await requestJson(`https://api.mod.io/v1/games/${numeric(gameId)}/mods/${numeric(modId)}/files/${numeric(fileId)}?${new URLSearchParams({api_key:key})}`,{hosts:['api.mod.io']});url=file.download?.binary_url;hosts=['*.modcdn.io','modcdn.io','api.mod.io'];if(file.filehash?.md5)expected={algorithm:'md5',value:file.filehash.md5};
    }
    if(!url)throw new NekoError('Источник не предоставил прямой адрес файла.');
    const data=await requestBytes(url,{hosts,headers,...transfer});if(expected&&createHash(expected.algorithm).update(data).digest('hex')!==expected.value.toLowerCase())throw new NekoError('Хэш загруженного мода не совпадает с источником.');
    return {filename:safeRelative(path.basename(selected.name)),data,metadata:{name:title,source,version:selected.version||''},hashVerified:!!expected};
  }
  async modrinthBundle(projectId,version,loader,transfer={}){
    slug(projectId);if(!/^[a-z0-9.-]{1,40}$/i.test(version||'')||!['fabric','forge','neoforge','quilt'].includes(loader))throw new NekoError('Укажи точную версию Minecraft и загрузчик.');
    const visiting=new Set(),resolved=new Map(),files=[];
    const resolve=async(project,pinned)=>{
      const identity=project||`version:${pinned}`;if(visiting.has(identity))throw new NekoError('В зависимостях найден цикл.','DEPENDENCIES');if(resolved.size>=80)throw new NekoError('Слишком много зависимостей.','DEPENDENCIES');
      visiting.add(identity);let item;
      if(pinned)item=await requestJson(`${MR}/version/${slug(pinned)}`,{hosts:['api.modrinth.com']});
      else {const q=new URLSearchParams({game_versions:JSON.stringify([version]),loaders:JSON.stringify([loader])});item=(await requestJson(`${MR}/project/${slug(project)}/version?${q}`,{hosts:['api.modrinth.com']})).find(v=>v.version_type==='release');}
      if(!item?.id||!item.files?.length||!item.game_versions?.includes(version)||!item.loaders?.includes(loader))throw new NekoError('Не удалось подобрать совместимую версию обязательной зависимости.','DEPENDENCIES');
      const key=item.project_id||project;if(resolved.has(key)){if(resolved.get(key)!==item.id)throw new NekoError('Зависимости требуют разные версии одного проекта.','DEPENDENCIES');visiting.delete(identity);return;}
      for(const dep of item.dependencies||[])if(dep.dependency_type==='required'){if(!dep.project_id&&!dep.version_id)throw new NekoError('Зависимость не имеет идентификатора проекта.','DEPENDENCIES');await resolve(dep.project_id,dep.version_id);}
      const file=item.files.find(f=>f.primary)||item.files[0];if(!file.filename.endsWith('.jar')||!/^[a-f0-9]{128}$/i.test(file.hashes?.sha512||''))throw new NekoError('Modrinth не предоставил проверяемый JAR.');
      const bytes=await requestBytes(file.url,{hosts:['cdn.modrinth.com'],...transfer});if(createHash('sha512').update(bytes).digest('hex')!==file.hashes.sha512.toLowerCase())throw new NekoError('SHA-512 мода не совпадает с Modrinth.');
      files.push({path:safeRelative(file.filename),data:bytes});resolved.set(key,item.id);visiting.delete(identity);
    };
    await resolve(projectId);const project=await requestJson(`${MR}/project/${projectId}`,{hosts:['api.modrinth.com']});
    return {filename:`modrinth-${projectId}.zip`,data:makeBundle(files),metadata:{name:`${project.title}${resolved.size>1?` + зависимости (${resolved.size-1})`:''}`,source:'Modrinth',version,reuseDependencies:true},hashVerified:true,dependencies:resolved.size-1};
  }
  async thunderstoreBundle(projectId,version,game,transfer={}){
    const files=[],visiting=new Set(),resolved=new Map();
    const resolve=async(id,pinned)=>{
      repository(id);if(visiting.has(id))throw new NekoError('Цикл зависимостей Thunderstore.','DEPENDENCIES');if(resolved.size>=80)throw new NekoError('Слишком много зависимостей.');if(resolved.has(id)){if(pinned&&resolved.get(id)!==pinned)throw new NekoError('Конфликт версий Thunderstore.','DEPENDENCIES');return;}
      visiting.add(id);const [owner,name]=id.split('/');
      if(pinned&&!/^\d+\.\d+\.\d+$/.test(pinned))throw new NekoError('Некорректная версия Thunderstore.');
      const project=await requestJson(`${TS}/api/experimental/package/${owner}/${name}/${pinned?pinned+'/':''}`,{hosts:['thunderstore.io']});
      const item=pinned?project:project.latest||(project.versions||[])[0];if(!item)throw new NekoError('Не найдена версия пакета Thunderstore.');
      for(const dep of item.dependencies||[]){const match=dep.match(/^([^-]+)-(.+)-(\d+\.\d+\.\d+)$/);if(!match)throw new NekoError('Непонятная запись зависимости Thunderstore.');await resolve(`${match[1]}/${match[2]}`,match[3]);}
      const data=await requestBytes(item.download_url,{hosts:['thunderstore.io','gcdn.thunderstore.io','*.thunderstore.io'],...transfer});
      for(const file of readZip(data))if(!/(^|\/)(manifest\.json|readme[^/]*|license[^/]*|icon\.png)$/i.test(file.path))files.push(file);
      visiting.delete(id);resolved.set(id,item.version_number);
    };
    await resolve(projectId,version);return {filename:'thunderstore-bundle.zip',data:makeBundle(files),metadata:{name:`${projectId.split('/')[1]}${resolved.size>1?` + зависимости (${resolved.size-1})`:''}`,source:'Thunderstore',version,reuseDependencies:true},dependencies:resolved.size-1,hashVerified:false};
  }
}
