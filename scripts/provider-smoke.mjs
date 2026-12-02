import { ProviderService } from '../src/providers.mjs';
const service=new ProviderService({get:async()=>''});
const probes=[['modrinth',{id:'minecraft',name:'Minecraft'}],['thunderstore',{id:'valheim',name:'Valheim',community:'valheim'}],['github',{id:'stardewvalley',name:'Stardew Valley'}],['gamebanana',{id:'sonicfrontiers',name:'Sonic Frontiers'}],['spacedock',{id:'kerbalspaceprogram',name:'Kerbal Space Program'}],['nexus',{id:'skyrimspecialedition',name:'Skyrim Special Edition',nexus:'skyrimspecialedition'}]];
for(const [source,game] of probes){const result=await service.search(game,{source});const status=result.statuses[0];console.log(JSON.stringify({source,status:status?.status||'no-game-match',results:result.mods.length,message:status?.message}));}
