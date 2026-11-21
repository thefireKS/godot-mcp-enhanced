/**
 * Game bridge: install → run → ping/get_tree/send_input_sequence/take_screenshot →
 * runtime_assert → uninstall (guard), find_ui_elements visible_only (test 9),
 * take_screenshot path (test 10), qa run (test 7).
 * The main scene is GameSelect (Cards/{Haste,Cartridge}, Footer/{Settings,Quit}).
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { LAB, Mcp, isFailure, labDirt, resetProbe, restoreLab, clearProbe, PROBE_DIR } from './harness.js';

const mcp = new Mcp();

async function bridge(method: string, params: Record<string, unknown> = {}, action = 'game_query') {
  return mcp.call('game', { action, method, params });
}

beforeAll(async () => {
  resetProbe();
  await mcp.start();
});

afterAll(async () => {
  await mcp.call('runtime', { action: 'stop_project' }).catch(() => undefined);
  await mcp.call('game', { action: 'game_bridge_uninstall' }).catch(() => undefined);
  await mcp.stop();
  clearProbe();
  const dirt = labDirt();
  restoreLab();
  expect(dirt, 'bridge left files behind').toEqual([]);
});

describe('bridge session', () => {
  test('install + run_project + ping', async () => {
    const i = await mcp.call('game', { action: 'game_bridge_install' });
    expect(isFailure(i), i.raw).toBe(false);
    expect(readFileSync(join(LAB, 'project.godot'), 'utf8')).toMatch(/MCPBridge/);
    const r = await mcp.call('runtime', { action: 'run_project', wait_for_bridge: true, bridge_timeout: 60 });
    expect(isFailure(r), r.raw).toBe(false);
    const p = await bridge('ping');
    expect(isFailure(p), p.raw).toBe(false);
  });

  test('get_tree shows the main scene', async () => {
    const r = await bridge('get_tree');
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toContain('GameSelect');
  });

  test('send_input_sequence is accepted', async () => {
    const r = await mcp.call('game', {
      action: 'game_input', method: 'send_input_sequence',
      params: { timeline: [{ at_frame: 1, type: 'mouse_move', x: 10, y: 10 }], settle_frames: 2 },
    });
    expect(isFailure(r), r.raw).toBe(false);
  });

  test('runtime_assert node_state', async () => {
    const r = await mcp.call('runtime_assert', { action: 'node_state', path: '/root/GameSelect/Footer', expect: { visible: true } });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/pass/i);
  });

  test('10. take_screenshot writes to the path given', async () => {
    const out = join(PROBE_DIR, 'bridge_shot.png');
    rmSync(out, { force: true });
    const r = await bridge('take_screenshot', { path: 'res://_mcp_probe/bridge_shot.png' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(existsSync(out), r.raw).toBe(true);
    expect(readFileSync(out).subarray(1, 4).toString()).toBe('PNG');
  });

  test('9. find_ui_elements visible_only skips controls of hidden parents', async () => {
    const h = await mcp.call('game', { action: 'game_write', method: 'set_node_property', params: { path: '/root/GameSelect/Footer', property: 'visible', value: false } });
    expect(isFailure(h), h.raw).toBe(false);
    try {
      const r = await mcp.call('game', { action: 'find_ui_elements', visible_only: true });
      expect(isFailure(r), r.raw).toBe(false);
      const els: any[] = r.json?.data?.elements ?? r.json?.elements ?? r.json?.result?.elements ?? [];
      const paths = els.map((e) => String(e.path));
      expect(paths.some((p) => p.includes('/Cards/Haste')), r.raw.slice(0, 600)).toBe(true);
      expect(paths.filter((p) => p.includes('/Footer/'))).toEqual([]);
    } finally {
      await mcp.call('game', { action: 'game_write', method: 'set_node_property', params: { path: '/root/GameSelect/Footer', property: 'visible', value: true } });
    }
  });

  test('stop_project', async () => {
    const r = await mcp.call('runtime', { action: 'stop_project' });
    expect(isFailure(r), r.raw).toBe(false);
  });

  test('7. qa run passes a short spec', async () => {
    const r = await mcp.call('qa', {
      action: 'run',
      spec: {
        name: 'stalopxa-smoke',
        options: { bridge_timeout_s: 60, suite_budget_ms: 120000 },
        steps: [
          { type: 'wait', method: 'wait_for_node', params: { path: '/root/GameSelect/Footer/Quit' }, label: 'menu up' },
          { type: 'assert', assert: 'node_state', path: '/root/GameSelect/Footer', expect: { visible: true }, label: 'footer visible' },
        ],
      },
    }, 300_000);
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/PASSED/);
    expect(r.raw).not.toMatch(/FAILED|ERROR/);
  });

  test('uninstall removes the bridge', async () => {
    const r = await mcp.call('game', { action: 'game_bridge_uninstall' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readFileSync(join(LAB, 'project.godot'), 'utf8')).not.toMatch(/MCPBridge/);
  });
});
