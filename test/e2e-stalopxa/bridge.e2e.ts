/**
 * Game bridge: install → run → ping/get_tree/send_input_sequence/take_screenshot →
 * runtime_assert → uninstall (guard), find_ui_elements visible_only (test 9),
 * take_screenshot path (test 10), qa run (test 7).
 * The main scene is GameSelect (Cards/{Haste,Cartridge}, Footer/{Settings,Quit}).
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAB, footerLayout, Mcp, isFailure, labDirt, resetProbe, restoreLab, clearProbe, PROBE_DIR } from './harness.js';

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
    const r = await mcp.call('runtime', { action: 'run_project', headless: false, wait_for_bridge: true, bridge_timeout: 60 });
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
    expect(r.raw).toMatch(/"passed"\s*:\s*true/);
    const bad = await mcp.call('runtime_assert', { action: 'node_state', path: '/root/GameSelect/Footer', expect: { visible: false } });
    expect(bad.raw).toMatch(/"passed"\s*:\s*false/);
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
      const els: { path: string }[] = r.json?.data?.elements ?? r.json?.elements ?? r.json?.result?.elements ?? [];
      const paths = els.map((e) => String(e.path));
      expect(paths.some((p) => p.includes('/Cards/Haste')), r.raw.slice(0, 600)).toBe(true);
      expect(paths.filter((p) => p.includes('/Footer/'))).toEqual([]);
    } finally {
      await mcp.call('game', { action: 'game_write', method: 'set_node_property', params: { path: '/root/GameSelect/Footer', property: 'visible', value: true } });
    }
  });

  test('get_performance describes the running game', async () => {
    const p = await bridge('get_performance');
    expect(isFailure(p), p.raw).toBe(false);
    expect(p.json?.fps, p.raw).toBeGreaterThan(0);
    expect(p.json?.node_count, p.raw).toBeGreaterThan(10);
  });

  test('get_debug_output has the running game output', async () => {
    const r = await mcp.call('runtime', { action: 'get_debug_output' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/Godot Engine v4\.8|MCP|Bridge/);
  });

  test('find_nodes / get_node_properties / get_node_layout read the live tree', async () => {
    const f = await bridge('find_nodes', { pattern: 'Quit' });
    expect(isFailure(f), f.raw).toBe(false);
    expect(f.raw).toContain('/root/GameSelect/Footer/Quit');
    const p = await bridge('get_node_properties', { path: '/root/GameSelect/Footer/Quit', properties: ['text', 'visible'] });
    expect(isFailure(p), p.raw).toBe(false);
    expect(p.raw).toContain('MENU_QUIT'); // the .tscn value
    const l = await bridge('get_node_layout', { path: '/root/GameSelect/Footer' });
    expect(isFailure(l), l.raw).toBe(false);
    expect(l.json?.layout, l.raw).toMatchObject(footerLayout());
  });

  /** Whether the scene processes (false while the tree is paused). */
  async function processing(): Promise<boolean> {
    const r = await mcp.call('game', { action: 'game_write', method: 'call_method', params: { path: '/root/GameSelect', method: 'can_process', args: [] } });
    expect(isFailure(r), r.raw).toBe(false);
    const m = /"(?:result|return_value|value)"\s*:\s*(true|false)/.exec(r.raw);
    expect(m, r.raw).not.toBeNull();
    return m![1] === 'true';
  }
  const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
  const frameCount = (raw: string) => Number(/"frame_count"\s*:\s*(\d+)/.exec(raw)?.[1]);

  test('call_method reads a node (get_child_count)', async () => {
    const r = await mcp.call('game', { action: 'game_write', method: 'call_method', params: { path: '/root/GameSelect/Footer', method: 'get_child_count', args: [] } });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/"(?:result|return_value|value)"\s*:\s*2\b/);
    expect(await processing()).toBe(true);
  });

  test('wait_for_property waits for a value', async () => {
    const r = await mcp.call('game', { action: 'game_wait', method: 'wait_for_property', params: { path: '/root/GameSelect/Footer', property: 'visible', value: true }, timeout: 5000 });
    expect(isFailure(r), r.raw).toBe(false);
  });

  test('runtime_assert scene_structure', async () => {
    const ok = await mcp.call('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/GameSelect/Footer/Quit', type: 'Button' }, { path: '/root/GameSelect/NoSuchNode', absent: true }] });
    expect(isFailure(ok), ok.raw).toBe(false);
    expect(ok.raw).toMatch(/"passed"\s*:\s*true/);
    const bad = await mcp.call('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/GameSelect/NoSuchNode' }] });
    expect(bad.raw).toMatch(/"passed"\s*:\s*false/);
  });

  test('runtime_assert screen_text sees the text the player sees', async () => {
    // Quit's text is the key MENU_QUIT; the screen shows its translation (en or ru, by locale)
    const en = await mcp.call('runtime_assert', { action: 'screen_text', text: 'Quit' });
    const ru = await mcp.call('runtime_assert', { action: 'screen_text', text: 'Выход' });
    const passed = [en, ru].filter((r) => /"passed"\s*:\s*true/.test(r.raw));
    expect(passed.length, en.raw + '\n' + ru.raw).toBe(1);
    const absent = await mcp.call('runtime_assert', { action: 'screen_text', text: 'no such text 12345', present: false });
    expect(absent.raw).toMatch(/"passed"\s*:\s*true/);
    const missing = await mcp.call('runtime_assert', { action: 'screen_text', text: 'no such text 12345' });
    expect(missing.raw).toMatch(/"passed"\s*:\s*false/);
  });

  test('get_errors captures an engine error; clear_errors empties the buffer', async () => {
    const c = await bridge('clear_errors');
    expect(isFailure(c), c.raw).toBe(false);
    await mcp.call('game', { action: 'game_write', method: 'call_method', params: { path: '/root/GameSelect/Footer', method: 'get_child', args: [99] } });
    await sleep(300);
    const e = await bridge('get_errors');
    expect(isFailure(e), e.raw).toBe(false);
    expect(e.raw, e.raw).toMatch(/out of bounds|index|get_child/i);
    await bridge('clear_errors');
    const after = await bridge('get_errors');
    expect(after.raw).not.toMatch(/out of bounds/i);
  });

  async function playtest(method: string, params: Record<string, unknown> = {}) {
    const r = await mcp.call('game', { action: 'game_playtest', method, params }, 120_000);
    expect(isFailure(r), r.raw).toBe(false);
    return r;
  }

  test('playtest freeze pauses the scene, unfreeze resumes it', async () => {
    await playtest('playtest.freeze');
    try {
      expect(await processing()).toBe(false);
      const step = await mcp.call('game', { action: 'game_playtest', method: 'playtest.step', params: { frames: 5 } });
      expect(isFailure(step), 'step refuses while frozen').toBe(true);
    } finally {
      await playtest('playtest.unfreeze');
    }
    expect(await processing()).toBe(true);
  });

  test('playtest seed, fixed_delta, step: step advances at least the frames asked', async () => {
    expect((await playtest('playtest.seed', { seed: 1234 })).raw).toMatch(/"seed"\s*:\s*1234/);
    const fd = await playtest('playtest.fixed_delta', { hz: 60 });
    expect(fd.raw).toMatch(/"hz"\s*:\s*60/);
    const a = frameCount((await playtest('playtest.step', { frames: 1 })).raw);
    const b = frameCount((await playtest('playtest.step', { frames: 10 })).raw);
    expect(b - a, `${a} -> ${b}`).toBeGreaterThanOrEqual(10);
    expect(b - a).toBeLessThan(40);
  });

  test('playtest step_until: a true condition returns at once, a false one runs out of frames', async () => {
    const met = await playtest('playtest.step_until', {
      conditions: [{ path: '/root/GameSelect/Footer', property: 'visible', op: '==', value: true }], max_frames: 120,
    });
    expect(met.json?.predicate_met, met.raw).toBe(true);
    expect(met.json?.frames_elapsed).toBeLessThanOrEqual(2);
    const never = await mcp.call('game', { action: 'game_playtest', method: 'playtest.step_until', params: {
      conditions: [{ path: '/root/GameSelect/Footer', property: 'visible', op: '==', value: false }], max_frames: 20,
    } }, 120_000);
    expect(never.json?.predicate_met, never.raw).toBe(false);
    expect(never.json?.frames_elapsed, never.raw).toBe(20);
  });

  test('playtest snapshot/restore puts properties back', async () => {
    await playtest('playtest.snapshot');
    const h = await mcp.call('game', { action: 'game_write', method: 'set_node_property', params: { path: '/root/GameSelect/Footer', property: 'modulate', value: [1, 0, 0, 1] } });
    expect(isFailure(h), h.raw).toBe(false);
    const red = await bridge('get_node_properties', { path: '/root/GameSelect/Footer', properties: ['modulate'] });
    expect(Object.keys(red.json?.properties ?? red.json?.result?.properties ?? JSON.parse(red.raw).properties)).toEqual(['modulate']);
    expect(red.json?.properties?.modulate, red.raw).toBe('(1.0, 0.0, 0.0, 1.0)');
    await playtest('playtest.restore');
    const back = await bridge('get_node_properties', { path: '/root/GameSelect/Footer', properties: ['modulate'] });
    expect(back.json?.properties?.modulate, back.raw).toBe('(1.0, 1.0, 1.0, 1.0)');
  });

  test('monitor samples a property over frames', async () => {
    const st = await mcp.call('game', { action: 'monitor_start', node_path: '/root/GameSelect/Footer', properties: ['visible', 'modulate'], interval_frames: 2 });
    expect(isFailure(st), st.raw).toBe(false);
    await sleep(500);
    const poll = await mcp.call('game', { action: 'monitor_poll' });
    expect(isFailure(poll), poll.raw).toBe(false);
    const stop = await mcp.call('game', { action: 'monitor_stop' });
    expect(isFailure(stop), stop.raw).toBe(false);
    const n = Number(/"sample_count"\s*:\s*(\d+)/.exec(stop.raw)?.[1] ?? 0);
    expect(n, stop.raw.slice(0, 600)).toBeGreaterThan(3);
    expect(stop.raw).toMatch(/"visible"\s*:\s*true/);
  });

  test('watch + click_button: pressing Settings emits pressed once and opens the settings scene', async () => {
    const w = await mcp.call('game', { action: 'watch_start', node_path: '/root/GameSelect/Footer/Settings', signal_name: 'pressed' });
    expect(isFailure(w), w.raw).toBe(false);
    const c = await mcp.call('game', { action: 'click_button', path: '/root/GameSelect/Footer/Settings' });
    expect(isFailure(c), c.raw).toBe(false);
    await sleep(300);
    const poll = await mcp.call('game', { action: 'watch_poll' });
    expect(isFailure(poll), poll.raw).toBe(false);
    const stop = await mcp.call('game', { action: 'watch_stop' });
    expect(stop.raw, stop.raw).toMatch(/"event_count"\s*:\s*1\b/);
    const wn = await mcp.call('game', { action: 'game_wait', method: 'wait_for_node', params: { path: '/root/Settings' }, timeout: 10000 });
    expect(isFailure(wn), wn.raw).toBe(false);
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

  const PROBE_AUTOLOAD = 'InputProbe="*res://_mcp_probe/input_probe.gd"';

  test('send_text and send_input_sequence reach the game (seen by a probe autoload)', async () => {
    writeFileSync(join(PROBE_DIR, 'input_probe.gd'), [
      'extends Node', '',
      // The bridge receives window pixels. Godot delivers viewport coordinates to _input,
      // including the letterbox offset in a headless window.
      'func window_pixel(pos: Vector2) -> Array:',
      '\tvar pixel := get_viewport().get_final_transform() * pos',
      '\treturn [roundi(pixel.x), roundi(pixel.y)]', '',
      'func _input(e: InputEvent) -> void:',
      '\tif e is InputEventKey and e.pressed:',
      '\t\tprint("PROBE key %s %s" % [OS.get_keycode_string(e.keycode), char(e.unicode) if e.unicode > 0 else ""])',
      '\telif e is InputEventMouseButton and e.pressed:',
      '\t\tprint("PROBE click %d %d" % window_pixel(e.position))',
      '\telif e is InputEventScreenTouch and e.pressed:',
      '\t\tprint("PROBE touch %d %d" % window_pixel(e.position))',
      '\telif e is InputEventScreenDrag:',
      '\t\tprint("PROBE drag %d %d" % window_pixel(e.position))', '',
    ].join('\n'));
    // the probe goes in as a plain autoload line (restored with project.godot after the run)
    const pg = join(LAB, 'project.godot');
    writeFileSync(pg, readFileSync(pg, 'utf8').replace(/^\[autoload\]\n/m, `[autoload]\n\n${PROBE_AUTOLOAD}\n`));
    const r = await mcp.call('runtime', { action: 'run_project', wait_for_bridge: true, bridge_timeout: 60 });
    expect(isFailure(r), r.raw).toBe(false);
    const t = await mcp.call('game', { action: 'game_input', method: 'send_text', params: { text: 'ok' } });
    expect(isFailure(t), t.raw).toBe(false);
    const seq = await mcp.call('game', { action: 'game_input', method: 'send_input_sequence', params: {
      timeline: [
        { at_frame: 1, type: 'key', key: 'X', pressed: true }, { at_frame: 2, type: 'key', key: 'X', pressed: false },
        { at_frame: 3, type: 'mouse_click', x: 21, y: 22, button: 'left', pressed: true },
        { at_frame: 4, type: 'mouse_click', x: 21, y: 22, button: 'left', pressed: false },
        { at_frame: 5, type: 'touch', x: 41, y: 42, pressed: true, index: 0 },
        { at_frame: 6, type: 'touch', x: 41, y: 42, pressed: false, index: 0 },
        { at_frame: 7, type: 'drag', x: 51, y: 52, index: 0, relative: [1, 0] },
      ], settle_frames: 2 } }, 60_000);
    expect(isFailure(seq), seq.raw).toBe(false);
    await new Promise((res) => setTimeout(res, 500));
    const out = (await mcp.call('runtime', { action: 'get_debug_output' })).raw;
    const lines = out.split(/\\n|\n/).filter((l) => l.includes('PROBE ')).join('\n');
    expect(lines, lines).toMatch(/PROBE key \S* o[\s\S]*PROBE key \S* k/);
    expect(lines).toMatch(/PROBE key X/);
    expect(lines).toMatch(/PROBE click 21 22/);
    expect(lines).toMatch(/PROBE touch 41 42/);
    expect(lines).toMatch(/PROBE drag 51 52/);
  });

  test('stop the probed game; the probe autoload goes away', async () => {
    const s = await mcp.call('runtime', { action: 'stop_project' });
    expect(isFailure(s), s.raw).toBe(false);
    const pg = join(LAB, 'project.godot');
    writeFileSync(pg, readFileSync(pg, 'utf8').replace(`${PROBE_AUTOLOAD}\n`, ''));
    expect(readFileSync(pg, 'utf8')).not.toContain('InputProbe');
  });

  test('uninstall removes the bridge', async () => {
    const r = await mcp.call('game', { action: 'game_bridge_uninstall' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readFileSync(join(LAB, 'project.godot'), 'utf8')).not.toMatch(/MCPBridge/);
  });
});
