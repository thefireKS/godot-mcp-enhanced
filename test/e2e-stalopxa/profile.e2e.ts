/**
 * The stalopxa profile: only the tools and actions the 2D project uses are listed and callable.
 */
import { Mcp, isFailure } from './harness.js';

import { PROFILE_TOOLS } from '../../src/core/profile-tools.js';

const EXPECTED_TOOLS = Object.keys(PROFILE_TOOLS.stalopxa).sort();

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
    expect(actions(tools, 'project')).toEqual(['list_files']);
    expect(actions(tools, 'validation').sort()).toEqual(['run_and_verify', 'validate_project', 'validate_scripts']);
    expect(actions(tools, 'tilemap')).toEqual(['tilemap_read']);
    expect(actions(tools, 'debug').sort()).toEqual(['clear_breakpoint', 'list_breakpoints', 'set_breakpoint']);
    const gameMethods: string[] = tools.find((t: any) => t.name === 'game')?.inputSchema?.properties?.method?.enum ?? [];
    expect(gameMethods).toContain('playtest.step_until');
    expect(gameMethods).not.toContain('send_key');
    expect(gameMethods).not.toContain('get_performance');
    expect(actions(tools, 'ui')).toEqual(['ui_get_layout']);
    expect(actions(tools, 'uid')).not.toContain('uid_set');
    expect(actions(tools, 'translation')).toEqual(['translation_read']);
    const size = (t: any[]) => JSON.stringify(t).length;
    const fullTools = await full.listTools();
    console.info(`[profile] schemas: full ${fullTools.length} tools ${size(fullTools)} B → stalopxa ${tools.length} tools ${size(tools)} B`);
    expect(size(tools)).toBeLessThan(size(fullTools) * 0.5);
  });

  test('a cut tool is refused', async () => {
    const r = await lab.call('docs', { action: 'search', query: 'Node' });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/PROFILE_EXCLUDED|not part of|Unknown tool/);
  });

  test('a cut method is refused', async () => {
    const r = await lab.call('game', { action: 'game_query', method: 'get_performance', params: {} });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/PROFILE_EXCLUDED/);
  });

  test('a cut action is refused', async () => {
    const r = await lab.call('scene', { action: 'query_scene_tree', scene_path: 'res://scenes/ui/GameSelect.tscn' });
    expect(isFailure(r), r.raw).toBe(true);
    expect(r.raw).toMatch(/PROFILE_EXCLUDED/);
  });
});
