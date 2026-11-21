/**
 * Once per `npm run test:stalopxa`: sync this repo's addon into the lab, pin the lab's
 * editor port, start the lab editor (headless), and stop it at the end.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CALLS_LOG, clearUserState, EDITOR_PORT, LAB, REPO, godotPath, restoreLab, startEditor, stopEditor, clearProbe } from './harness.js';
import { PROFILE_TOOLS } from '../../src/core/profile-tools.js';
import { PROPOSED_CUTS, UNTESTED } from './untested.js';

const MARKER = 'assign-godot.sh: pinned port';

/** Same patch as ~/godot/assign-godot.sh, for the lab's own port. */
function pinPort(): void {
  const plugin = join(LAB, 'addons', 'godot_mcp_server', 'websocket_server.gd');
  let src = readFileSync(plugin, 'utf8');
  if (!src.includes(MARKER)) {
    const anchor = '\tfor port in range(BASE_PORT, MAX_PORT + 1):\n';
    if (!src.includes(anchor)) throw new Error('port-scan loop not found in websocket_server.gd');
    const block =
      `\t# --- ${MARKER} (godot_mcp/editor_port) ---\n` +
      '\tvar _pinned_port := int(ProjectSettings.get_setting("godot_mcp/editor_port", 0))\n' +
      '\tif _pinned_port > 0:\n' +
      '\t\tif _server.listen(_pinned_port, "127.0.0.1") == OK:\n' +
      '\t\t\t_current_port = _pinned_port\n' +
      '\t\t\tprint("[MCP] Listening on pinned port %d" % _pinned_port)\n' +
      '\t\t\t_update_panel("MCP: Listening on port %d" % _pinned_port)\n' +
      '\t\t\treturn\n' +
      '\t\tpush_error("[MCP] Pinned port %d occupied" % _pinned_port)\n' +
      '\t\treturn\n' +
      '\t# --- end assign-godot.sh ---\n';
    src = src.replace(anchor, block + anchor);
    writeFileSync(plugin, src);
  }
  const pg = join(LAB, 'project.godot');
  const txt = readFileSync(pg, 'utf8');
  if (!/^editor_port=\d+$/m.test(txt)) throw new Error('lab project.godot has no [godot_mcp] editor_port');
  writeFileSync(pg, txt.replace(/^editor_port=\d+$/m, `editor_port=${EDITOR_PORT}`));
}

export default async function setup(): Promise<() => Promise<void>> {
  if (!existsSync(join(LAB, 'project.godot'))) {
    throw new Error(`lab not found at ${LAB}: git -C ~/godot/StalopxasineRemaster worktree add --detach ${LAB}`);
  }
  if (!existsSync(join(REPO, 'build', 'index.js'))) throw new Error('build/index.js missing: npm run build');
  const rs = spawnSync('rsync', ['-a', join(REPO, 'addons', 'godot_mcp_server') + '/', join(LAB, 'addons', 'godot_mcp_server') + '/']);
  if (rs.status !== 0) throw new Error('rsync addon failed: ' + String(rs.stderr));
  pinPort();
  restoreLab();
  clearProbe();
  // import once so new addon scripts / probe files have their cache
  const imp = spawnSync('perl', ['-e', 'alarm 300; exec @ARGV', godotPath(), '--headless', '--import', '--path', LAB], { encoding: 'utf8' });
  if (imp.status !== 0) process.stderr.write(`[stalopxa] import exit ${imp.status}\n`);
  writeFileSync(CALLS_LOG, '');
  await startEditor();
  process.stderr.write(`[stalopxa] lab editor up on ${EDITOR_PORT} (${LAB})\n`);
  return async () => {
    await stopEditor();
    clearProbe();
    clearUserState();
    if (!process.env.STALOPXA_SKIP_COVERAGE) checkCoverage();
  };
}

/** Every tool/action/method the stalopxa profile keeps must have been called by some test. */
function checkCoverage(): void {
  const called = new Set<string>();
  for (const line of readFileSync(CALLS_LOG, 'utf8').split('\n')) {
    if (!line) continue;
    const [tool, action, method] = line.split('\t');
    called.add(tool);
    called.add(`${tool}.${action}`);
    called.add(`${tool}.${action}.${method}`);
  }
  const missing: string[] = [];
  for (const [tool, spec] of Object.entries(PROFILE_TOOLS.stalopxa)) {
    if (spec === '*') {
      if (!called.has(tool)) missing.push(tool);
      continue;
    }
    for (const entry of spec) {
      const key = `${tool}.${entry}`;
      if (!called.has(key) && !(key in UNTESTED)) missing.push(key);
      if (called.has(key) && key in UNTESTED) process.stderr.write(`[stalopxa] ${key} is called now: drop it from UNTESTED\n`);
    }
  }
  const untested = Object.keys(UNTESTED).length;
  const cuts = Object.keys(PROPOSED_CUTS).length;
  process.stderr.write(`[stalopxa] untested by design: ${untested}; proposed cuts: ${cuts} (test/e2e-stalopxa/untested.ts)\n`);
  if (missing.length > 0) {
    process.stderr.write(`[stalopxa] profile entries no test calls:\n  ${missing.join('\n  ')}\n`);
    // a partial run (one file, -t filter) cannot cover everything
    if (!process.env.STALOPXA_PARTIAL) process.exitCode = 1;
  } else {
    process.stderr.write('[stalopxa] every profile entry is called by a test\n');
  }
}
