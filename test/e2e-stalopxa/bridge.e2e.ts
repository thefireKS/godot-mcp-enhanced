/**
 * Game bridge: install → run → ping/get_tree/send_input_sequence/take_screenshot →
 * runtime_assert → uninstall (guard), find_ui_elements visible_only (test 9),
 * take_screenshot path (test 10), qa run (test 7).
 * The main scene is GameSelect (Cards/{Haste,Cartridge}, Footer/{Settings,Quit}).
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
      const els: any[] = r.json?.data?.elements ?? r.json?.elements ?? r.json?.result?.elements ?? [];
      const paths = els.map((e) => String(e.path));
      expect(paths.some((p) => p.includes('/Cards/Haste')), r.raw.slice(0, 600)).toBe(true);
      expect(paths.filter((p) => p.includes('/Footer/'))).toEqual([]);
    } finally {
      await mcp.call('game', { action: 'game_write', method: 'set_node_property', params: { path: '/root/GameSelect/Footer', property: 'visible', value: true } });
    }
  });

  test('get_performance / get_viewport_info describe the running game', async () => {
    const p = await bridge('get_performance');
    expect(isFailure(p), p.raw).toBe(false);
    expect(p.json?.fps, p.raw).toBeGreaterThan(0);
    expect(p.json?.node_count, p.raw).toBeGreaterThan(10);
    const v = await bridge('get_viewport_info');
    expect(isFailure(v), v.raw).toBe(false);
    // project.godot: display/window/size/viewport_width=320, viewport_height=180 (stretch canvas_items)
    expect(v.json?.size, v.raw).toEqual({ x: 320, y: 180 });
  });

  test('runtime_assert perf: a reachable baseline passes, an impossible one fails', async () => {
    const ok = await mcp.call('runtime_assert', { action: 'perf', baseline: { fps: 1 } });
    expect(ok.raw, ok.raw).toMatch(/"passed"\s*:\s*true/);
    const bad = await mcp.call('runtime_assert', { action: 'perf', baseline: { fps: 100000 } });
    expect(bad.raw, bad.raw).toMatch(/"passed"\s*:\s*false/);
    const roomy = await mcp.call('runtime_assert', { action: 'perf', baseline: { node_count: 100000, frame_time: 10 } });
    expect(roomy.raw, roomy.raw).toMatch(/"passed"\s*:\s*true/);
    const tight = await mcp.call('runtime_assert', { action: 'perf', baseline: { node_count: 1 } });
    expect(tight.raw, tight.raw).toMatch(/"passed"\s*:\s*false/);
  });

  test('runtime_assert screenshot_diff: the screen matches a shot just taken, not another image', async () => {
    const shot = await bridge('take_screenshot', { path: 'res://_mcp_probe/ref.png' });
    expect(isFailure(shot), shot.raw).toBe(false);
    const same = await mcp.call('runtime_assert', { action: 'screenshot_diff', reference: 'res://_mcp_probe/ref.png', max_diff_ratio: 0.05 });
    expect(same.raw, same.raw).toMatch(/"passed"\s*:\s*true/);
    const other = await mcp.call('runtime_assert', { action: 'screenshot_diff', reference: 'res://icon_haste.png' });
    expect(other.raw, other.raw).toMatch(/"passed"\s*:\s*false/);
  });

  test('get_debug_output has the running game output', async () => {
    const r = await mcp.call('runtime', { action: 'get_debug_output' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/Godot Engine v4\.6|MCP|Bridge/);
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
    expect(l.raw).toMatch(/offset_top"?:\s*-34/);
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

  const sleep2 = (ms: number) => new Promise((res) => setTimeout(res, ms));
  /** Lines the probe autoload printed for input it received, from the game's output. */
  async function probeLines(): Promise<string[]> {
    const r = await mcp.call('runtime', { action: 'get_debug_output' });
    return r.raw.split(/\\n|\n/).filter((l) => l.includes('PROBE '));
  }

  test('install_override adds a probe autoload; send_* inputs reach the game', async () => {
    const probe = join(PROBE_DIR, 'input_probe.gd');
    writeFileSync(probe, [
      'extends Node', '',
      'func _input(e: InputEvent) -> void:',
      '\tif e is InputEventKey and e.pressed:',
      '\t\tprint("PROBE key %s %s" % [OS.get_keycode_string(e.keycode), char(e.unicode) if e.unicode > 0 else ""])',
      '\telif e is InputEventMouseButton and e.pressed:',
      '\t\tprint("PROBE click %d %d" % [int(e.position.x), int(e.position.y)])',
      '\telif e is InputEventMouseMotion:',
      '\t\tprint("PROBE move %d %d" % [int(e.position.x), int(e.position.y)])',
      '\telif e is InputEventScreenTouch and e.pressed:',
      '\t\tprint("PROBE touch %d %d" % [int(e.position.x), int(e.position.y)])',
      '\telif e is InputEventScreenDrag:',
      '\t\tprint("PROBE drag %d %d" % [int(e.position.x), int(e.position.y)])', '',
    ].join('\n'));
    const i = await mcp.call('game', { action: 'install_override', source_script_path: probe });
    expect(isFailure(i), i.raw).toBe(false);
    expect(readFileSync(join(LAB, 'project.godot'), 'utf8')).toMatch(/input_probe/);
    const r = await mcp.call('runtime', { action: 'run_project', wait_for_bridge: true, bridge_timeout: 60 });
    expect(isFailure(r), r.raw).toBe(false);
    const send = (method: string, params: Record<string, unknown>) => mcp.call('game', { action: 'game_input', method, params });
    for (const [m, p] of [
      ['send_key', { key: 'X', pressed: true }], ['send_key', { key: 'X', pressed: false }],
      ['send_mouse_click', { x: 21, y: 22, button: 'left', pressed: true }], ['send_mouse_click', { x: 21, y: 22, button: 'left', pressed: false }],
      ['send_mouse_move', { x: 31, y: 32 }],
      ['send_text', { text: 'ok' }],
      ['send_touch', { x: 41, y: 42, pressed: true, index: 0 }], ['send_touch', { x: 41, y: 42, pressed: false, index: 0 }],
      ['send_drag', { x: 51, y: 52, index: 0, relative: { x: 1, y: 0 } }],
    ] as [string, Record<string, unknown>][]) {
      const res = await send(m, p);
      expect(isFailure(res), `${m}: ${res.raw}`).toBe(false);
    }
    await sleep2(500);
    const lines = (await probeLines()).join('\n');
    expect(lines, lines).toMatch(/PROBE key X/);
    expect(lines).toMatch(/PROBE click 21 22/);
    expect(lines).toMatch(/PROBE move 31 32/);
    expect(lines).toMatch(/PROBE key \S* o[\s\S]*PROBE key \S* k/);
    expect(lines).toMatch(/PROBE touch 41 42/);
    expect(lines).toMatch(/PROBE drag 51 52/);
  });

  test('record_start/stop/save/load/play: recorded input replays into the game', async () => {
    const st = await mcp.call('runtime', { action: 'record_start' });
    expect(isFailure(st), st.raw).toBe(false);
    await mcp.call('game', { action: 'game_input', method: 'send_key', params: { key: 'Y', pressed: true } });
    await mcp.call('game', { action: 'game_input', method: 'send_key', params: { key: 'Y', pressed: false } });
    await mcp.call('game', { action: 'game_input', method: 'send_mouse_click', params: { x: 61, y: 62, button: 'left', pressed: true } });
    await sleep2(300);
    const stop = await mcp.call('runtime', { action: 'record_stop' });
    expect(isFailure(stop), stop.raw).toBe(false);
    // the bridge answers the recording itself ({version, duration_ms, events})
    const eventsJson: string = stop.json?.events_json ?? stop.json?.data?.events_json ?? JSON.stringify(stop.json);
    const events = JSON.parse(eventsJson).events as any[];
    expect(events.some((e) => e.type === 'key'), eventsJson).toBe(true);
    expect(events.some((e) => e.type === 'mouse_click' && e.position?.[0] === 61), eventsJson).toBe(true);
    const sv = await mcp.call('runtime', { action: 'record_save', file_name: 'recording_stalopxa.json', events_json: eventsJson });
    expect(isFailure(sv), sv.raw).toBe(false);
    const saved: string = sv.json?.data?.saved?.file_name ?? sv.json?.saved?.file_name;
    const file = join(LAB, 'recordings', saved);
    try {
      expect(JSON.parse(readFileSync(file, 'utf8')).events).toEqual(events);
      const ld = await mcp.call('runtime', { action: 'record_load', file_name: saved });
      expect(isFailure(ld), ld.raw).toBe(false);
      expect(ld.json?.data?.recording?.events, ld.raw.slice(0, 600)).toEqual(events);
    } finally {
      rmSync(join(LAB, 'recordings'), { recursive: true, force: true });
    }
    const before = (await probeLines()).filter((l) => l.includes('PROBE click 61 62')).length;
    const pl = await mcp.call('runtime', { action: 'record_play', events_json: eventsJson, speed: 1.0 }, 60_000);
    expect(isFailure(pl), pl.raw).toBe(false);
    await sleep2(500);
    expect((await probeLines()).filter((l) => l.includes('PROBE click 61 62')).length).toBeGreaterThan(before);
  });

  test('stop the probed game; uninstall_override removes the autoload', async () => {
    const s = await mcp.call('runtime', { action: 'stop_project' });
    expect(isFailure(s), s.raw).toBe(false);
    const u = await mcp.call('game', { action: 'uninstall_override', source_script_path: join(PROBE_DIR, 'input_probe.gd') });
    expect(isFailure(u), u.raw).toBe(false);
    expect(readFileSync(join(LAB, 'project.godot'), 'utf8')).not.toMatch(/input_probe/);
  });

  test('qa async run: status, report, diff, cancel', async () => {
    const spec = (name: string, steps: unknown[]) => ({ name, options: { bridge_timeout_s: 60, suite_budget_ms: 120000 }, steps });
    const a = await mcp.call('qa', { action: 'run', mode: 'sync', spec: spec('stalopxa-a', [{ type: 'wait', method: 'wait_for_node', params: { path: '/root/GameSelect' } }]) }, 300_000);
    expect(a.raw).toMatch(/PASSED/);
    const b = await mcp.call('qa', { action: 'run', mode: 'sync', spec: spec('stalopxa-a', [{ type: 'wait', method: 'wait_for_node', params: { path: '/root/GameSelect' } }]) }, 300_000);
    expect(b.raw).toMatch(/PASSED/);
    const rep = await mcp.call('qa', { action: 'report', report_path: 'latest' });
    expect(isFailure(rep), rep.raw).toBe(false);
    expect(rep.raw).toContain('stalopxa-a');
    const d = await mcp.call('qa', { action: 'diff' });
    expect(isFailure(d), d.raw).toBe(false);
    expect(d.json?.data?.verdict, d.raw).toBe('NO_STATUS_CHANGE');
    const run = await mcp.call('qa', { action: 'run', mode: 'async', spec: spec('stalopxa-long', [{ type: 'sleep', ms: 10000 }, { type: 'sleep', ms: 10000 }]) });
    const runId: string = run.json?.data?.run_id ?? run.json?.run_id;
    expect(runId, run.raw).toBeTruthy();
    const st = await mcp.call('qa', { action: 'status', run_id: runId });
    expect(st.raw).toContain(runId);
    const c = await mcp.call('qa', { action: 'cancel', run_id: runId });
    expect(isFailure(c), c.raw).toBe(false);
    let state = '';
    for (let i = 0; i < 60 && !/cancel/i.test(state); i++) {
      await sleep2(1000);
      state = (await mcp.call('qa', { action: 'status', run_id: runId })).raw;
    }
    expect(state, state).toMatch(/cancel/i);
  });

  test('uninstall removes the bridge', async () => {
    const r = await mcp.call('game', { action: 'game_bridge_uninstall' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readFileSync(join(LAB, 'project.godot'), 'utf8')).not.toMatch(/MCPBridge/);
  });
});
