/**
 * scene commit with tiles (test 2), edit_script rollback (test 3), and the guards
 * write_script / execute_gdscript.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { LAB, Mcp, godotEval, isFailure, labDirt, readLab, resetProbe, restoreLab, clearProbe, writeLab } from './harness.js';
import { TILES, writeFixtures } from './fixtures.js';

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

function cells(scene: string, layer: string): Record<string, [number, number, number]> {
  return godotEval(`var root = (load("${scene}") as PackedScene).instantiate()
var l: TileMapLayer = root.get_node("${layer}")
var out := {}
for c in l.get_used_cells():
\tvar a := l.get_cell_atlas_coords(c)
\tout["%d,%d" % [c.x, c.y]] = [l.get_cell_source_id(c), a.x, a.y]
emit(out)
root.free()`) as Record<string, [number, number, number]>;
}

describe('2. scene commit persists tiles', () => {
  test('tile_set + tile_fill with save:true land in the file', async () => {
    const r = await mcp.call('scene', {
      action: 'commit', scene_path: TILES, save: true,
      operations: [
        { op: 'tile_set', node_path: 'Ground', coords: { x: 3, y: 4 }, source_id: 0, atlas: { x: 0, y: 4 } },
        { op: 'tile_fill', node_path: 'Ground', region: { x: 0, y: 0, w: 2, h: 2 }, source_id: 0, atlas: { x: 1, y: 4 } },
      ],
    });
    expect(isFailure(r), r.raw).toBe(false);
    const got = cells(TILES, 'Ground');
    expect(got).toEqual({
      '3,4': [0, 0, 4],
      '0,0': [0, 1, 4], '1,0': [0, 1, 4], '0,1': [0, 1, 4], '1,1': [0, 1, 4],
    });
  });

  test('node_add accepts TileMapLayer', async () => {
    const r = await mcp.call('scene', {
      action: 'commit', scene_path: TILES, save: true,
      operations: [
        { op: 'node_add', parent: '.', name: 'Deco', type: 'TileMapLayer' },
        { op: 'tileset_assign', node_path: 'Deco', tileset_path: 'res://resources/tilesets/ground_tileset.tres' },
        { op: 'tile_set', node_path: 'Deco', coords: { x: 1, y: 1 }, source_id: 0, atlas: { x: 0, y: 4 } },
      ],
    });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readLab(TILES)).toMatch(/\[node name="Deco" type="TileMapLayer"/);
    expect(cells(TILES, 'Deco')).toEqual({ '1,1': [0, 0, 4] });
  });

  test('an executor failure is visible in the answer', async () => {
    const r = await mcp.call('scene', {
      action: 'commit', scene_path: 'res://_mcp_probe/NoSuchScene.tscn', save: true,
      operations: [{ op: 'tile_set', node_path: 'Ground', coords: { x: 0, y: 0 }, source_id: 0, atlas: { x: 0, y: 4 } }],
    });
    expect(isFailure(r)).toBe(true);
    expect(r.raw).toMatch(/NoSuchScene|not found|load/i);
  });
});

describe('3. edit_script with a parse error', () => {
  const FILE = 'res://_mcp_probe/edited.gd';
  const GOOD = 'extends Node\n\nfunc value() -> int:\n\treturn 1\n';
  test('rolls the file back and answers with an error', async () => {
    writeLab(FILE, GOOD);
    const r = await mcp.call('script', {
      action: 'edit_script', script_path: FILE,
      search_and_replace: { search: '\treturn 1', replace: '\treturn 1 +* ]' },
    });
    expect(isFailure(r), r.raw).toBe(true);
    expect(readLab(FILE)).toBe(GOOD);
  });

  test('a correct edit is written (guard)', async () => {
    writeLab(FILE, GOOD);
    const r = await mcp.call('script', {
      action: 'edit_script', script_path: FILE,
      search_and_replace: { search: '\treturn 1', replace: '\treturn 2' },
    });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readLab(FILE)).toBe(GOOD.replace('return 1', 'return 2'));
  });
});

describe('guards: write_script, execute_gdscript', () => {
  test('write_script writes the file', async () => {
    const FILE = 'res://_mcp_probe/written.gd';
    const body = 'extends Node\n\nconst ANSWER := 42\n';
    const r = await mcp.call('script', { action: 'write_script', script_path: FILE, content: body });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readLab(FILE)).toBe(body);
    const v = godotEval(`emit(load("${FILE}").ANSWER)`);
    expect(v).toBe(42);
  });

  test('execute_gdscript runs in the project with autoloads', async () => {
    const r = await mcp.call('script', {
      action: 'execute_gdscript',
      code: 'print("MCPPROBE:" + str(Engine.get_main_loop().root.has_node("RunManager")))\n_mcp_done()',
    });
    expect(isFailure(r), r.raw).toBe(false);
    expect(r.raw).toContain('MCPPROBE:true');
    expect(existsSync(join(LAB, '_mcp_probe'))).toBe(true);
  });
});
