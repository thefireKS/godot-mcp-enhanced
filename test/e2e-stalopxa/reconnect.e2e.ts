/**
 * manage_tools reconnect: the user restarts the editor while the session runs. The new editor
 * writes a new auth key; after reconnect the server must drive the new editor.
 */
import { Mcp, isFailure, killEditorOnPort, startEditor, waitPortClosed } from './harness.js';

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
  const o = await mcp.call('scene', { action: 'open_scene', scene_path: 'res://scenes/track/StartLine.tscn' });
  expect(isFailure(o), o.raw).toBe(false);
  let path: string | undefined;
  for (let i = 0; i < 20 && path !== 'res://scenes/track/StartLine.tscn'; i++) {
    path = await editedPath();
    await new Promise((res) => setTimeout(res, 250));
  }
  expect(path).toBe('res://scenes/track/StartLine.tscn');
});
