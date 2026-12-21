/**
 * The stalopxa profile: only the tools and actions the 2D project uses are listed and callable,
 * everything in CUT is refused, and the schemas + server instructions fit the budget.
 */
import { Mcp, isFailure } from './harness.js';
import { PROFILE_TOOLS } from '../../src/core/profile-tools.js';
import { CUT } from './untested.js';
import { PROFILE_TEXT } from '../../src/core/profile-text.js';

const SPEC = PROFILE_TOOLS.stalopxa;
const EXPECTED_TOOLS = Object.keys(SPEC).sort();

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

function actions(tools: Awaited<ReturnType<Mcp['listTools']>>, name: string): string[] {
  return tools.find((t) => t.name === name)?.inputSchema?.properties?.action?.enum ?? [];
}

describe('stalopxa profile', () => {
  test('lists exactly the kept tools', async () => {
    expect((await lab.listToolNames()).sort()).toEqual(EXPECTED_TOOLS);
  });

  test('each kept tool offers exactly its kept actions (and game its kept methods)', async () => {
    const tools = await lab.listTools();
    for (const [tool, spec] of Object.entries(SPEC)) {
      if (spec === '*') continue;
      const want = [...new Set(spec.map((e) => (e.includes('.') ? e.slice(0, e.indexOf('.')) : e)))].sort();
      expect(actions(tools, tool).sort(), tool).toEqual(want);
    }
    const methods: string[] = tools.find((t) => t.name === 'game')?.inputSchema?.properties?.method?.enum ?? [];
    const wantMethods = (SPEC.game as string[]).filter((e) => e.includes('.')).map((e) => e.slice(e.indexOf('.') + 1));
    expect([...methods].sort()).toEqual([...new Set(wantMethods)].sort());
  });

  test('short texts name real parameters; no internal tags or cut actions in the schemas', async () => {
    const fullTools = await full.listTools();
    for (const [tool, text] of Object.entries(PROFILE_TEXT.stalopxa)) {
      const props = fullTools.find((t) => t.name === tool)?.inputSchema?.properties ?? {};
      for (const k of Object.keys(text.props)) expect(props, `${tool}.${k}`).toHaveProperty(k);
    }
    const tools = await lab.listTools();
    const text = JSON.stringify(tools) + (lab.client.getInstructions() ?? '');
    expect(text.match(/\b(?:P\d-\d+|CMP-\d+|20\d\d-\d\d-\d\d)\b/g) ?? []).toEqual([]);
    // distinctive names only (plain words like assert/step/diff are also qa step types or methods)
    const cutActions = Object.keys(CUT).filter((e) => e.split('.').length === 2).map((e) => e.split('.')[1]).filter((a) => a.includes('_'));
    for (const a of cutActions) expect(text, a).not.toMatch(new RegExp(`\\b${a}\\b`));
  });

  test('every cut tool, action and method is refused', async () => {
    for (const entry of Object.keys(CUT)) {
      const [tool, action, ...rest] = entry.split('.');
      const method = rest.join('.');
      const args: Record<string, unknown> = { action: action ?? 'get_log' };
      if (method) args.method = method;
      const r = await lab.call(tool, args);
      expect(isFailure(r), `${entry}: ${r.raw}`).toBe(true);
      expect(r.raw, entry).toMatch(/PROFILE_EXCLUDED/);
    }
  });

  test('schemas + server instructions fit the budget', async () => {
    const tools = await lab.listTools();
    const fullTools = await full.listTools();
    const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
    const instr = (m: Mcp) => Buffer.byteLength(m.client.getInstructions() ?? '');
    const schemas = size(tools);
    const total = schemas + instr(lab);
    console.info(`[profile] full: ${fullTools.length} tools, schemas ${size(fullTools)} B, instructions ${instr(full)} B`);
    console.info(`[profile] stalopxa: ${tools.length} tools, ${tools.reduce((n, t) => n + Math.max(1, actions([t], t.name).length), 0)} actions, schemas ${schemas} B, instructions ${instr(lab)} B, total ${total} B`);
    expect(total).toBeLessThanOrEqual(BUDGET_BYTES);
  });
});

/** Budget for stalopxa schemas + instructions: measured, then set a little above. */
const BUDGET_BYTES = 23_000; // measured 21 746 B (schemas 20 878 + instructions 868) on 2026-11-22
