/**
 * The rest of the stalopxa profile that needs no running game: scene quick/detach/merge,
 * project list_projects, runtime run_tests, the validation extras, audit, self_update,
 * manage_tools and screenshot analyze/diff.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { LAB, PROBE_DIR, REPO, Mcp, findNode, godotEval, isFailure, labDirt, parseTscnNodes, readLab, resetProbe, restoreLab, clearProbe, writeLab } from './harness.js';
import { FILES, HOST, P, writeFixtures } from './fixtures.js';

const mcp = new Mcp();
beforeAll(async () => {
  resetProbe();
  writeFixtures();
  await mcp.start();
});
afterAll(async () => {
  await mcp.stop();
  clearProbe();
  restoreLab();
});
beforeEach(() => writeFixtures());
afterEach(() => {
  const dirt = labDirt();
  restoreLab();
  expect(dirt, 'lab files changed outside _mcp_probe').toEqual([]);
});

async function openScene(path: string): Promise<void> {
  const r = await mcp.call('scene', { action: 'open_scene', scene_path: path });
  expect(isFailure(r), r.raw).toBe(false);
  for (let i = 0; i < 20; i++) {
    if ((await mcp.call('godot_get_context', {})).json?.data?.scene?.path === path) return;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`editor did not open ${path}`);
}

describe('scene quick_scene, detach_instance, merge_scene', () => {
  test('quick_scene writes the scene and its script, wired together', async () => {
    const r = await mcp.call('scene', { action: 'quick_scene', scene_path: 'res://_mcp_probe/Quick.tscn', root_node_type: 'Area2D', script_path: 'res://_mcp_probe/quick.gd', script_content: 'extends Area2D\n\nconst ANSWER := 42\n' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readLab('res://_mcp_probe/quick.gd')).toBe('extends Area2D\n\nconst ANSWER := 42\n');
    const v = godotEval('var n = (load("res://_mcp_probe/Quick.tscn") as PackedScene).instantiate()\nemit([n.get_class(), n.ANSWER])\nn.free()');
    expect(v).toEqual(['Area2D', 42]);
  });

  test('detach_instance turns an instance into local nodes', async () => {
    const r = await mcp.call('scene', { action: 'detach_instance', scene_path: HOST, node_path: 'Placed' });
    expect(isFailure(r), r.raw).toBe(false);
    const nodes = parseTscnNodes(readLab(HOST));
    const placed = findNode(nodes, 'Placed');
    expect(placed?.instance, readLab(HOST)).toBeUndefined();
    expect(placed?.type).toBe('Area2D');
    expect(findNode(nodes, 'Body', 'Placed')?.type).toBe('Sprite2D');
    const v = godotEval(`var n = (load("${HOST}") as PackedScene).instantiate()\nvar p = n.get_node("Placed")\nemit([p.position.x, p.position.y, p.speed, p.collision_layer, p.scene_file_path])\nn.free()`);
    expect(v).toEqual([10, 20, 7, 4, '']);
  });

  test('merge_scene adds the nodes of theirs to ours', async () => {
    writeLab('res://_mcp_probe/Theirs.tscn', '[gd_scene format=3]\n\n[node name="Target" type="Node2D"]\n\n[node name="FromTheirs" type="Node2D" parent="."]\nposition = Vector2(3, 3)\n');
    const r = await mcp.call('scene', { action: 'merge_scene', scene_path: P.target, new_path: 'res://_mcp_probe/Theirs.tscn' });
    expect(isFailure(r), r.raw).toBe(false);
    const names = godotEval('var n = (load("' + P.target + '") as PackedScene).instantiate()\nvar out := []\nfor c in n.get_children():\n\tout.append(String(c.name))\nemit(out)\nn.free()');
    expect(names).toEqual(['A', 'Gone', 'FromTheirs']);
  });

  test('detach_instance and merge_scene refuse a scene open in the editor', async () => {
    // its own copy: the editor keeps an opened scene in a tab for the rest of the run
    const GUARDED = 'res://_mcp_probe/HostGuarded.tscn';
    const text = FILES['Host.tscn'].replace('name="Host"', 'name="HostGuarded"');
    writeLab(GUARDED, text);
    await openScene(GUARDED);
    const d = await mcp.call('scene', { action: 'detach_instance', scene_path: GUARDED, node_path: 'Placed' });
    expect(isFailure(d), d.raw).toBe(true);
    writeLab('res://_mcp_probe/Theirs.tscn', '[gd_scene format=3]\n\n[node name="HostGuarded" type="Node2D"]\n\n[node name="X" type="Node2D" parent="."]\n');
    const m = await mcp.call('scene', { action: 'merge_scene', scene_path: GUARDED, new_path: 'res://_mcp_probe/Theirs.tscn' });
    expect(isFailure(m), m.raw).toBe(true);
    expect(readLab(GUARDED)).toBe(text);
    await openScene('res://scenes/track/FinishLine.tscn');
  });
});

describe('project list_projects, runtime run_tests', () => {
  test('list_projects finds the lab', async () => {
    const r = await mcp.call('project', { action: 'list_projects', search_dir: LAB, max_depth: 1 });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.json?.projects ?? r.json?.data?.projects).toEqual([LAB]);
  });

  test('run_tests without GUT says so instead of passing', async () => {
    expect(existsSync(join(LAB, 'addons', 'gut'))).toBe(false);
    const r = await mcp.call('runtime', { action: 'run_tests' });
    expect(isFailure(r), r.raw.slice(0, 500)).toBe(true);
    expect(r.raw).toMatch(/GUT/);
  });
});

describe('validation extras', () => {
  test('analyze_error extracts the script, line and message from Godot output', async () => {
    const r = await mcp.call('validation', { action: 'analyze_error', output: "SCRIPT ERROR: Invalid call. Nonexistent function 'foo' in base 'Node'.\n   at: _ready (res://scripts/x.gd:12)" });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.json?.hasErrors).toBe(true);
    expect(r.json?.errors?.[0]?.message).toMatch(/Nonexistent function 'foo'/);
    expect(r.json?.errors?.[0]?.file).toMatch(/res:\/\/scripts\/x\.gd:12/);
  });

  test('assert checks the main scene (node_exists / property_equals / node_count)', async () => {
    const yes = await mcp.call('validation', { action: 'assert', assertion_type: 'node_exists', path: 'GameSelect/Footer/Quit' });
    expect(JSON.stringify(yes.json), yes.raw).toMatch(/"passed":true/);
    const no = await mcp.call('validation', { action: 'assert', assertion_type: 'node_exists', path: 'GameSelect/Footer/Nope' });
    expect(JSON.stringify(no.json), no.raw).toMatch(/"passed":false/);
    const prop = await mcp.call('validation', { action: 'assert', assertion_type: 'property_equals', path: 'GameSelect/Footer/Quit', property: 'text', expected: 'MENU_QUIT' });
    expect(JSON.stringify(prop.json), prop.raw).toMatch(/"passed":true/);
    const count = await mcp.call('validation', { action: 'assert', assertion_type: 'node_count', parent: 'GameSelect/Footer', count: 2 });
    expect(JSON.stringify(count.json), count.raw).toMatch(/"passed":true/);
  });

  test('stress: plain nodes do not leak', async () => {
    const r = await mcp.call('validation', { action: 'stress', node_type: 'Node2D', iterations: 200 }, 200_000);
    expect(JSON.stringify(r.json), r.raw).toMatch(/"leaked":false/);
  });

  test('validate_gdd: a GDD with every section passes, one without fails', async () => {
    const sections = ['Overview', 'Player Fantasy', 'Detailed Rules', 'Formulas', 'Edge Cases', 'Dependencies', 'Tuning Knobs', 'Acceptance Criteria'];
    writeLab('res://_mcp_probe/full_gdd.md', '# Dash\n\n' + sections.map((s) => `## ${s}\n\nspeed = base_speed * 1.5 when dashing; at most 1 dash per 0.5 s.\n`).join('\n'));
    writeLab('res://_mcp_probe/thin_gdd.md', '# Dash\n\n## Overview\n\nGo fast.\n');
    const ok = await mcp.call('validation', { action: 'validate_gdd', gdd_path: 'res://_mcp_probe/full_gdd.md' });
    expect(ok.json?.sections_missing, ok.raw.slice(0, 800)).toEqual([]);
    const thin = await mcp.call('validation', { action: 'validate_gdd', gdd_path: 'res://_mcp_probe/thin_gdd.md' });
    expect(thin.json?.passed).toBe(false);
    expect(thin.json?.sections_missing).toContain('Formulas');
  });

  test('chain_verify returns questions about the verdict', async () => {
    const r = await mcp.call('validation', { action: 'chain_verify', verdict: 'the jump feels right', context: 'played TrackA twice' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.json?.questions?.length).toBeGreaterThan(0);
    expect(r.json?.questions?.join(' ')).toContain('the jump feels right');
  });

  test('verify_delivery passes a working scene and fails one whose script does not parse', async () => {
    const ok = await mcp.call('validation', { action: 'verify_delivery', scope: 'scene', scene_path: 'scenes/track/FinishLine.tscn' });
    expect(isFailure(ok), ok.raw.slice(0, 1500)).toBe(false);
    expect(ok.json?.passed ?? ok.json?.data?.passed, ok.raw.slice(0, 1500)).toBe(true);
    writeLab('res://_mcp_probe/broken.gd', 'extends Node\n\nfunc f() -> int:\n\treturn 1 +* ]\n');
    writeLab('res://_mcp_probe/Broken.tscn', '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://_mcp_probe/broken.gd" id="1"]\n\n[node name="Broken" type="Node"]\nscript = ExtResource("1")\n');
    const bad = await mcp.call('validation', { action: 'verify_delivery', scope: 'scene', scene_path: '_mcp_probe/Broken.tscn' });
    expect(bad.json?.passed ?? bad.json?.data?.passed, bad.raw.slice(0, 1500)).toBe(false);
    expect(bad.raw).toMatch(/Parse Error/);
  });

  test('export_list_presets / export_get_preset read export_presets.cfg', async () => {
    const cfg = readLab('res://export_presets.cfg');
    const names = [...cfg.matchAll(/^\[preset\.\d+\]\s*\n\s*name="([^"]+)"/gm)].map((m) => m[1]);
    const l = await mcp.call('validation', { action: 'export_list_presets' });
    expect(isFailure(l), l.raw).toBe(false);
    for (const n of names) expect(l.raw).toContain(n);
    const g = await mcp.call('validation', { action: 'export_get_preset', preset: names[0] });
    expect(isFailure(g), g.raw).toBe(false);
    expect(g.raw).toContain('build/stalopxasine.exe');
  });

  test('export_build exports a preset to the path given', async () => {
    const preset = /^\[preset\.\d+\]\s*\n\s*name="([^"]+)"/m.exec(readLab('res://export_presets.cfg'))![1];
    const out = join(PROBE_DIR, 'export', 'game.exe');
    const keyFile = join(LAB, '.godot', 'mcp_editor.key');
    const key = readFileSync(keyFile, 'utf8');
    const r = await mcp.call('validation', { action: 'export_build', preset, output_path: out }, 300_000);
    // the export's own Godot loads the addon too: it must not touch the running editor's key
    expect(existsSync(keyFile), 'editor key deleted by the export run').toBe(true);
    expect(readFileSync(keyFile, 'utf8')).toBe(key);
    expect(isFailure(await mcp.call('godot_get_context', {}))).toBe(false);
    expect(isFailure(r), r.raw.slice(0, 1500)).toBe(false);
    expect(existsSync(out), r.raw.slice(0, 800)).toBe(true);
    expect(readFileSync(out).subarray(0, 2).toString()).toBe('MZ'); // a Windows executable
  });
});

describe('audit, self_update, manage_tools', () => {
  test('audit get_log records a write; suggest_rollback answers for it', async () => {
    const w = await mcp.call('script', { action: 'write_script', script_path: 'res://_mcp_probe/audited.gd', content: 'extends Node\n' });
    expect(isFailure(w), w.raw).toBe(false);
    const r = await mcp.call('audit', { action: 'get_log', limit: 5 });
    expect(isFailure(r), r.raw).toBe(false);
    const recent: any[] = r.json?.data?.recent ?? r.json?.data?.recentEntries ?? r.json?.data?.entries ?? [];
    const hit = recent.find((e) => JSON.stringify(e).includes('audited.gd'));
    expect(hit, r.raw.slice(0, 1500)).toBeDefined();
    const rb = await mcp.call('audit', { action: 'suggest_rollback', entry_index: hit.index });
    expect(isFailure(rb), rb.raw).toBe(false);
    expect(rb.raw).toContain('audited.gd');
  });

  test('self_update check reports this build and the lab addon version', async () => {
    const r = await mcp.call('self_update', { action: 'check' });
    expect(isFailure(r), r.raw).toBe(false);
    const version = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).version;
    expect(r.json?.data?.npm?.current).toBe(version);
    const lab = (r.json?.data?.addons ?? []).find((a: any) => a.project_path === LAB);
    expect(lab?.installed_version).toBe(version);
  });

  test('self_update update installs this build\'s addon into the project', async () => {
    // a throwaway project inside the lab (the editor skips folders with their own project.godot),
    // so the live editor's addon is never rewritten under it
    const proj = join(PROBE_DIR, 'proj');
    const addon = join(proj, 'addons', 'godot_mcp_server');
    cpSync(join(REPO, 'addons', 'godot_mcp_server'), addon, { recursive: true });
    writeLab('res://_mcp_probe/proj/project.godot', 'config_version=5\n\n[application]\n\nconfig/name="probe"\n');
    rmSync(join(addon, 'commands', 'engine_commands.gd'));
    const r = await mcp.call('self_update', { action: 'update', project_path: proj });
    expect(isFailure(r), r.raw).toBe(false);
    const want = readFileSync(join(REPO, 'addons', 'godot_mcp_server', 'commands', 'engine_commands.gd'));
    expect(createHash('sha1').update(readFileSync(join(addon, 'commands', 'engine_commands.gd'))).digest('hex'))
      .toBe(createHash('sha1').update(want).digest('hex'));
  });

  test('manage_tools list_groups / sync / migrate / deactivate / activate', async () => {
    const l = await mcp.call('manage_tools', { action: 'list_groups' });
    expect(l.json?.data?.groups?.map((g: any) => g.name)).toContain('tilemap');
    const s = await mcp.call('manage_tools', { action: 'sync' });
    expect(s.json?.data?.groups?.find((g: any) => g.name === 'editor')?.status).toBe('connected');
    const m = await mcp.call('manage_tools', { action: 'migrate' });
    expect(m.json?.data?.mapping?.scene_commit).toEqual({ tool: 'scene', action: 'commit' });
    const d = await mcp.call('manage_tools', { action: 'deactivate', groups: ['tilemap'] });
    expect(isFailure(d), d.raw).toBe(false);
    try {
      expect(await mcp.listToolNames()).not.toContain('tilemap');
      const t = await mcp.call('tilemap', { action: 'tilemap_read', scene_path: 'res://scenes/levels/TrackA.tscn', node_path: 'Ground', region: { x: 0, y: 0, w: 1, h: 1 } });
      expect(isFailure(t), t.raw).toBe(true);
    } finally {
      await mcp.call('manage_tools', { action: 'activate', groups: ['tilemap'] });
    }
    expect(await mcp.listToolNames()).toContain('tilemap');
  });
});

describe('screenshot analyze / diff', () => {
  test('analyze hands the PNG back as image content', async () => {
    const png = join(LAB, 'icon_haste.png');
    const r = await mcp.call('screenshot', { action: 'analyze', image_path: png });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.images.length).toBe(1);
    expect(Buffer.from(r.images[0].data, 'base64').equals(readFileSync(png))).toBe(true);
  });

  test('diff: an image against itself is 0, against another is not', async () => {
    const a = join(LAB, 'icon_haste.png');
    const b = join(LAB, 'icon_cart.png');
    const same = await mcp.call('screenshot', { action: 'diff', image_a: a, image_b: a });
    expect(isFailure(same), same.raw).toBe(false);
    const px = (raw: string) => Number(/diff_pixels"?:\s*(\d+)/.exec(raw)?.[1]);
    expect(px(same.raw), same.raw).toBe(0);
    const other = await mcp.call('screenshot', { action: 'diff', image_a: a, image_b: b });
    expect(isFailure(other), other.raw).toBe(false);
    expect(px(other.raw), other.raw).toBeGreaterThan(1000);
  });
});
