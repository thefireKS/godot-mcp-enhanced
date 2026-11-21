/**
 * Profile entries the acceptance run does not call, each with the reason, and the cuts proposed
 * to the user (nothing is cut until they decide). Coverage (global-setup) fails on any profile
 * entry that is neither called by a test nor listed in UNTESTED.
 */

/** In the profile, not exercised by any test. */
export const UNTESTED: Record<string, string> = {
  'runtime.launch_editor': 'opens a GUI editor window on the desktop; the run starts its own headless editor',
  'debug.stack_trace': 'needs a game started from the editor (F5) and paused at a breakpoint; no MCP action starts one',
  'debug.inspect_frame': 'same as stack_trace',
  'debug.evaluate': 'same as stack_trace',
  'debug.step': 'same as stack_trace',
  'debug.continue': 'same as stack_trace',
  'debug.pause': 'needs a game started from the editor (F5)',
  'debug.reload_scripts': 'needs a game started from the editor (F5)',
  'tilemap.tilemap_set_cell': 'edits the tree of a throwaway headless process; nothing persists (tiles: scene commit)',
  'tilemap.tilemap_erase_cell': 'same as tilemap_set_cell',
  'tilemap.tilemap_fill_rect': 'same as tilemap_set_cell',
  'tilemap.tilemap_clear': 'same as tilemap_set_cell',
  'tilemap.tilemap_copy': 'same as tilemap_set_cell',
  'tilemap.tilemap_paste': 'same as tilemap_set_cell',
  'tilemap.tilemap_set_transform': 'same as tilemap_set_cell',
};

/** Proposed for cutting from the stalopxa profile (tested or not); the user decides. */
export const PROPOSED_CUTS: Record<string, string> = {};
