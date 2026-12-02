// Installation paths are recipes, not a claim that every mod for a game uses
// the same layout. A package still has to pass the selected recipe's checks.
export function extendCatalog(games, sources) {
  const bindings={valheim:'bepinex',lethalcompany:'bepinex',skyrimspecialedition:'skyrim',baldursgate3:'bg3',witcher3:'witcher',sims4:'sims4',terraria:'terraria'};
  for(const g of games) {if(bindings[g.id])g.adapter=bindings[g.id];if(!g.sources.includes('gamebanana'))g.sources.push('gamebanana');if(!g.sources.includes('github'))g.sources.push('github');}
  const additions=[
    ['riskofrain2','Risk of Rain 2','632360','riskofrain2','bepinex'],['palworld','Palworld','1623730','palworld','unreal','Pal/Content/Paks/~mods/'],['hogwartslegacy','Hogwarts Legacy','990080',null,'unreal','Phoenix/Content/Paks/~mods/'],['subnautica','Subnautica','264710','subnautica','bepinex'],['sonsoftheforest','Sons of the Forest','1326470','sons-of-the-forest','bepinex'],['7daystodie','7 Days to Die','251570',null,'generic'],['ksp','Kerbal Space Program','220200',null,'ksp'],['factorio','Factorio','427520',null,'factorio'],['satisfactory','Satisfactory','526870','satisfactory',null],['rimworld','RimWorld','294100',null,'generic'],['fallout4','Fallout 4','377160',null,'skyrim'],['falloutnewvegas','Fallout: New Vegas','22380',null,'skyrim'],['skyrim','The Elder Scrolls V: Skyrim','72850',null,'skyrim'],['stellaris','Stellaris','281990',null,null],['citiesskylines','Cities: Skylines','255710',null,null],['bopl-battle','Bopl Battle','1686940','bopl-battle','bepinex'],['content-warning','Content Warning','2881650','content-warning','bepinex'],['repo','R.E.P.O.','3241660','repo','bepinex'],['rounds','ROUNDS','1557740','rounds','bepinex'],['bonelab','BONELAB','1592190','bonelab','melonloader']
  ];
  for(const [id,name,steam,community,adapter,modFolder] of additions) if(!games.some(g=>g.id===id)) games.push({id,name,steam,...(community?{community}:{}),...(adapter?{adapter}:{}),...(modFolder?{modFolder}:{}),initials:name.replace(/[^a-zA-Z0-9]/g,'').slice(0,2).toUpperCase(),subtitle:'YOUR NEXT ADVENTURE',genre:'Игра',theme:adapter==='unreal'?'ember':'forest',art:'moon',sources:[...(community?['thunderstore']:[]),...(id==='ksp'?['spacedock']:[]),'github','gamebanana','nexus','curseforge','modio']});
  const extra=[['spacedock','SpaceDock','spacedock.info','#9aaee8'],['modhub','GIANTS ModHub','farming-simulator.com','#a9c66f'],['truckymods','TruckyMods','truckymods.io','#df9664'],['ets2lt','ETS2.LT','ets2.lt','#dfbe6c'],['curse-wow','WoW AddOns','wowinterface.com','#d5aa7f'],['trackmania','Openplanet','openplanet.dev','#8abfd2'],['beatmods','BeatMods','beatmods.com','#cc9cde'],['nexuscollections','Nexus Collections','next.nexusmods.com','#dfac73']];
  for(const [id,name,host,color] of extra) if(!sources.some(s=>s.id===id))sources.push({id,name,host,color,mode:'unconnected',about:'Источник в реестре. Прямая API-интеграция для этой площадки ещё не подключена.'});
  for(const s of sources) {
    if(['modrinth','thunderstore','github','gamebanana','spacedock'].includes(s.id))s.mode='live';
    else if(['nexus','curseforge','modio'].includes(s.id))s.mode='key';
    else s.mode='unconnected';
  }
}
