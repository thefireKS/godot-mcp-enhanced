// Per-tool profiles (GODOT_MCP_PROFILE=<name>): which tools, and which of their actions,
// a profile keeps. Kept apart from tool-registry.ts so tests that mock the registry still see it.

/**
 * Profiles listed tool by tool instead of by group, optionally action by action ('*' = every
 * action). A tool or action left out is neither listed (its schema does not cost the client
 * context) nor callable.
 */
export const PROFILE_TOOLS: Record<string, Record<string, readonly string[] | '*'>> = {
  // A 2D game edited through .tscn files (Stalopxasine); checked by `npm run test:stalopxa`.
  stalopxa: {
    // every action below is exercised by test/e2e-stalopxa; cut ones carry a reason
    project: ['list_files'], // list_projects: the project is fixed by ALLOWED_PROJECT_PATHS
    scene: ['read_scene', 'create_scene', 'add_node', 'save_scene', 'load_sprite', 'batch_add_nodes',
      'inspect_node', 'edit_node', 'remove_node', 'instance_scene', 'set_instance_property', 'open_scene', 'commit'],
    // quick_scene = create_scene + write_script; detach_instance/merge_scene: not part of level work
    script: ['read_script', 'write_script', 'edit_script', 'execute_gdscript'],
    runtime: ['run_project', 'stop_project', 'get_debug_output', 'get_godot_version'],
    // launch_editor: the user's editor is already open; run_tests: GUT; record_*: bots use send_input_sequence
    validation: ['run_and_verify', 'validate_project', 'validate_scripts'],
    // analyze_error: read the output instead; assert/stress: guards are check.sh scripts; export_*: no export
    // from the agent; validate_gdd/chain_verify: no GDD; verify_delivery: repeats validate_scripts + run_and_verify,
    // and its scene scope skips script checks past 200 scripts (passed a scene with a parse error)
    confirm_and_execute: '*',
    godot_get_context: '*',
    runtime_assert: ['node_state', 'scene_structure', 'screen_text'], // perf/screenshot_diff: not checked by guards
    manage_tools: ['reconnect'], // groups do not apply under a per-tool profile
    game: ['game_bridge_install', 'game_bridge_uninstall',
      'game_query.ping', 'game_query.get_tree', 'game_query.find_nodes', 'game_query.get_node_properties',
      'game_query.get_node_layout', 'game_query.take_screenshot', 'game_query.get_errors', 'game_query.clear_errors',
      'game_write.set_node_property', 'game_write.call_method',
      'game_input.send_input_sequence',
      'game_wait.wait_for_node', 'game_wait.wait_for_property',
      'game_playtest.playtest.seed', 'game_playtest.playtest.fixed_delta', 'game_playtest.playtest.step',
      'game_playtest.playtest.snapshot', 'game_playtest.playtest.restore', 'game_playtest.playtest.freeze',
      'game_playtest.playtest.unfreeze', 'game_playtest.playtest.step_until',
      'monitor_start', 'monitor_poll', 'monitor_stop', 'watch_start', 'watch_poll', 'watch_stop',
      'find_ui_elements', 'click_button'],
    // install/uninstall_override: debug autoloads in project.godot; send_key/mouse/text/touch/drag: covered by
    // send_input_sequence; get_performance/get_viewport_info: not used by guards
    qa: ['run'], // report/diff/status/cancel: a synchronous run returns the report
    screenshot: ['capture'], // analyze: the client reads the PNG itself; diff: no visual regression suite
    tilemap: ['tilemap_read'], // writes change a throwaway process's tree only; tiles go through scene commit
    analysis: ['signal_map', 'impact_check'],
    engine: ['class_info', 'search', 'get_inheritance', 'call_method'],
    debug: ['set_breakpoint', 'clear_breakpoint', 'list_breakpoints'],
    // stack_trace/inspect_frame/evaluate/step/continue/pause/reload_scripts need a game started from the
    // editor (F5), which no MCP action can do, so no test can reach them
    ui: ['ui_get_layout'],
    uid: ['uid_scan', 'uid_get', 'uid_check_refs'],
    translation: ['translation_read'],
    // audit: git is the record of changes; self_update: the addon comes from the local fork build
  },
};

/**
 * Allowed actions of a tool under a per-tool profile; null = no action restriction.
 * An entry "action.method" (split at the first dot: "game_playtest.playtest.seed") keeps
 * that action for the listed methods only.
 */
export function profileActions(profile: string, tool: string): ReadonlySet<string> | null {
  const spec = PROFILE_TOOLS[profile]?.[tool];
  if (!spec || spec === '*') return null;
  return new Set(spec.map(e => (e.includes('.') ? e.slice(0, e.indexOf('.')) : e)));
}

/** Allowed `method` values of one action; null = any method (or the action has no method list). */
export function profileMethods(profile: string, tool: string, action: string): ReadonlySet<string> | null {
  const spec = PROFILE_TOOLS[profile]?.[tool];
  if (!spec || spec === '*' || spec.includes(action)) return null;
  const methods = spec.filter(e => e.startsWith(action + '.')).map(e => e.slice(action.length + 1));
  return methods.length > 0 ? new Set(methods) : null;
}

/** Every "action: method, method" restriction of a tool, for its schema text; null = none. */
export function profileMethodSummary(profile: string, tool: string): { methods: string[]; text: string } | null {
  const spec = PROFILE_TOOLS[profile]?.[tool];
  if (!spec || spec === '*') return null;
  const byAction = new Map<string, string[]>();
  for (const e of spec) {
    if (!e.includes('.')) continue;
    const a = e.slice(0, e.indexOf('.'));
    byAction.set(a, [...(byAction.get(a) ?? []), e.slice(a.length + 1)]);
  }
  if (byAction.size === 0) return null;
  const methods = [...new Set([...byAction.values()].flat())];
  const text = [...byAction].map(([a, ms]) => `${a}: ${ms.join(', ')}`).join('; ');
  return { methods, text };
}
