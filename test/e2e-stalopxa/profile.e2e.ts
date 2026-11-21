/**
 * The stalopxa profile: only the tools and actions the 2D project uses are listed and callable.
 */
import { Mcp, isFailure } from './harness.js';

const EXPECTED_TOOLS = [
  'analysis', 'audit', 'confirm_and_execute', 'debug', 'engine', 'game', 'godot_get_context', 'manage_tools',
  'project', 'qa', 'runtime', 'runtime_assert', 'scene', 'screenshot', 'script', 'self_update', 'tilemap',
  'translation', 'ui', 'uid', 'validation',
];

const lab = new Mcp();
const full = new Mcp();
beforeAll(async () => {
  await lab.start({ GODOT_MCP_PROFILE: 'stalopxa' });
  await full.start({ GODOT_MCP_PROFILE: 'full' });
});
afterAll(async () => {
  await lab.stop();
  await full.stop();
});

function actions(tools: any[], name: string): string[] {
  return tools.find((t) => t.name === name)?.inputSchema?.properties?.action?.enum ?? [];
}

describe('stalopxa profile', () => {
  test('lists exactly the kept tools', async () => {
    const names = (await lab.listToolNames()).sort();
    expect(names).toEqual(EXPECTED_TOOLS);
  });

  test('cut actions are gone from the schemas', async () => {
    const tools = await lab.listTools();
    expect(actions(tools, 'scene')).not.toContain('query_scene_tree');
    expect(actions(tools, 'scene')).not.toContain('health_check');
    expect(actions(tools, 'scene')).not.toContain('create_3d_node');
    expect(actions(tools, 'scene')).toContain('commit');
    expect(actions(tools, 'script').sort()).toEqual(['edit_script', 'execute_gdscript', 'read_script', 'write_script']);
    expect(actions(tools, 'project').sort()).toEqual(['list_files', 'list_projects']);
    expect(actions(tools, 'validation')).not.toContain('import_resources');
    expect(actions(tools, 'ui')).toEqual(['ui_get_layout']);
    expect(actions(tools, 'uid')).not.toContain('uid_set');
    expect(actions(tools, 'translation')).toEqual(['translation_read']);
    const size = (t: any[]) => JSON.stringify(t).length;
    const fullTools = await full.listTools();
    console.info(`[profile] schemas: full ${fullTools.length} tools ${size(fullTools)} B → stalopxa ${tools.length} tools ${size(tools)} B`);
    expect(size(tools)).toBeLessThan(size(fullTools) * 0.6);
  });

  test('a cut tool is refused', async () => {
    const r = await lab.call('docs', { action: 'search', query: 'Node' });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/PROFILE_EXCLUDED|not part of|Unknown tool/);
  });

  test('a cut action is refused', async () => {
    const r = await lab.call('scene', { action: 'query_scene_tree', scene_path: 'res://scenes/ui/GameSelect.tscn' });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/PROFILE_EXCLUDED/);
  });
});
