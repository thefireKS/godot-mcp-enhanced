/**
 * Read-side commands: uid (test 8), engine class_info (test 11), error text (test 12),
 * and the guards read_scene / inspect_node / open_scene / tilemap_read / analysis /
 * validate_project / screenshot capture.
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { LAB, Mcp, godotEval, isFailure, labDirt, resetProbe, restoreLab, clearProbe, PROBE_DIR } from './harness.js';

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

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === '.godot' || e === '.git' || e === '_mcp_probe') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/** Every uid the project defines: .uid files, [gd_scene/gd_resource uid=…] headers, .import uid=. */
function projectUids(): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of walk(LAB)) {
    const rel = 'res://' + relative(LAB, f);
    if (f.endsWith('.uid')) {
      m.set(readFileSync(f, 'utf8').trim(), rel.slice(0, -4));
    } else if (f.endsWith('.tscn') || f.endsWith('.tres')) {
      const head = readFileSync(f, 'utf8').slice(0, 300).split('\n')[0];
      const u = /uid="(uid:\/\/[a-z0-9]+)"/.exec(head)?.[1];
      if (u) m.set(u, rel);
    } else if (f.endsWith('.import')) {
      const u = /^uid="(uid:\/\/[a-z0-9]+)"/m.exec(readFileSync(f, 'utf8'))?.[1];
      if (u) m.set(u, rel.slice(0, -7));
    }
  }
  return m;
}

/** uid tools answer outputs [{key, value: JSON string}]: the parsed value of one key. */
function uidOutput(r: import('./harness.js').CallResult, key: string) {
  const outs: { key: string; value: unknown }[] = r.json?.data?.outputs ?? r.json?.outputs ?? [];
  const o = outs.find((x) => x.key === key);
  if (o) return typeof o.value === 'string' ? JSON.parse(o.value) : o.value;
  const d = r.json?.data?.[key] ?? r.json?.[key] ?? r.json?.data;
  return typeof d === 'string' ? JSON.parse(d) : d;
}

describe('8. uid knows scene/resource headers and .import files', () => {
  test('uid_scan reports no false "missing"', async () => {
    const r = await mcp.call('uid', { action: 'uid_scan', limit: 500 });
    expect(isFailure(r), r.raw).toBe(false);
    const scan = uidOutput(r, 'scan');
    expect(scan?.total_resources, r.raw.slice(0, 600)).toBeGreaterThan(100);
    const missing: string[] = (scan.missing ?? []).map((x: string | { path: string }) => (typeof x === 'string' ? x : x.path));
    const uids = projectUids();
    const known = new Set(uids.values());
    console.info(`[uid_scan] resources=${scan.total_resources} missing=${scan.missing_count} orphans=${scan.orphan_count}`);
    const falseMissing = missing.filter((p) => known.has(p.startsWith('res://') ? p : 'res://' + p));
    expect(falseMissing.slice(0, 20), `${falseMissing.length} false missing`).toEqual([]);
  });

  test('uid_check_refs reports no false "dangling"', async () => {
    const r = await mcp.call('uid', { action: 'uid_check_refs', limit: 500 });
    expect(isFailure(r), r.raw).toBe(false);
    const refs = uidOutput(r, 'refs');
    expect(refs?.total_refs, r.raw.slice(0, 600)).toBeGreaterThan(100);
    const dangling: (string | { uid: string })[] = refs.dangling ?? [];
    const uids = projectUids();
    console.info(`[uid_check_refs] refs=${refs.total_refs} known=${refs.known_uids} dangling=${refs.dangling_count}`);
    const falseDangling = dangling.filter((d) => uids.has(typeof d === 'string' ? d : d.uid));
    expect(falseDangling.slice(0, 20), `${falseDangling.length} false dangling of ${dangling.length}`).toEqual([]);
  });
});

describe('11. engine class_info', () => {
  test('a class_name script class is described', async () => {
    const r = await mcp.call('engine', { action: 'class_info', class: 'FinishLine' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/FinishLine/);
    expect(r.raw).toMatch(/Area2D/);
  });

  test('return types are real types, not NIL', async () => {
    const r = await mcp.call('engine', { action: 'class_info', class: 'Node2D' });
    expect(isFailure(r), r.raw).toBe(false);
    const methods: { name: string }[] = r.json?.data?.methods ?? r.json?.result?.methods ?? r.json?.methods ?? [];
    const gp = methods.find((m) => m.name === 'get_position');
    expect(gp, r.raw.slice(0, 500)).toBeDefined();
    expect(JSON.stringify(gp)).toMatch(/Vector2/);
    expect(JSON.stringify(gp)).not.toMatch(/NIL/);
  });
});

describe('12. errors reach the client as text', () => {
  test('a missing node in the open scene names the node', async () => {
    const o = await mcp.call('scene', { action: 'open_scene', scene_path: 'res://scenes/ui/GameSelect.tscn' });
    expect(isFailure(o), o.raw).toBe(false);
    for (let i = 0; i < 20; i++) {
      if ((await mcp.call('godot_get_context', {})).json?.data?.scene?.path === 'res://scenes/ui/GameSelect.tscn') break;
      await new Promise((res) => setTimeout(res, 250));
    }
    const r = await mcp.call('scene', { action: 'edit_node', scene_path: 'res://scenes/ui/GameSelect.tscn', node_path: 'NoSuchNode_xyz', properties: { visible: false } });
    expect(isFailure(r)).toBe(true);
    expect(r.raw).not.toMatch(/Internal error/);
    expect(r.raw).toMatch(/NoSuchNode_xyz/);
  });

  test('a missing scene file is an error that names the file', async () => {
    const r = await mcp.call('scene', { action: 'read_scene', scene_path: 'res://_mcp_probe/missing_scene_abc.tscn' });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/missing_scene_abc/);
  });

  test('a thrown error in a tool carries its reason', async () => {
    // reading a directory as a scene throws EISDIR inside the tool
    const r = await mcp.call('scene', { action: 'read_scene', scene_path: 'res://_mcp_probe' });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/EISDIR/);
    expect(r.raw).not.toMatch(/\/Users\/[^/~]+\//);
  });
});

describe('guards: readers', () => {
  const TRACK = 'res://scenes/levels/TrackA.tscn';

  test('read_scene lists TrackA layers', async () => {
    const r = await mcp.call('scene', { action: 'read_scene', scene_path: join(LAB, 'scenes/levels/TrackA.tscn') });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toContain('"Ground"');
    expect(r.raw).toContain('TileMapLayer');
  });

  test('inspect_node reads a node property', async () => {
    const r = await mcp.call('scene', { action: 'inspect_node', scene_path: TRACK, node_path: 'Ground' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/TileMapLayer/);
  });

  test('open_scene switches the editor', async () => {
    const r = await mcp.call('scene', { action: 'open_scene', scene_path: 'res://scenes/track/FinishLine.tscn' });
    expect(isFailure(r), r.raw).toBe(false);
    let path = '';
    for (let i = 0; i < 20 && path !== 'res://scenes/track/FinishLine.tscn'; i++) {
      path = (await mcp.call('godot_get_context', {})).json?.data?.scene?.path;
      await new Promise((res) => setTimeout(res, 250));
    }
    expect(path).toBe('res://scenes/track/FinishLine.tscn');
  });

  test('tilemap_read matches the engine', async () => {
    const r = await mcp.call('tilemap', { action: 'tilemap_read', scene_path: TRACK, node_path: 'Ground', region: { x: 0, y: 0, w: 40, h: 40 } });
    expect(isFailure(r), r.raw).toBe(false);
    const truth = godotEval(`var root = (load("${TRACK}") as PackedScene).instantiate()
var l: TileMapLayer = root.get_node("Ground")
var n := 0
for c in l.get_used_cells():
\tif c.x >= 0 and c.x < 40 and c.y >= 0 and c.y < 40:
\t\tn += 1
emit(n)
root.free()`) as number;
    const data = r.json?.data ?? r.json;
    const cellsArr: unknown[] = data?.cells ?? data?.result?.cells ?? [];
    expect(truth).toBeGreaterThan(0);
    expect(cellsArr.length, r.raw.slice(0, 400)).toBe(truth);
  });

  test('tilemap_copy returns the region\'s cells as a pattern, matching the engine', async () => {
    const r = await mcp.call('tilemap', { action: 'tilemap_copy', scene_path: TRACK, node_path: 'Ground', source_region: { x: 0, y: 0, w: 20, h: 20 } });
    expect(isFailure(r), r.raw).toBe(false);
    const truth = godotEval(`var root = (load("${TRACK}") as PackedScene).instantiate()
var l: TileMapLayer = root.get_node("Ground")
var out := []
for c in l.get_used_cells():
\tif c.x >= 0 and c.x < 20 and c.y >= 0 and c.y < 20:
\t\tvar a := l.get_cell_atlas_coords(c)
\t\tout.append([c.x, c.y, l.get_cell_source_id(c), a.x, a.y])
out.sort()
emit(out)
root.free()`) as number[][];
    const data = r.json?.data ?? r.json;
    const cells: {coords: number[]; source_id: number; atlas_coords: number[]}[] = data?.pattern?.cells ?? data?.cells ?? data?.result?.pattern?.cells ?? [];
    const got = cells.map((c) => [c.coords[0], c.coords[1], c.source_id, c.atlas_coords[0], c.atlas_coords[1]])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    expect(truth.length).toBeGreaterThan(0);
    // pattern coords are relative to the region origin (0,0 here)
    expect(got, r.raw.slice(0, 400)).toEqual(truth.sort((a, b) => a[0] - b[0] || a[1] - b[1]));
  });

  test('analysis runs on a game script', async () => {
    const r = await mcp.call('analysis', { action: 'impact_check', script_path: 'res://scripts/track/FinishLine.gd' });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toMatch(/FinishLine\.tscn/);
  });

  test('validate_project sweeps the project', async () => {
    const r = await mcp.call('validation', { action: 'validate_project' });
    expect(isFailure(r), r.raw).toBe(false);
  });

  test('screenshot capture renders a scene', async () => {
    const out = join(PROBE_DIR, `shot_${Date.now()}.png`);
    const r = await mcp.call('screenshot', { action: 'capture', scene: 'res://scenes/track/FinishLine.tscn', output_path: out });
    expect(isFailure(r), r.raw).toBe(false);
    expect(existsSync(out), r.raw).toBe(true);
    const png = readFileSync(out);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    rmSync(out, { force: true });
  });
});
