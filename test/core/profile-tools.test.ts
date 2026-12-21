import { describe, it, expect } from 'vitest';
import { PROFILE_TOOLS, profileActions, profileMethods } from '../../src/core/profile-tools.js';
import { resolveProfile } from '../../src/core/tool-registry.js';
import { trimToolToActions } from '../../src/core/ToolDispatcher.js';

describe('per-tool profiles', () => {
  it('stalopxa resolves to its own tool list', () => {
    expect([...resolveProfile('stalopxa')].sort()).toEqual(Object.keys(PROFILE_TOOLS.stalopxa).sort());
    expect(resolveProfile('stalopxa').has('docs')).toBe(false);
  });

  it('profileActions: a list restricts, "*" does not', () => {
    expect(profileActions('stalopxa', 'ui')).toEqual(new Set(['ui_get_layout']));
    expect(profileActions('stalopxa', 'confirm_and_execute')).toBeNull();
    expect(profileActions('stalopxa', 'game')?.has('game_query')).toBe(true);
    expect(profileActions('full', 'scene')).toBeNull();
  });

  it('profileMethods: "action.method" entries restrict that action to those methods', () => {
    expect(profileMethods('stalopxa', 'game', 'game_query')?.has('ping')).toBe(true);
    expect(profileMethods('stalopxa', 'game', 'game_query')?.has('get_scene_stats')).toBe(false);
    expect(profileMethods('stalopxa', 'game', 'game_playtest')?.has('playtest.step_until')).toBe(true);
    expect(profileMethods('stalopxa', 'game', 'monitor_start')).toBeNull();
    expect(profileMethods('stalopxa', 'scene', 'add_node')).toBeNull();
  });

  it('trimToolToActions drops cut actions and properties scoped only to them', () => {
    const tool = {
      name: 'ui',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['ui_create_control', 'ui_get_layout'] },
          node_type: { type: 'string', description: 'ui_create_control: Control type' },
          node_path: { type: 'string', description: 'ui_create_control/ui_get_layout: node path' },
          project_path: { type: 'string', description: 'Project path' },
        },
        required: ['action', 'node_type'],
      },
    };
    const out = trimToolToActions(tool as never, new Set(['ui_get_layout'])) as typeof tool;
    expect(out.inputSchema.properties.action.enum).toEqual(['ui_get_layout']);
    expect(Object.keys(out.inputSchema.properties).sort()).toEqual(['action', 'node_path', 'project_path']);
    expect(out.inputSchema.required).toEqual(['action']);
    expect(trimToolToActions(tool as never, null)).toBe(tool);
  });
});

describe('applyProfileText', () => {
  it('keeps only listed params with their short text, drops nested descriptions', async () => {
    const { applyProfileText } = await import('../../src/core/profile-text.js');
    const tool = {
      name: 'x', description: 'long long',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['a'], description: 'old' },
          keep: { type: 'object', description: 'old', properties: { inner: { type: 'number', description: 'nested' } } },
          drop: { type: 'string', description: 'gone' },
        },
        required: ['action', 'drop'],
      },
    };
    const out = applyProfileText(tool as never, { desc: 'short', props: { action: 'Operation', keep: 'Kept' } }) as typeof tool;
    expect(out.description).toBe('short');
    expect(Object.keys(out.inputSchema.properties)).toEqual(['action', 'keep']);
    expect(out.inputSchema.properties.action).toEqual({ type: 'string', enum: ['a'], description: 'Operation' });
    expect(out.inputSchema.properties.keep.properties.inner).toEqual({ type: 'number' });
    expect(out.inputSchema.required).toEqual(['action']);
  });
});
