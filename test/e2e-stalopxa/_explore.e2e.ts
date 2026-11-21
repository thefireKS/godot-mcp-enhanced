import { writeFileSync } from 'node:fs';
import { Mcp } from './harness.js';
test('drag', async () => {
  const m = new Mcp(); await m.start();
  await m.call('game', { action: 'game_bridge_install' });
  await m.call('runtime', { action: 'run_project', wait_for_bridge: true, bridge_timeout: 60 });
  const out: string[] = [];
  for (const p of [{ x: 51, y: 52, index: 0 }, { x: 51, y: 52, index: 0, relative: [1, 0] }, { x: 51, y: 52, index: 0, relative: { x: 1, y: 0 } }]) {
    const r = await m.call('game', { action: 'game_input', method: 'send_drag', params: p, timeout: 4000 });
    out.push(JSON.stringify(p) + ' => ' + r.raw.slice(0, 200));
  }
  const d = await m.call('runtime', { action: 'get_debug_output' });
  out.push(d.raw.split('\n').filter((l) => /ERROR|error|drag|SCRIPT/i.test(l)).slice(-20).join('\n'));
  writeFileSync(process.env.DUMP!, out.join('\n'));
  await m.call('runtime', { action: 'stop_project' });
  await m.call('game', { action: 'game_bridge_uninstall' });
  await m.stop();
}, 300000);
