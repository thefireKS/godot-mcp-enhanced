/**
 * Read-side actions of the stalopxa profile not covered elsewhere: each checked against the
 * file on disk or the engine.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAB, Mcp, godotEval, godotPath, isFailure, labDirt, readLab, resetProbe, restoreLab, clearProbe, writeLab } from './harness.js';
import { spawnSync } from 'node:child_process';

const mcp = new Mcp();
beforeAll(async () => {
  resetProbe();
  await mcp.start();
});
afterAll(async () => {
  await mcp.stop();
  clearProbe();
  restoreLab();
});
afterEach(() => {
  const dirt = labDirt();
  restoreLab();
  expect(dirt, 'lab files changed outside _mcp_probe').toEqual([]);
});

/** Records of a CSV text (quoted fields may span lines). */
function csvRecords(text: string): number {
  let n = 0, quoted = false, any = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (ch === '\n' && !quoted) { if (any) n++; any = false; continue; }
    if (ch !== '\r') any = true;
  }
  return any ? n + 1 : n;
}

async function openScene(path: string): Promise<void> {
  const r = await mcp.call('scene', { action: 'open_scene', scene_path: path });
  expect(isFailure(r), r.raw).toBe(false);
  for (let i = 0; i < 20; i++) {
    if ((await mcp.call('godot_get_context', {})).json?.data?.scene?.path === path) return;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`editor did not open ${path}`);
}

describe('project, script, runtime readers', () => {
  test('list_files lists the files of a directory', async () => {
    const r = await mcp.call('project', { action: 'list_files', subdirectory: 'scenes/track', extensions: ['.tscn'] });
    expect(isFailure(r), r.raw).toBe(false);
    for (const f of ['FinishLine.tscn', 'StartLine.tscn', 'KillZone.tscn', 'ExitZone.tscn']) expect(r.raw).toContain(f);
    expect(r.raw).not.toMatch(/\.gd\b/);
  });

  test('read_script returns the file as it is on disk', async () => {
    const r = await mcp.call('script', { action: 'read_script', script_path: 'res://scripts/track/FinishLine.gd' });
    expect(isFailure(r), r.raw).toBe(false);
    const disk = readLab('res://scripts/track/FinishLine.gd');
    const body = disk.split('\n').filter((l) => l.trim()).slice(0, 8);
    for (const line of body) expect(r.raw).toContain(line);
  });

  test('get_godot_version is the engine the run uses', async () => {
    const r = await mcp.call('runtime', { action: 'get_godot_version' });
    expect(isFailure(r), r.raw).toBe(false);
    const v = spawnSync(godotPath(), ['--version'], { encoding: 'utf8' }).stdout.trim(); // e.g. 4.6.2.stable.official.71f33493
    expect(r.raw).toContain(v.split('.').slice(0, 3).join('.'));
  });
});

describe('uid, translation, ui readers', () => {
  test('uid_get returns the uid of a scene (header) and of a script (.uid file)', async () => {
    const r = await mcp.call('uid', { action: 'uid_get', paths: ['res://scenes/levels/TrackA.tscn', 'res://scripts/track/FinishLine.gd'] });
    expect(isFailure(r), r.raw).toBe(false);
    const sceneUid = /uid="(uid:\/\/[a-z0-9]+)"/.exec(readLab('res://scenes/levels/TrackA.tscn').split('\n')[0])![1];
    const scriptUid = readLab('res://scripts/track/FinishLine.gd.uid').trim();
    expect(r.raw).toContain(sceneUid);
    expect(r.raw).toContain(scriptUid);
  });

  test('translation_read returns the keys and languages of ui.csv', async () => {
    const r = await mcp.call('translation', { action: 'translation_read', path: 'res://localization/ui.csv', limit: 500 });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.json?.data?.entry_count, r.raw.slice(0, 300)).toBe(csvRecords(readLab('res://localization/ui.csv')) - 1);
    expect(r.json?.data?.entries?.MENU_QUIT).toEqual({ en: 'Quit', ru: 'Выход' });
  });

  test('ui_get_layout reads anchors/offsets of a Control as saved', async () => {
    await openScene('res://scenes/ui/GameSelect.tscn');
    const r = await mcp.call('ui', { action: 'ui_get_layout', scene_path: 'res://scenes/ui/GameSelect.tscn', node_path: 'Footer' });
    expect(isFailure(r), r.raw).toBe(false);
    const j = JSON.stringify(r.json ?? r.raw);
    expect(j, r.raw.slice(0, 800)).toMatch(/offset_top"?:\s*-34/);
    expect(j).toMatch(/offset_bottom"?:\s*-12/);
    expect(j).toMatch(/anchor_top"?:\s*1/);
  });
});

describe('analysis, engine', () => {
  test('signal_map lists the [connection]s of a scene', async () => {
    const r = await mcp.call('analysis', { action: 'signal_map', scene: 'scenes/ui/GameSelect' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toContain('_on_settings_pressed');
    expect(r.raw).toContain('_on_quit_pressed');
  });

  test('engine search finds TileMapLayer', async () => {
    const r = await mcp.call('engine', { action: 'search', query: 'tilemap' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toContain('"TileMapLayer"');
  });

  test('engine get_inheritance matches ClassDB', async () => {
    const r = await mcp.call('engine', { action: 'get_inheritance', class: 'TileMapLayer' });
    expect(isFailure(r), r.raw).toBe(false);
    const chain = godotEval(`var c := "TileMapLayer"
var out := [c]
while ClassDB.get_parent_class(c) != "":
\tc = ClassDB.get_parent_class(c)
\tout.append(c)
emit(out)`) as string[];
    const got: string[] = r.json?.data?.chain ?? r.json?.result?.chain ?? r.json?.chain;
    expect(got, r.raw).toEqual(chain);
  });

  test('engine call_method calls a method on the edited scene', async () => {
    await openScene('res://scenes/track/FinishLine.tscn');
    const r = await mcp.call('engine', { action: 'call_method', node_path: 'Gate', method: 'get_position', args: [] });
    expect(isFailure(r), r.raw).toBe(false);
    // FinishLine.tscn: [node name="Gate"] position = Vector2(0, -1)
    expect(JSON.stringify(r.json ?? r.raw)).toMatch(/"?x"?:\s*0\b[\s\S]*"?y"?:\s*-1\b|Vector2\(0, -1\)|\[0,\s*-1\]/);
  });
});

describe('validation', () => {
  const BAD = 'res://_mcp_probe/broken.gd';
  const GOOD = 'res://_mcp_probe/fine.gd';

  test('validate_scripts reports a parse error and passes a good script', async () => {
    writeLab(BAD, 'extends Node\n\nfunc f() -> int:\n\treturn 1 +* ]\n');
    writeLab(GOOD, 'extends Node\n\nfunc f() -> int:\n\treturn 1\n');
    const bad = await mcp.call('validation', { action: 'validate_scripts', scripts: ['_mcp_probe/broken.gd'] });
    expect(bad.raw, bad.raw).toMatch(/broken\.gd/);
    expect(bad.raw).toMatch(/Parse Error|Expected expression/);
    const good = await mcp.call('validation', { action: 'validate_scripts', scripts: ['_mcp_probe/fine.gd'] });
    expect(isFailure(good), good.raw).toBe(false);
    expect(good.raw).not.toMatch(/Parse Error/);
  });

  test('run_and_verify passes a working scene and reports a runtime error', async () => {
    const ok = await mcp.call('validation', { action: 'run_and_verify', scene: 'res://scenes/track/FinishLine.tscn', timeout: 8 });
    expect(isFailure(ok), ok.raw).toBe(false);
    expect(ok.json?.hasErrors ?? ok.json?.data?.hasErrors, ok.raw.slice(0, 1500)).toBe(false);
    writeLab('res://_mcp_probe/crash.gd', 'extends Node\n\nfunc _ready() -> void:\n\tvar n: Node = null\n\tn.get_name()\n');
    writeLab('res://_mcp_probe/Crash.tscn', '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://_mcp_probe/crash.gd" id="1"]\n\n[node name="Crash" type="Node"]\nscript = ExtResource("1")\n');
    const bad = await mcp.call('validation', { action: 'run_and_verify', scene: 'res://_mcp_probe/Crash.tscn', timeout: 8 });
    expect(bad.json?.hasErrors ?? bad.json?.data?.hasErrors, bad.raw.slice(0, 1500)).toBe(true);
    expect(bad.raw).toMatch(/crash\.gd:5/);
  });
});

describe('debug breakpoints (editor)', () => {
  const SCRIPT = 'res://scripts/track/FinishLine.gd';
  const lines = (r: { json: any }) => (r.json?.breakpoints ?? r.json?.result?.breakpoints ?? [])
    .filter((b: any) => b.path === SCRIPT).flatMap((b: any) => b.lines as number[]);

  test('set / list / clear a breakpoint; the script file is untouched', async () => {
    const before = readLab(SCRIPT);
    const s = await mcp.call('debug', { action: 'set_breakpoint', path: SCRIPT, line: 5 });
    expect(isFailure(s), s.raw).toBe(false);
    const l = await mcp.call('debug', { action: 'list_breakpoints', path: SCRIPT });
    expect(isFailure(l), l.raw).toBe(false);
    expect(lines(l), l.raw).toContain(5);
    const c = await mcp.call('debug', { action: 'clear_breakpoint', path: SCRIPT, line: 5 });
    expect(isFailure(c), c.raw).toBe(false);
    const l2 = await mcp.call('debug', { action: 'list_breakpoints', path: SCRIPT });
    expect(lines(l2), l2.raw).not.toContain(5);
    expect(readLab(SCRIPT)).toBe(before);
  });
});
