/**
 * Scene writes with the editor connected (tests 1, 4, 5, 6).
 * The editor has res://_mcp_probe/Open.tscn open; writes name another scene_path.
 */
import { Mcp, findNode, isFailure, labDirt, parseTscnNodes, readLab, resetProbe, restoreLab, clearProbe } from './harness.js';
import { DATA, HOST, ENTITY, ENTITY_SCRIPT, P, TOOLED, writeFixtures, FILES } from './fixtures.js';

const mcp = new Mcp();

async function editedScene(): Promise<{ path: string; nodeCount: number }> {
  const r = await mcp.call('godot_get_context', {});
  const s = r.json?.data?.scene;
  return { path: s?.path, nodeCount: s?.nodeCount };
}

async function openProbe(path = P.open): Promise<void> {
  const r = await mcp.call('scene', { action: 'open_scene', scene_path: path });
  expect(isFailure(r), r.raw).toBe(false);
  for (let i = 0; i < 20; i++) {
    if ((await editedScene()).path === path) return;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`editor did not switch to ${path}`);
}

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

beforeEach(async () => {
  writeFixtures();
  await openProbe();
});

afterEach(() => {
  const dirt = labDirt();
  restoreLab();
  expect(dirt, 'lab files changed outside _mcp_probe').toEqual([]);
});

describe('1. scene writes go to scene_path, not the scene open in the editor', () => {
  test('add_node', async () => {
    const before = await editedScene();
    const r = await mcp.call('scene', {
      action: 'add_node', scene_path: P.target,
      parent_node_path: '.', node_type: 'Node2D', node_name: 'Added',
    });
    expect(isFailure(r), r.raw).toBe(false);
    expect(findNode(parseTscnNodes(readLab(P.target)), 'Added'), readLab(P.target)).toBeDefined();
    expect(readLab(P.open)).toBe(FILES['Open.tscn']);
    expect(await editedScene()).toEqual(before);
  });

  test('edit_node', async () => {
    const before = await editedScene();
    const r = await mcp.call('scene', {
      action: 'edit_node', scene_path: P.target, node_path: 'A', properties: { visible: false },
    });
    expect(isFailure(r), r.raw).toBe(false);
    expect(findNode(parseTscnNodes(readLab(P.target)), 'A')?.props.visible).toBe('false');
    expect(readLab(P.open)).toBe(FILES['Open.tscn']);
    expect(await editedScene()).toEqual(before);
  });

  test('remove_node', async () => {
    const before = await editedScene();
    const r = await mcp.call('scene', { action: 'remove_node', scene_path: P.target, node_path: 'Gone' });
    expect(isFailure(r), r.raw).toBe(false);
    const nodes = parseTscnNodes(readLab(P.target));
    expect(findNode(nodes, 'Gone')).toBeUndefined();
    expect(findNode(nodes, 'A')).toBeDefined();
    expect(readLab(P.open)).toBe(FILES['Open.tscn']);
    expect(await editedScene()).toEqual(before);
  });

  test('batch_add_nodes', async () => {
    const before = await editedScene();
    const r = await mcp.call('scene', {
      action: 'batch_add_nodes', scene_path: P.target,
      nodes: [
        { node_type: 'Node2D', node_name: 'B1' },
        { node_type: 'Sprite2D', node_name: 'B2', parent_node_path: 'A' },
      ],
    });
    expect(isFailure(r), r.raw).toBe(false);
    const nodes = parseTscnNodes(readLab(P.target));
    expect(findNode(nodes, 'B1', '.')).toBeDefined();
    expect(findNode(nodes, 'B2', 'A')).toBeDefined();
    expect(readLab(P.open)).toBe(FILES['Open.tscn']);
    expect(await editedScene()).toEqual(before);
  });

  test('instance_scene', async () => {
    const before = await editedScene();
    const r = await mcp.call('scene', {
      action: 'instance_scene', scene_path: P.target, instance_path: ENTITY, node_name: 'Ent',
    });
    expect(isFailure(r), r.raw).toBe(false);
    const ent = findNode(parseTscnNodes(readLab(P.target)), 'Ent');
    expect(ent?.instance, readLab(P.target)).toBeDefined();
    expect(readLab(P.open)).toBe(FILES['Open.tscn']);
    expect(await editedScene()).toEqual(before);
  });

  test('save_scene of another scene does not save the open one', async () => {
    // an unsaved edit in the open scene
    const e = await mcp.call('scene', { action: 'add_node', scene_path: P.open, node_type: 'Node2D', node_name: 'Unsaved' });
    expect(isFailure(e), e.raw).toBe(false);
    const r = await mcp.call('scene', { action: 'save_scene', scene_path: P.target });
    expect(isFailure(r), r.raw).toBe(false);
    expect(readLab(P.open)).toBe(FILES['Open.tscn']);
    // the target is still a valid scene with its nodes
    expect(findNode(parseTscnNodes(readLab(P.target)), 'A')).toBeDefined();
  });

  test('a scene open in another editor tab is refused, not overwritten on disk', async () => {
    await openProbe(P.target);
    await openProbe(P.open); // Target stays open in a background tab
    const r = await mcp.call('scene', { action: 'add_node', scene_path: P.target, node_type: 'Node2D', node_name: 'X' });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/open/i);
    expect(readLab(P.target)).toBe(FILES['Target.tscn']);
  });

  test('writes to the open scene still go to the editor and persist on save_scene', async () => {
    const r = await mcp.call('scene', { action: 'add_node', scene_path: P.open, node_type: 'Node2D', node_name: 'Live' });
    expect(isFailure(r), r.raw).toBe(false);
    expect((await editedScene()).nodeCount).toBe(3);
    const s = await mcp.call('scene', { action: 'save_scene', scene_path: P.open });
    expect(isFailure(s), s.raw).toBe(false);
    expect(findNode(parseTscnNodes(readLab(P.open)), 'Live')).toBeDefined();
  });
});

describe('4. position {x, y} is saved', () => {
  test('add_node into another scene', async () => {
    const r = await mcp.call('scene', {
      action: 'add_node', scene_path: P.target, node_type: 'Node2D', node_name: 'P', properties: { position: { x: 12, y: 34 } },
    });
    expect(isFailure(r), r.raw).toBe(false);
    expect(findNode(parseTscnNodes(readLab(P.target)), 'P')?.props.position).toBe('Vector2(12, 34)');
  });

  test('edit_node in another scene', async () => {
    const r = await mcp.call('scene', { action: 'edit_node', scene_path: P.target, node_path: 'A', properties: { position: { x: 7, y: 8 } } });
    expect(isFailure(r), r.raw).toBe(false);
    expect(findNode(parseTscnNodes(readLab(P.target)), 'A')?.props.position).toBe('Vector2(7, 8)');
  });

  test('add_node + edit_node in the open scene, then save_scene', async () => {
    const a = await mcp.call('scene', { action: 'add_node', scene_path: P.open, node_type: 'Node2D', node_name: 'P', properties: { position: { x: 3, y: 4 } } });
    expect(isFailure(a), a.raw).toBe(false);
    const e = await mcp.call('scene', { action: 'edit_node', scene_path: P.open, node_path: 'Keep', properties: { position: { x: 9, y: 10 } } });
    expect(isFailure(e), e.raw).toBe(false);
    const s = await mcp.call('scene', { action: 'save_scene', scene_path: P.open });
    expect(isFailure(s), s.raw).toBe(false);
    const nodes = parseTscnNodes(readLab(P.open));
    expect(findNode(nodes, 'P')?.props.position).toBe('Vector2(3, 4)');
    expect(findNode(nodes, 'Keep')?.props.position).toBe('Vector2(9, 10)');
  });

  test('a value that cannot be applied is reported, not counted as updated', async () => {
    const e = await mcp.call('scene', { action: 'edit_node', scene_path: P.open, node_path: 'Keep', properties: { position: 'nonsense' } });
    expect(JSON.stringify(e.json ?? e.raw)).toMatch(/position/);
    expect(e.json?.data?.updated ?? e.json?.updated ?? 0).toBe(0);
  });
});

describe('5. instance_scene keeps the instance clean', () => {
  async function check(host: string): Promise<void> {
    const r = await mcp.call('scene', {
      action: 'instance_scene', scene_path: host, instance_path: ENTITY, node_name: 'Ent', properties: { position: { x: 40, y: 50 } },
    });
    expect(isFailure(r), r.raw).toBe(false);
    if (host === P.open) {
      const s = await mcp.call('scene', { action: 'save_scene', scene_path: P.open });
      expect(isFailure(s), s.raw).toBe(false);
    }
    const text = readLab(host);
    const ent = findNode(parseTscnNodes(text), 'Ent');
    expect(ent?.instance, text).toBeDefined();
    expect(ent?.props.position, text).toBe('Vector2(40, 50)');
    for (const k of ['script', 'collision_layer', 'collision_mask', 'speed']) expect(ent?.props[k], `${k} override in\n${text}`).toBeUndefined();
    expect(text).not.toContain(ENTITY_SCRIPT);
    expect(findNode(parseTscnNodes(text), 'Body'), 'instance children must not be copied').toBeUndefined();
  }
  test('into the open scene', () => check(P.open));
  test('into another scene', () => check(P.target));
  test('editing a scene on disk leaves its instances as they were', async () => {
    const r = await mcp.call('scene', { action: 'edit_node', scene_path: HOST, node_path: 'A', properties: { visible: false } });
    expect(isFailure(r), r.raw).toBe(false);
    const placed = findNode(parseTscnNodes(readLab(HOST)), 'Placed');
    expect(placed?.instance, readLab(HOST)).toBeDefined();
    expect(placed?.props, readLab(HOST)).toEqual({ position: 'Vector2(10, 20)' });
    expect(findNode(parseTscnNodes(readLab(HOST)), 'Body')).toBeUndefined();
  });
});

// Godot 4.8 首次保存可能重排外部资源及节点属性，补齐缺少的 unique_id。
// 保持节点顺序和已有 ID，逐块比较属性，避免把值移动到其他节点也判为通过。
function sections(text: string): string[] {
  const blocks = text.trimEnd().split(/\n\n(?=\[)/);
  const external = blocks.filter(b => b.startsWith('[ext_resource ')).flatMap(b => b.split('\n')).sort();
  const rest = blocks.filter(b => !b.startsWith('[ext_resource '));
  return [...external, ...rest.map(b => {
    if (!b.startsWith('[node ')) return b;
    const [header, ...props] = b.split(/\n(?=[^\s]+ = )/);
    return [header, ...props.sort()].join('\n');
  })];
}

describe('6. save_scene writes only its own scene', () => {
  test('saving a real level touched in the editor changes only that file', async () => {
    const LEVEL = 'res://scenes/levels/TrackA.tscn';
    const before = sections(readLab(LEVEL));
    await openProbe(LEVEL);
    const first = await mcp.call('scene', { action: 'save_scene', scene_path: LEVEL });
    expect(isFailure(first), first.raw).toBe(false);
    const baseline = readLab(LEVEL);
    const after = sections(baseline).map((b, i) => {
      if (!b.startsWith('[node ') || before[i]?.includes(' unique_id=')) return b;
      return b.replace(/ unique_id=-?\d+/, '');
    });
    expect(after).toEqual(before);
    const e = await mcp.call('scene', { action: 'add_node', scene_path: LEVEL, node_type: 'Node2D', node_name: 'McpProbeMarker' });
    expect(isFailure(e), e.raw).toBe(false);
    const s = await mcp.call('scene', { action: 'save_scene', scene_path: LEVEL });
    expect(isFailure(s), s.raw).toBe(false);
    const dirt = labDirt();
    expect(dirt.filter((l) => !l.endsWith('scenes/levels/TrackA.tscn')), 'other files written by save_scene').toEqual([]);
    // 再次保存时已完成格式规范化，除新节点外必须逐字节不变。
    const saved = readLab(LEVEL);
    expect(saved.startsWith(baseline)).toBe(true);
    expect(saved.slice(baseline.length).trim()).toMatch(/^\[node name="McpProbeMarker" type="Node2D" parent="\." unique_id=-?\d+\]$/);
    restoreLab();
    await openProbe(P.open); // TrackA reverted on disk; drop it from the editor
  });

  test('a resource the editor holds changed is not written by save_scene', async () => {
    await openProbe(TOOLED); // its @tool script sets Data.tres value = 42 in the editor's memory
    const e = await mcp.call('scene', { action: 'add_node', scene_path: TOOLED, node_type: 'Node2D', node_name: 'Mark' });
    expect(isFailure(e), e.raw).toBe(false);
    const s = await mcp.call('scene', { action: 'save_scene', scene_path: TOOLED });
    expect(isFailure(s), s.raw).toBe(false);
    expect(readLab(TOOLED)).toContain('Mark');
    expect(readLab(DATA)).toBe(FILES['Data.tres']);
  });
});

describe('scene: create_scene, load_sprite, set_instance_property', () => {
  const CREATED = 'res://_mcp_probe/Created.tscn';
  const TEXTURE = 'res://assets/sprites/map/finish_gate.tres';

  test('create_scene writes a loadable scene with the given root', async () => {
    const r = await mcp.call('scene', { action: 'create_scene', scene_path: CREATED, root_node_type: 'Node2D' });
    expect(isFailure(r), r.raw).toBe(false);
    const root = parseTscnNodes(readLab(CREATED))[0];
    expect(root?.type, readLab(CREATED)).toBe('Node2D');
    expect(root?.parent).toBeUndefined();
  });

  test('load_sprite sets the texture of a Sprite2D in the file', async () => {
    const c = await mcp.call('scene', { action: 'create_scene', scene_path: CREATED, root_node_type: 'Node2D' });
    expect(isFailure(c), c.raw).toBe(false);
    const a = await mcp.call('scene', { action: 'add_node', scene_path: CREATED, node_type: 'Sprite2D', node_name: 'Pic' });
    expect(isFailure(a), a.raw).toBe(false);
    const r = await mcp.call('scene', { action: 'load_sprite', scene_path: CREATED, node_path: 'Pic', texture_path: TEXTURE });
    expect(isFailure(r), r.raw).toBe(false);
    const text = readLab(CREATED);
    const ext = /\[ext_resource type="Texture2D"[^\]]*path="res:\/\/assets\/sprites\/map\/finish_gate\.tres" id="([^"]+)"\]/.exec(text);
    expect(ext, text).not.toBeNull();
    expect(findNode(parseTscnNodes(text), 'Pic')?.props.texture).toBe(`ExtResource("${ext![1]}")`);
  });

  test('set_instance_property overrides one value of an instance', async () => {
    const r = await mcp.call('scene', { action: 'set_instance_property', scene_path: HOST, node_path: 'Placed', property: 'speed', value: 9 });
    expect(isFailure(r), r.raw).toBe(false);
    const placed = findNode(parseTscnNodes(readLab(HOST)), 'Placed');
    expect(placed?.instance, readLab(HOST)).toBeDefined();
    expect(placed?.props, readLab(HOST)).toEqual({ position: 'Vector2(10, 20)', speed: '9.0' });
  });
});
