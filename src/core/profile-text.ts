// Short tool texts for per-tool profiles. Under such a profile a listed tool shows this
// description and only these parameters (types/enums kept from the full schema, nested
// descriptions dropped); other profiles keep the full schemas. Also the server instructions.

import type { Tool } from '@modelcontextprotocol/server';

export interface ToolText {
  desc: string;
  /** parameter → its short description; parameters not listed are dropped from the schema */
  props: Record<string, string>;
}

const PROJECT = 'Project directory (default: the configured one)';

export const PROFILE_TEXT: Record<string, Record<string, ToolText>> = {
  stalopxa: {
    project: {
      desc: 'List project files.',
      props: { action: 'Operation', project_path: PROJECT, subdirectory: 'Only this subdirectory', extensions: 'Only these extensions, e.g. [".tscn"]' },
    },
    scene: {
      desc: 'Read and edit .tscn scenes. A write to the scene open in the editor goes to the editor (persist with save_scene); to any other scene it edits the file. A scene open in another editor tab is refused. commit runs tile/node ops in one process.',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        scene_path: 'Scene (res:// or project-relative)',
        summary_only: 'read_scene: summary instead of the full tree',
        root_node_type: 'create_scene: root type (default Node2D)',
        node_type: 'add_node: node type',
        node_name: 'add_node/instance_scene: node name',
        parent_node_path: 'add_node/instance_scene: parent (default root)',
        properties: 'add_node/edit_node/instance_scene: properties; vectors as {x, y} or [x, y]',
        node_path: 'Node path relative to the scene root',
        new_path: 'save_scene: save as this path',
        texture_path: 'load_sprite: texture (res://)',
        include_signals: 'inspect_node: include signal connections',
        include_properties: 'inspect_node: include property values',
        nodes: 'batch_add_nodes: [{node_type, node_name, parent_node_path?, properties?}]',
        instance_path: 'instance_scene: scene to instance (res://)',
        property: 'set_instance_property: property',
        value: 'set_instance_property: value',
        operations: 'commit ops: tile_set {node_path, coords{x,y}, source_id, atlas{x,y}}, tile_fill {node_path, region{x,y,w,h}, source_id, atlas}, tile_erase {node_path, coords}, tile_clear {node_path}, tileset_assign {node_path, tileset_path}, node_property {path, property, value}, node_add {parent, name, type}, and TileSet physics/navigation/custom-data layer ops',
        save: 'commit: write the scene (default true)',
        stop_on_error: 'commit: stop at the first failing op (default true)',
      },
    },
    script: {
      desc: 'Read/write/edit .gd scripts and run GDScript in the project. edit_script prefers search_and_replace and rolls back an edit that does not parse.',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        script_path: 'Script (res:// or project-relative)',
        content: 'write_script: file content',
        overwrite: 'write_script: replace an existing file',
        search_and_replace: 'edit_script: {search, replace, occurrence?}',
        start_line: 'edit_script line mode: first line (1-based)',
        end_line: 'edit_script line mode: last line',
        new_content: 'edit_script line mode: replacement text',
        auto_validate: 'edit_script: parse after the edit, roll back on error (default true)',
        code: 'execute_gdscript: code (snippet; print()/_mcp_output(), end with _mcp_done())',
        timeout: 'execute_gdscript: seconds (default 30)',
        load_autoloads: 'execute_gdscript: load autoloads (auto-detected)',
      },
    },
    runtime: {
      desc: 'Run and stop the game (a window), read its output, Godot version.',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        wait_for_bridge: 'run_project: return once the game bridge answers',
        bridge_timeout: 'run_project: seconds to wait for the bridge (default 10)',
        timeout: 'run_project: stop the game after N seconds (default 30)',
      },
    },
    validation: {
      desc: 'Headless checks: run a scene and report errors (run_and_verify), check every scene/script/resource reference (validate_project), parse given scripts (validate_scripts).',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        scene: 'run_and_verify: scene to run (default: main scene)',
        timeout: 'run_and_verify: seconds to run (default 20)',
        capture_tree: 'run_and_verify: include the scene tree',
        scripts: 'validate_scripts: scripts (project-relative; default all, max 50)',
        check_resources: 'validate_project: missing resources (default true)',
        check_scripts: 'validate_project: broken script references (default true)',
        check_scenes: 'validate_project: scene structure (default true)',
        exclude_paths: 'validate_project: directories to skip',
      },
    },
    godot_get_context: {
      desc: 'Session state: mode, editor/bridge connection, the scene open in the editor.',
      props: { include_scene: 'Include the open scene (default true)' },
    },
    runtime_assert: {
      desc: 'Assertions on the running game (needs the bridge). Paths start with /root/.',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        path: 'node_state: node',
        expect: 'node_state: expected values, e.g. {"visible": true}',
        tolerance: 'node_state: numeric tolerance (default 0)',
        nodes: 'scene_structure: [{path, type?, absent?}]',
        text: 'screen_text: text (as shown, translated)',
        present: 'screen_text: false = must be absent',
      },
    },
    manage_tools: {
      desc: 'reconnect: dial the editor again (after it was restarted).',
      props: { action: 'Operation' },
    },
    game: {
      desc: 'Game bridge: game_bridge_install once, run the game (runtime run_project), then query, drive and observe it. Node paths start with /root/.',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        method: 'Method for game_query / game_write / game_input / game_wait / game_playtest (arguments: see params)',
        params: 'Method arguments — game_query: find_nodes {pattern, root?}, get_node_properties {path, properties?}, get_node_layout {path}, take_screenshot {path?: res://|user:// .png}, get_errors {since_seq?, clear?}. game_write: set_node_property {path, property, value}, call_method {path, method, args} (read-only methods). game_input: send_text {text}, send_input_sequence {timeline:[{at_frame, type: action|key|mouse_click|mouse_move|touch|drag, ...}], settle_frames?}. game_wait: wait_for_node {path}, wait_for_property {path, property, value}. game_playtest: playtest.seed {seed}, playtest.fixed_delta {hz}, playtest.step {frames 1-60}, playtest.step_until {conditions:[{path, property, op, value}], max_frames?}; snapshot/restore/freeze/unfreeze take none',
        timeout: 'Request timeout ms (default 10000; for game_wait the whole wait)',
        interval_ms: 'game_wait: poll interval ms',
        node_path: 'monitor_start/watch_start: node',
        properties: 'monitor_start: properties to sample',
        interval_frames: 'monitor_start: every N frames (default 10)',
        signal_name: 'watch_start: signal',
        max_events: 'watch_start: max events (default 1000)',
        pattern: 'find_ui_elements: name/text pattern',
        type: 'find_ui_elements: Control type, e.g. Button',
        visible_only: 'find_ui_elements: visible in tree only (default true)',
        limit: 'find_ui_elements: max results',
        text: 'click_button: button text',
        path: 'click_button: button path',
      },
    },
    qa: {
      desc: 'Run a QA suite against the game: installs the bridge, runs the game, executes the steps, returns the report.',
      props: {
        action: 'Operation',
        mode: 'Use sync',
        spec: 'Suite {name, options?, steps:[…]}; step types: input, wait, wait_frames, freeze, unfreeze, step_until, snapshot, restore, set, call, watch_start/stop, monitor_start/stop, assert, screenshot, sleep',
        spec_path: 'Suite file (.json or .md with a ```qa-spec block)',
        project_path: PROJECT,
      },
    },
    screenshot: {
      desc: 'Render a scene to a PNG (opens a window for a few seconds).',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        scene: 'Scene to render (res://)',
        output_path: 'PNG to write (absolute, inside the project; an existing file is not overwritten)',
        frame_delay: 'Frames to wait before the shot',
        viewport_width: 'Viewport width',
        viewport_height: 'Viewport height',
        wait_node: 'Wait for this node before the shot',
        wait_text: 'Wait for this text before the shot',
      },
    },
    tilemap: {
      desc: 'Read a TileMapLayer\'s cells (tilemap_read) or copy a region as a pattern (tilemap_copy). Read-only: edit tiles with scene commit.',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        scene_path: 'Scene with the layer (default: main scene)',
        node_path: 'TileMapLayer node, relative to the scene root',
        layer: 'Layer index (old TileMap only)',
        region: 'tilemap_read: area {x, y, w, h} (default: all used cells)',
        source_region: 'tilemap_copy: area {x, y, w, h}',
      },
    },
    analysis: {
      desc: 'Static analysis: signal connections (signal_map) and what a change of a script, scene or signal affects (impact_check).',
      props: {
        action: 'Operation',
        project_path: PROJECT,
        signal: 'Signal name',
        scene: 'signal_map: only scenes matching this path part',
        script_path: 'impact_check: script',
        scene_path: 'impact_check: scene',
        limit: 'Max entries per list',
      },
    },
    engine: {
      desc: 'Engine introspection through the editor: class_info (ClassDB class or class_name script), search, get_inheritance; call_method calls a method on a node of the edited scene.',
      props: {
        action: 'Operation',
        class: 'class_info/get_inheritance: class name',
        query: 'search: part of a class name',
        no_inherit: 'class_info: own members only (default true)',
        node_path: 'call_method: node, relative to the edited scene root',
        method: 'call_method: method (dangerous ones are refused)',
        args: 'call_method: arguments (coerced to the parameter types)',
      },
    },
    debug: {
      desc: 'Breakpoints in the editor\'s script editor.',
      props: { action: 'Operation', path: 'Script (res://)', line: 'set/clear: line (1-based)' },
    },
    ui: {
      desc: 'ui_get_layout: anchors, offsets and size of a Control in a scene.',
      props: { action: 'Operation', project_path: PROJECT, scene_path: 'Scene', node_path: 'Control node' },
    },
    uid: {
      desc: 'UIDs (from .uid files, .tscn/.tres headers and .import files): uid_scan lists files without one, uid_get looks them up, uid_check_refs finds dangling uid:// references.',
      props: { action: 'Operation', project_path: PROJECT, paths: 'uid_get: files (res://)', limit: 'Max entries listed (1-500)' },
    },
    translation: {
      desc: 'Read a CSV/PO translation file.',
      props: { action: 'Operation', project_path: PROJECT, path: 'File (res://)', limit: 'Max entries (default 200)' },
    },
  },
};

/** Copy of a schema node without the descriptions inside it (the node's own is replaced). */
function stripNested(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripNested);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'description' || k === 'default' || k === 'examples') continue;
    out[k] = stripNested(v);
  }
  return out;
}

/** Apply a profile's short text to an (already action-trimmed) tool schema. */
export function applyProfileText(tool: Tool, text: ToolText | undefined): Tool {
  if (!text) return tool;
  const props = ((tool.inputSchema as { properties?: Record<string, unknown> }).properties) ?? {};
  const out: Record<string, unknown> = {};
  for (const [key, desc] of Object.entries(text.props)) {
    const orig = props[key] as Record<string, unknown> | undefined;
    if (!orig) continue;
    const slim = stripNested(orig) as Record<string, unknown>;
    // an empty text keeps the profile-generated description (game's method list)
    const description = desc || (typeof orig.description === 'string' ? orig.description : '');
    out[key] = description ? { ...slim, description } : slim;
  }
  const required = (tool.inputSchema as { required?: string[] }).required;
  return {
    ...tool,
    description: text.desc,
    inputSchema: {
      ...tool.inputSchema,
      properties: out,
      ...(required ? { required: required.filter((r) => r in out) } : {}),
    } as Tool['inputSchema'],
  };
}

/** Server instructions per profile (replace the general quick reference). */
export const PROFILE_INSTRUCTIONS: Record<string, string> = {
  stalopxa: [
    '# Godot MCP (stalopxa profile)',
    '',
    'Writes ask for confirmation: call confirm_and_execute with the confirmation_token.',
    '- Scenes: `scene` edits the .tscn of scene_path; if that scene is open in the editor the edit goes to the editor and needs save_scene. Tiles: `scene commit` (tile_set/tile_fill, save:true); `tilemap` only reads.',
    '- Scripts: `script edit_script` with search_and_replace; a parse error is rolled back. Check with `validation validate_scripts` / `run_and_verify`.',
    '- Running game: `game game_bridge_install`, `runtime run_project wait_for_bridge:true`, then `game` / `runtime_assert` / `qa run`. Node paths start with /root/. `runtime stop_project` when done.',
    '- Screenshots: `screenshot capture` renders a scene (opens a window); `game take_screenshot` grabs the running game.',
    '- Editor restarted: `manage_tools reconnect`. Errors come back with their reason.',
  ].join('\n'),
};
