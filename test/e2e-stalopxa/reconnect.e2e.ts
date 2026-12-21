/**
 * manage_tools reconnect: the user restarts the editor while the session runs. The new editor
 * writes a new auth key; after reconnect the server must drive the new editor.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EDITOR_PORT, LAB, Mcp, godotPath, isFailure, killEditorOnPort, startEditor, waitPortClosed } from './harness.js';

const mcp = new Mcp();
beforeAll(async () => { await mcp.start(); });
afterAll(async () => { await mcp.stop(); });

async function editedPath(): Promise<string | undefined> {
  return (await mcp.call('godot_get_context', {})).json?.data?.scene?.path;
}

test('after an editor restart, reconnect drives the new editor', async () => {
  killEditorOnPort();
  await waitPortClosed();
  await startEditor(); // stopped by global teardown (killEditorOnPort)
  const r = await mcp.call('manage_tools', { action: 'reconnect' });
  expect(isFailure(r), r.raw).toBe(false);
  await mcp.waitEditor(30_000);
  // The socket may reconnect before the editor has verified the project.
  const openScene = () => mcp.call('scene', { action: 'open_scene', scene_path: 'res://scenes/track/StartLine.tscn' });
  let o = await openScene();
  const deadline = Date.now() + 10_000;
  while (o.json?.error_code === 'VERIFICATION_IN_PROGRESS' && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 200));
    o = await openScene();
  }
  expect(isFailure(o), o.raw).toBe(false);
  let path: string | undefined;
  for (let i = 0; i < 20 && path !== 'res://scenes/track/StartLine.tscn'; i++) {
    path = await editedPath();
    await new Promise((res) => setTimeout(res, 250));
  }
  expect(path).toBe('res://scenes/track/StartLine.tscn');
});

/** tools/check.sh's import step, verbatim (run in the project directory). */
function checkShImport(): { status: number | null; log: string } {
  mkdirSync(join(LAB, '.godot', 'check'), { recursive: true });
  const r = spawnSync('/bin/sh', ['-c', `perl -e 'alarm 300; exec @ARGV' "${godotPath()}" --headless --import --path . </dev/null >.godot/check/import.log 2>&1`], { cwd: LAB, encoding: 'utf8' });
  return { status: r.status, log: readFileSync(join(LAB, '.godot', 'check', 'import.log'), 'utf8') };
}

function portOwner(): string {
  return spawnSync('lsof', ['-nP', `-iTCP:${EDITOR_PORT}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' }).stdout.trim();
}

test('check.sh\'s import with the editor open: the plugin stays off, key and port untouched', async () => {
  const keyFile = join(LAB, '.godot', 'mcp_editor.key');
  const key = readFileSync(keyFile, 'utf8');
  const owner = portOwner();
  expect(owner).not.toBe('');
  const r = checkShImport();
  expect(r.status).toBe(0);
  // a one-shot run must not start the MCP server at all (no port grab, no key, no cleanup noise)
  expect(r.log.match(/^\[MCP\].*$/gm) ?? [], r.log.slice(-1500)).toEqual([]);
  expect(r.log).not.toMatch(/Pinned port .* occupied|data\.tree" is null/);
  expect(existsSync(keyFile), 'the import deleted the editor key').toBe(true);
  expect(readFileSync(keyFile, 'utf8')).toBe(key);
  expect(portOwner()).toBe(owner);
  const fresh = new Mcp();
  await fresh.start(); // a new session still reaches the editor
  expect((await fresh.call('godot_get_context', {})).json?.data?.connections?.editor?.connected).toBe(true);
  await fresh.stop();
});

test('import while the editor is not listening (port free) still leaves its key alone', async () => {
  killEditorOnPort('SIGKILL');
  // editor is in while its plugin reloads after an addon update
  const keyFile = join(LAB, '.godot', 'mcp_editor.key');
  for (const pid of portOwner().split('\n').filter(Boolean)) process.kill(Number(pid), 'SIGKILL');
  await waitPortClosed();
  const key = readFileSync(keyFile, 'utf8');
  try {
    const r = checkShImport();
    expect(r.status).toBe(0);
    expect(r.log.match(/^\[MCP\].*$/gm) ?? [], r.log.slice(-1500)).toEqual([]);
    expect(existsSync(keyFile), 'the import deleted the key').toBe(true);
    expect(readFileSync(keyFile, 'utf8')).toBe(key);
    expect(portOwner(), 'the import kept the port').toBe('');
  } finally {
    await startEditor(); // the rest of the run needs an editor
  }
});
