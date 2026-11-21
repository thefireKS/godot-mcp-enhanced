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
    project: ['list_projects', 'list_files'],
    scene: ['read_scene', 'create_scene', 'add_node', 'save_scene', 'load_sprite', 'quick_scene', 'batch_add_nodes',
      'inspect_node', 'edit_node', 'remove_node', 'instance_scene', 'set_instance_property', 'detach_instance',
      'open_scene', 'merge_scene', 'commit'],
    script: ['read_script', 'write_script', 'edit_script', 'execute_gdscript'],
    runtime: '*',
    validation: ['run_and_verify', 'analyze_error', 'validate_project', 'validate_scripts', 'assert', 'stress',
      'export_list_presets', 'export_get_preset', 'export_build', 'validate_gdd', 'chain_verify', 'verify_delivery'],
    confirm_and_execute: '*',
    godot_get_context: '*',
    runtime_assert: '*',
    audit: '*',
    manage_tools: '*',
    game: '*',
    qa: '*',
    screenshot: '*',
    tilemap: '*',
    analysis: '*',
    engine: '*',
    debug: '*',
    self_update: '*',
    ui: ['ui_get_layout'],
    uid: ['uid_scan', 'uid_get', 'uid_check_refs'],
    translation: ['translation_read'],
  },
};

/** Allowed actions of a tool under a per-tool profile; null = no action restriction. */
export function profileActions(profile: string, tool: string): ReadonlySet<string> | null {
  const spec = PROFILE_TOOLS[profile]?.[tool];
  return spec && spec !== '*' ? new Set(spec) : null;
}
