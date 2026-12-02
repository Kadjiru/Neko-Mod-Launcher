import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { games } from '../catalog.mjs';
import { mapPackage, adapters } from './adapters.mjs';
import { NekoError, exists, inside, noLinks, readHash, readJson, writeJson, atomicWrite, sha256, pathKey } from './files.mjs';

const defaultPreferences = { theme: 'neon', autoTheme: false, version: '', loader: 'fabric', favorites: [], autoUpdate:true, updateChannel:'alpha' };
const initialState = { schema: 1, games: [], installed: [], history: [], preferences: defaultPreferences, customGames:[] };

export class ModManager {
  constructor(directory, hooks = {}) {
    this.directory = path.resolve(directory);
    this.stateFile = path.join(this.directory, 'state.json');
    this.plans = new Map();
    this.queue = Promise.resolve();
    this.hooks = hooks; // Fault injection in tests; never exposed through HTTP.
    this.recovery = [];
  }
  async init() {
    await noLinks(this.directory);
    await fs.mkdir(this.directory, { recursive: true });
    const lock = path.join(this.directory, 'manager.lock');
    try { this.lockHandle = await fs.open(lock, 'wx'); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const previous = await readJson(lock);
      let running = true;
      try { process.kill(previous.pid, 0); } catch (err) { if (err.code === 'ESRCH') running = false; }
      if (running) throw new NekoError('Другой экземпляр Neko уже использует эти данные.', 'LOCKED');
      await fs.unlink(lock);
      this.lockHandle = await fs.open(lock, 'wx');
    }
    await this.lockHandle.writeFile(JSON.stringify({ pid: process.pid }));
    await this.lockHandle.sync();
    this.state = await readJson(this.stateFile, initialState);
    if (this.state.schema !== 1 || !Array.isArray(this.state.games) || !Array.isArray(this.state.installed) || !Array.isArray(this.state.history)) throw new NekoError('Неизвестный формат базы данных.', 'STATE');
    this.state.preferences = { ...structuredClone(defaultPreferences), ...this.state.preferences };
    this.state.customGames ||= [];
    await fs.mkdir(path.join(this.directory, 'transactions'), { recursive: true });
    for (const item of await fs.readdir(path.join(this.directory, 'transactions'))) {
      const journalFile = path.join(this.directory, 'transactions', item, 'journal.json');
      if (!(await exists(journalFile))) continue; // preparation never touched a game
      const journal = await readJson(journalFile);
      if (['applying', 'recovery-required'].includes(journal.status)) {
        try { await this.rollback(journal); this.recovery.push({ id: journal.id, status: 'restored' }); }
        catch (e) { this.recovery.push({ id: journal.id, status: 'blocked', message: e.message }); }
      }
    }
    return this;
  }
  async close() {
    await this.queue.catch(() => {});
    if (this.lockHandle) { await this.lockHandle.close(); this.lockHandle = null; await fs.unlink(path.join(this.directory, 'manager.lock')); }
  }
  exclusive(task) {
    const operation = this.queue.then(task);
    this.queue = operation.catch(() => {});
    return operation;
  }
  async persist() { await writeJson(this.stateFile, this.state); }
  async preferences(input) {
    return this.exclusive(async () => {
      if (!input || !['neon', 'sakura', 'frost', 'ember', 'forest'].includes(input.theme) || !['fabric', 'forge', 'neoforge', 'quilt'].includes(input.loader) || typeof input.autoTheme !== 'boolean' || typeof input.version !== 'string' || input.version.length > 40 || !Array.isArray(input.favorites) || input.favorites.length > 500) throw new NekoError('Некорректные настройки.');
      const favorites = input.favorites.map(item => {
        if (!['modrinth','thunderstore','github','gamebanana','spacedock','nexus','curseforge','modio'].includes(item.source) || typeof item.id !== 'string' || !/^[a-zA-Z0-9_./-]{1,200}$/.test(item.id)) throw new NekoError('Некорректная карточка избранного.');
        const copy = {};
        for (const key of ['id', 'source', 'title', 'description', 'author', 'icon', 'url', 'gameId', 'symbol', 'color']) if (typeof item[key] === 'string') copy[key] = item[key].slice(0, key === 'description' ? 1500 : 500);
        copy.categories = Array.isArray(item.categories) ? item.categories.filter(c => typeof c === 'string').slice(0, 10).map(c => c.slice(0, 80)) : [];
        copy.canInstall = true;
        if (Number.isFinite(item.downloads) && item.downloads >= 0) copy.downloads = item.downloads;
        return copy;
      });
      this.state.preferences = { theme: input.theme, autoTheme: input.autoTheme, version: input.version, loader: input.loader, favorites,autoUpdate:typeof input.autoUpdate==='boolean'?input.autoUpdate:this.state.preferences.autoUpdate,updateChannel:['stable','alpha'].includes(input.updateChannel)?input.updateChannel:this.state.preferences.updateChannel };
      await this.persist();
      return structuredClone(this.state.preferences);
    });
  }
  snapshot() { return { ...structuredClone(this.state), recovery: this.recovery }; }
  definitions() {
    const map=new Map(games.map(g=>[g.id,{...g}]));
    for(const g of this.state.customGames||[])map.set(g.id,{...map.get(g.id),...g});
    for(const connected of this.state.games){const g=map.get(connected.id);if(g&&connected.adapter)map.set(g.id,{...g,adapter:connected.adapter,...(connected.modFolder?{modFolder:connected.modFolder}:{})});}
    return [...map.values()];
  }
  async discoveries(definitions) {
    return this.exclusive(async()=>{
      const map=new Map((this.state.customGames||[]).map(g=>[g.id,g]));
      for(const g of definitions.slice(0,2000))if(typeof g.id==='string'&&typeof g.name==='string')map.set(g.id,g);
      this.state.customGames=[...map.values()];await this.persist();return this.definitions();
    });
  }
  assertReady() {
    if (this.recovery.some(r => r.status === 'blocked')) throw new NekoError('Требуется восстановление прерванной операции. Новые изменения заблокированы.', 'RECOVERY');
  }
  async registerGame(gameId, root, options={}) {
    return this.exclusive(async () => {
      this.assertReady();
      const game = this.definitions().find(g => g.id === gameId);
      if(game&&options.adapter){if(!adapters[options.adapter])throw new NekoError('Неизвестный способ установки.');game.adapter=options.adapter;}
      if (!game?.adapter) throw new NekoError('Для игры пока нет адаптера установки.');
      if(options.modFolder){const folder=String(options.modFolder).replace(/[\\/]+$/,'');game.modFolder=inside(root,folder)&&folder+'/';}
      if (typeof root !== 'string' || !path.isAbsolute(root) || root.startsWith('\\\\')) throw new NekoError('Выберите локальную папку игры с абсолютным путём.');
      root = await noLinks(path.resolve(root), false);
      if (!(await fs.stat(root)).isDirectory() || root === path.parse(root).root) throw new NekoError('Выберите папку игры, а не диск.');
      const relation = path.relative(root, this.directory);
      const inverse = path.relative(this.directory, root);
      if (!relation || (!relation.startsWith('..') && !path.isAbsolute(relation)) || (!inverse.startsWith('..') && !path.isAbsolute(inverse))) throw new NekoError('Папка игры и хранилище Neko должны находиться отдельно.');
      const old = this.state.games.find(g => g.id === gameId);
      if(old?.adapter&&old.adapter!==game.adapter&&this.state.installed.some(m=>m.gameId===gameId))throw new NekoError('Сначала удалите моды прежнего способа установки.');
      if (old && old.root !== root && this.state.installed.some(m => m.gameId === gameId)) throw new NekoError('Сначала удалите управляемые моды из прежней папки игры.');
      for (const other of this.state.games.filter(g => g.id !== gameId)) {
        const relative = path.relative(other.root, root);
        const reverse = path.relative(root, other.root);
        if ((!relative || !relative.startsWith('..') && !path.isAbsolute(relative)) || (!reverse || !reverse.startsWith('..') && !path.isAbsolute(reverse))) throw new NekoError('Эта папка пересекается с другой подключённой игрой.');
      }
      this.state.games = this.state.games.filter(g => g.id !== gameId).concat({ id: gameId, root, adapter:game.adapter,...(game.modFolder?{modFolder:game.modFolder}:{}),connectedAt: new Date().toISOString() });
      await this.persist();
      return this.snapshot();
    });
  }
  async prepare(gameId, filename, data, metadata = {}) {
    return this.exclusive(async () => {
      this.assertReady();
      const game = this.definitions().find(g => g.id === gameId), connection = this.state.games.find(g => g.id === gameId);
      if (!connection) throw new NekoError('Сначала подключите папку игры.');
      const files = mapPackage(game, filename, data);
      const id = randomUUID(), packageDir = path.join(this.directory, 'packages', id);
      await fs.mkdir(packageDir, { recursive: true });
      const manifest = [], reused=[];
      for (let i = 0; i < files.length; i++) {
        const file = files[i], target = inside(connection.root, file.path);
        await noLinks(target);
        const owner=this.state.installed.find(m=>m.gameId===gameId&&m.files.some(f=>pathKey(f.path)===pathKey(file.path)));
        if(owner){
          const owned=owner.files.find(f=>pathKey(f.path)===pathKey(file.path));
          if(metadata.reuseDependencies&&owned.hash===sha256(file.data)&&await readHash(target)===owned.hash){reused.push({id:owner.id,path:owned.path,hash:owned.hash});continue;}
          throw new NekoError(`Конфликт: ${file.path} уже принадлежит другому моду. Сначала удалите его.`, 'CONFLICT');
        }
        const beforeHash = await readHash(target);
        const staged = path.join(packageDir, String(i));
        await atomicWrite(staged, file.data);
        manifest.push({ path: file.path, hash: sha256(file.data), size: file.data.length, beforeHash, staged });
      }
      if(!manifest.length)throw new NekoError('Все файлы этого набора уже установлены.');
      const plan = { id, gameId, root: connection.root, name: String(metadata.name || path.basename(filename)).slice(0, 150), source: String(metadata.source || 'Локальный файл').slice(0, 80), version: String(metadata.version || '').slice(0, 80), created: Date.now(), files: manifest,reused };
      this.plans.set(id, plan);
      for (const [key, value] of this.plans) if (Date.now() - value.created > 30 * 60 * 1000) this.plans.delete(key);
      return { id, name: plan.name, gameId, fileCount: manifest.length, reused:reused.length,totalBytes: manifest.reduce((n, f) => n + f.size, 0), replacements: manifest.filter(f => f.beforeHash).length, files: manifest.map(({ path, size, beforeHash }) => ({ path, size, replaces: !!beforeHash })), requirement: adapters[game.adapter].requirement };
    });
  }
  async install(planId) {
    return this.exclusive(async () => {
      this.assertReady();
      const plan = this.plans.get(planId);
      if (!plan || Date.now() - plan.created > 30 * 60 * 1000) throw new NekoError('План установки устарел. Выберите мод заново.');
      if (this.state.games.find(g => g.id === plan.gameId)?.root !== plan.root) throw new NekoError('Папка игры изменилась.');
      for(const dep of plan.reused||[])if(!this.state.installed.some(m=>m.id===dep.id)||await readHash(inside(plan.root,dep.path))!==dep.hash)throw new NekoError('Установленная зависимость изменилась. Подготовьте план заново.','CHANGED');
      for (const file of plan.files) {
        if (this.state.installed.some(m => m.gameId === plan.gameId && m.files.some(f => pathKey(f.path) === pathKey(file.path)))) throw new NekoError('После подготовки появился конфликт модов.', 'CONFLICT');
        if (await readHash(inside(plan.root, file.path)) !== file.beforeHash) throw new NekoError(`Файл ${file.path} изменился после подготовки. Ничего не установлено.`, 'CHANGED');
        if (await readHash(file.staged) !== file.hash) throw new NekoError('Файл мода в хранилище повреждён.');
      }
      const record = { id: plan.id, gameId: plan.gameId, root: plan.root, name: plan.name, source: plan.source, version: plan.version, installedAt: new Date().toISOString(), files: plan.files.map(({ path, hash, size, beforeHash }, i) => ({ path, hash, size, originalHash: beforeHash, originalBackup: beforeHash ? `transactions/${plan.id}/before/${i}` : null })) };
      const next = structuredClone(this.state);
      record.dependsOn=[...new Set((plan.reused||[]).map(d=>d.id))];
      next.installed.push(record);
      next.history.unshift({ id: randomUUID(), action: 'install', name: plan.name, gameId: plan.gameId, at: new Date().toISOString(), files: record.files.length });
      await this.transact(plan.id, 'install', plan.root, plan.files.map(f => ({ path: f.path, beforeHash: f.beforeHash, afterHash: f.hash, afterFile: f.staged })), next);
      this.plans.delete(planId);
      return this.snapshot();
    });
  }
  async uninstall(modId) {
    return this.exclusive(async () => {
      this.assertReady();
      const mod = this.state.installed.find(m => m.id === modId);
      if (!mod) throw new NekoError('Мод не найден.');
      if(this.state.installed.some(m=>m.dependsOn?.includes(modId)))throw new NekoError('От этого мода зависит другой установленный набор. Сначала удалите зависимый набор.','DEPENDENCIES');
      const changes = [];
      for (const file of mod.files) {
        if (await readHash(inside(mod.root, file.path)) !== file.hash) throw new NekoError(`Файл ${file.path} изменился после установки. Удаление остановлено; ваши изменения сохранены.`, 'CHANGED', { path: file.path });
        const backup = file.originalBackup ? inside(this.directory, file.originalBackup) : null;
        if (backup && await readHash(backup) !== file.originalHash) throw new NekoError('Резервная копия повреждена. Удаление остановлено.', 'BACKUP');
        changes.push({ path: file.path, beforeHash: file.hash, afterHash: file.originalHash, afterFile: backup });
      }
      const next = structuredClone(this.state);
      next.installed = next.installed.filter(m => m.id !== modId);
      next.history.unshift({ id: randomUUID(), action: 'uninstall', name: mod.name, gameId: mod.gameId, at: new Date().toISOString(), files: mod.files.length });
      await this.transact(randomUUID(), 'uninstall', mod.root, changes, next);
      return this.snapshot();
    });
  }
  async transact(id, action, root, changes, nextState) {
    const transactionDir = path.join(this.directory, 'transactions', id);
    const journalFile = path.join(transactionDir, 'journal.json');
    await fs.mkdir(path.join(transactionDir, 'before'), { recursive: true });
    // All backups are verified and flushed before the first game file changes.
    for (let i = 0; i < changes.length; i++) {
      const change = changes[i];
      const target = inside(root, change.path);
      if (await readHash(target) !== change.beforeHash) throw new NekoError('Файлы изменились перед созданием копии.', 'CHANGED');
      change.beforeFile = change.beforeHash ? path.join(transactionDir, 'before', String(i)) : null;
      if (change.beforeFile) {
        const bytes = await fs.readFile(target);
        if (sha256(bytes) !== change.beforeHash) throw new NekoError('Файл изменился во время копирования.', 'CHANGED');
        await atomicWrite(change.beforeFile, bytes);
      }
    }
    const journal = { schema: 1, id, action, root, changes, status: 'applying', previousState: structuredClone(this.state), createdAt: new Date().toISOString() };
    await writeJson(journalFile, journal);
    try {
      for (let i = 0; i < changes.length; i++) {
        const change = changes[i], target = inside(root, change.path);
        if (await readHash(target) !== change.beforeHash) throw new NekoError(`Файл ${change.path} изменён другим приложением.`, 'CHANGED');
        if (change.afterFile) {
          const bytes = await fs.readFile(change.afterFile);
          if (sha256(bytes) !== change.afterHash) throw new NekoError('Контрольная сумма подготовленного файла не совпадает.');
          await atomicWrite(target, bytes);
        } else { await noLinks(target); await fs.unlink(target); }
        if (await readHash(target) !== change.afterHash) throw new NekoError('Проверка записанного файла не пройдена.');
        await this.hooks.afterChange?.(i, journal);
      }
      this.state = nextState;
      await this.persist();
      journal.status = 'committed';
      await writeJson(journalFile, journal);
    } catch (error) {
      try { await this.rollback(journal); }
      catch (restoreError) {
        this.recovery.push({ id, status: 'blocked', message: restoreError.message });
        throw new NekoError(`Операция прервана. Требуется восстановление: ${restoreError.message}`, 'RECOVERY');
      }
      throw error;
    }
  }
  async rollback(journal) {
    const journalFile = path.join(this.directory, 'transactions', journal.id, 'journal.json');
    // Validate every changed file before rolling back any of them. An external
    // edit is never silently overwritten, even during crash recovery.
    try {
      for (const change of journal.changes) {
        const current = await readHash(inside(journal.root, change.path));
        if (current !== change.beforeHash && current !== change.afterHash) throw new NekoError(`Сохранён изменённый файл: ${change.path}. Проверьте его и журнал транзакции.`, 'CHANGED');
        if (change.beforeHash && await readHash(change.beforeFile) !== change.beforeHash) throw new NekoError(`Не найдена исправная копия: ${change.path}.`, 'BACKUP');
      }
      for (const change of [...journal.changes].reverse()) {
        const target = inside(journal.root, change.path), current = await readHash(target);
        if (current === change.beforeHash) continue;
        if (current !== change.afterHash) throw new NekoError(`Файл изменился при восстановлении: ${change.path}.`, 'CHANGED');
        if (change.beforeFile) await atomicWrite(target, await fs.readFile(change.beforeFile));
        else { await noLinks(target); await fs.unlink(target); }
      }
      this.state = journal.previousState;
      await this.persist();
      journal.status = 'rolled-back';
      await writeJson(journalFile, journal);
    } catch (e) { journal.status = 'recovery-required'; await writeJson(journalFile, journal); throw e; }
  }
  async verify() {
    return this.exclusive(async () => {
      const results = [];
      for (const mod of this.state.installed) {
        const changed = [];
        for (const file of mod.files) if (await readHash(inside(mod.root, file.path)) !== file.hash) changed.push(file.path);
        results.push({ id: mod.id, name: mod.name, status: changed.length ? 'changed' : 'ok', changed });
      }
      return { checkedAt: new Date().toISOString(), results, recovery: this.recovery };
    });
  }
}
