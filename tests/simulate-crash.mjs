import { ModManager } from '../src/core/manager.mjs';
const manager = await new ModManager(process.argv[2], { afterChange() { process.exit(71); } }).init();
const plan = await manager.prepare('minecraft', 'one.jar', Buffer.from('CRASHED MOD'));
await manager.install(plan.id);
