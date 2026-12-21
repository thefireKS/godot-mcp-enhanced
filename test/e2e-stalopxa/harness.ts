/**
 * Acceptance harness for the Stalopxasine lab project.
 *
 * Runs the built server (build/index.js) as a real MCP client over stdio, against a
 * real Godot editor (headless, plugin on port 9092) opened on a lab worktree of the
 * game. Every check reads the file on disk or asks Godot itself — never trusts the
 * server's own answer.
 *
 * Lab: STALOPXA_LAB (default ~/godot/StalopxasineRemaster-mcp-lab), a git worktree of
 * the game with this repo's addon synced in and `godot_mcp/editor_port=9092`.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

export const REPO = resolve(__dirname, '..', '..');
export const LAB = process.env.STALOPXA_LAB ?? join(homedir(), 'godot', 'StalopxasineRemaster-mcp-lab');
export const EDITOR_PORT = Number(process.env.STALOPXA_EDITOR_PORT ?? 9092);
export const PROBE_DIR = join(LAB, '_mcp_probe');
export const PROBE_RES = 'res://_mcp_probe';
/** Every (tool, action, method) a test called; global-setup checks it covers the profile. */
export const CALLS_LOG = join(REPO, 'test', 'e2e-stalopxa', '.calls.log');

export function godotPath(): string {
  if (process.env.GODOT_PATH) return process.env.GODOT_PATH;
  const r = spawnSync('which', ['godot'], { encoding: 'utf8' });
  const p = r.stdout.trim();
  if (!p) throw new Error('godot not found: set GODOT_PATH');
  return p;
}

// ─── git hygiene ───────────────────────────────────────────────

/** Paths the lab is allowed to differ in: the synced addon and the port line. */
const ALLOWED_DIRTY = [/^addons\/godot_mcp_server\//, /^_mcp_probe\//];

export function labDirt(): string[] {
  const r = spawnSync('git', ['-C', LAB, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' });
  const out: string[] = [];
  for (const line of r.stdout.split('\n')) {
    if (!line.trim()) continue;
    const path = line.slice(3);
    if (ALLOWED_DIRTY.some((re) => re.test(path))) continue;
    if (path === 'project.godot') {
      const d = spawnSync('git', ['-C', LAB, 'diff', '-U0', 'project.godot'], { encoding: 'utf8' }).stdout;
      const changed = d.split('\n').filter((l) => /^[+-][^+-]/.test(l));
      const onlyPort = changed.every((l) => /^[+-]editor_port=\d+$/.test(l));
      if (onlyPort) continue;
      out.push(`project.godot: ${changed.join(' | ')}`);
      continue;
    }
    out.push(line);
  }
  return out;
}

/** Undo whatever a failed test left in tracked files (keeps addon + port). */
export function restoreLab(): void {
  const dirt = labDirt();
  if (dirt.length === 0) return;
  const r = spawnSync('git', ['-C', LAB, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' });
  for (const line of r.stdout.split('\n')) {
    if (!line.trim()) continue;
    const path = line.slice(3);
    if (ALLOWED_DIRTY.some((re) => re.test(path))) continue;
    if (path === 'project.godot') {
      // keep only the port line: restore and re-pin
      const port = readFileSync(join(LAB, 'project.godot'), 'utf8').match(/^editor_port=(\d+)$/m)?.[1];
      spawnSync('git', ['-C', LAB, 'checkout', '--', 'project.godot']);
      if (port) {
        const txt = readFileSync(join(LAB, 'project.godot'), 'utf8').replace(/^editor_port=\d+$/m, `editor_port=${port}`);
        writeFileSync(join(LAB, 'project.godot'), txt);
      }
      continue;
    }
    if (path === 'scenes/levels/TrackA.tscn' && line.startsWith(' M')) {
      spawnSync('git', ['-C', LAB, 'checkout', '--', path]);
    }
  }
}

export function resetProbe(): void {
  rmSync(PROBE_DIR, { recursive: true, force: true });
  mkdirSync(PROBE_DIR, { recursive: true });
}

/** Files the run leaves in ~/.godot-mcp: editor instance records and qa reports of the lab. */
export function clearUserState(): void {
  const base = join(homedir(), '.godot-mcp');
  for (const [dir, test] of [
    ['instances', (t: string) => t.includes(LAB)],
    ['qa-reports', (t: string) => t.includes(LAB)],
  ] as const) {
    const d = join(base, dir);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      try { if (test(readFileSync(p, 'utf8'))) rmSync(p, { force: true }); } catch { /* not a file */ }
    }
  }
}

export function clearProbe(): void {
  rmSync(PROBE_DIR, { recursive: true, force: true });
}

export function readLab(rel: string): string {
  return readFileSync(join(LAB, rel.replace(/^res:\/\//, '')), 'utf8');
}

export function writeLab(rel: string, text: string): void {
  writeFileSync(join(LAB, rel.replace(/^res:\/\//, '')), text);
}

// ─── tscn text helpers ─────────────────────────────────────────

export interface TscnNode { name: string; type?: string; parent?: string; instance?: string; props: Record<string, string> }

/** Minimal .tscn reader: node headers + their `key = value` lines (single-line values). */
export function parseTscnNodes(text: string): TscnNode[] {
  const nodes: TscnNode[] = [];
  let cur: TscnNode | null = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('[')) {
      cur = null;
      const m = /^\[node (.*)\]$/.exec(line);
      if (m) {
        const attrs: Record<string, string> = {};
        for (const a of m[1].matchAll(/(\w+)=("(?:[^"\\]|\\.)*"|\w+\([^)]*\))/g)) attrs[a[1]] = a[2].replace(/^"|"$/g, '');
        cur = { name: attrs.name, type: attrs.type, parent: attrs.parent, instance: attrs.instance, props: {} };
        nodes.push(cur);
      }
      continue;
    }
    if (cur) {
      const kv = /^([\w/:]+) = (.*)$/.exec(line);
      if (kv) cur.props[kv[1]] = kv[2];
    }
  }
  return nodes;
}

export function findNode(nodes: TscnNode[], name: string, parent?: string): TscnNode | undefined {
  return nodes.find((n) => n.name === name && (parent === undefined || n.parent === parent));
}

/** Compare both editor and runtime layout with the current source, not a balance snapshot. */
export function footerLayout() {
  const footer = findNode(parseTscnNodes(readLab('res://scenes/ui/GameSelect.tscn')), 'Footer', '.');
  if (!footer) throw new Error('Missing GameSelect/Footer');
  return {
    offset_top: Number(footer.props.offset_top), offset_bottom: Number(footer.props.offset_bottom),
    anchor_top: Number(footer.props.anchor_top),
  };
}

// ─── Godot headless oracle ─────────────────────────────────────

/**
 * Run a SceneTree script in the lab with the real engine and return what it printed
 * between `@@BEGIN` and `@@END` (JSON). The script body goes into `_initialize()`.
 */
export function godotEval(body: string, timeoutSec = 90): unknown {
  mkdirSync(PROBE_DIR, { recursive: true });
  const file = join(PROBE_DIR, `_oracle_${process.pid}_${Date.now()}.gd`);
  const indented = body.split('\n').map((l) => '\t' + l).join('\n');
  writeFileSync(file, `extends SceneTree\n\nfunc _initialize() -> void:\n${indented}\n\tquit()\n\nfunc emit(v) -> void:\n\tprint("@@BEGIN" + JSON.stringify(v) + "@@END")\n`);
  try {
    const r = spawnSync('perl', ['-e', `alarm ${timeoutSec}; exec @ARGV`, godotPath(), '--headless', '--path', LAB, '--script', file], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    const all = (r.stdout ?? '') + (r.stderr ?? '');
    const m = /@@BEGIN(.*)@@END/s.exec(all);
    if (!m) throw new Error(`oracle printed nothing (status ${r.status}):\n${all.slice(-3000)}`);
    return JSON.parse(m[1]);
  } finally {
    rmSync(file, { force: true });
    rmSync(file + '.uid', { force: true });
  }
}

// ─── editor lifecycle ──────────────────────────────────────────

let editorProc: ChildProcess | null = null;

function portOpen(port: number): Promise<boolean> {
  return new Promise((res) => {
    const s = createConnection({ port, host: '127.0.0.1' });
    s.once('connect', () => { s.destroy(); res(true); });
    s.once('error', () => res(false));
  });
}

export async function startEditor(timeoutMs = 60_000): Promise<void> {
  if (await portOpen(EDITOR_PORT)) throw new Error(`port ${EDITOR_PORT} already in use — another lab editor running?`);
  const mode = process.env.STALOPXA_EDITOR_WINDOWED === '1' ? [] : ['--headless'];
  // Output goes to a file, not a pipe, and the process is detached: an editor a test restarts
  // must outlive that test's worker. perl alarm = hard cap on its lifetime; teardown kills it by port.
  const log = openSync(join(REPO, 'test', 'e2e-stalopxa', '.editor.log'), 'a');
  editorProc = spawn('perl', ['-e', 'alarm 3600; exec @ARGV', godotPath(), ...mode, '--editor', '--path', LAB], {
    stdio: ['ignore', log, log],
    detached: true,
  });
  writeFileSync(join(LAB, ".godot", "mcp-test-editor.pid"), String(editorProc.pid));
  editorProc.unref();
  closeSync(log);
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await portOpen(EDITOR_PORT) && existsSync(join(LAB, '.godot', 'mcp_editor.key'))) {
      await new Promise((r) => setTimeout(r, 1500)); // let the editor finish its first scan
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`editor did not listen on ${EDITOR_PORT} within ${timeoutMs} ms`);
}

/** Only stop the editor this test suite started, including from another worker. */
export function killEditorOnPort(signal: NodeJS.Signals = 'SIGTERM'): void {
  const expected = readFileSync(join(LAB, '.godot', 'mcp-test-editor.pid'), 'utf8');
  const r = spawnSync('lsof', ['-nP', `-iTCP:${EDITOR_PORT}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' });
  for (const pid of r.stdout.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (pid !== expected) throw new Error('Unrelated listener on lab port');
    process.kill(Number(pid), signal);
  }
}

export async function waitPortClosed(timeoutMs = 15_000): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (!(await portOpen(EDITOR_PORT))) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`port ${EDITOR_PORT} still open`);
}

export async function stopEditor(): Promise<void> {
  killEditorOnPort();
  await waitPortClosed().catch(() => undefined);
  if (!editorProc) return;
  const p = editorProc;
  editorProc = null;
  if (p.exitCode !== null || p.signalCode !== null) return;
  p.kill('SIGTERM');
  await new Promise<void>((res) => {
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch { /* gone */ } res(); }, 8000);
    p.once('exit', () => { clearTimeout(t); res(); });
  });
  // the perl wrapper exec()s godot, so the pid is godot's own
}

// ─── MCP client ────────────────────────────────────────────────

const PROJECT_TOOLS = new Set(['scene', 'script', 'uid', 'qa', 'game', 'tilemap', 'runtime', 'validation', 'analysis', 'screenshot', 'project', 'runtime_assert', 'translation', 'ui', 'audit']);

export interface CallResult { raw: string; json: ReturnType<typeof JSON.parse>; isError: boolean; images: { data: string; mimeType: string }[] }

export class Mcp {
  client!: Client;
  transport!: StdioClientTransport;
  stderr: string[] = [];

  async start(extraEnv: Record<string, string> = {}): Promise<void> {
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      GODOT_MCP_MODE: 'editor',
      GODOT_EDITOR_PORT: String(EDITOR_PORT),
      ALLOWED_PROJECT_PATHS: LAB,
      GODOT_MCP_PROFILE: process.env.STALOPXA_PROFILE ?? 'stalopxa',
      GODOT_MCP_PRIVILEGED_GROUPS: 'code-execution',
      GODOT_MCP_ALLOW_UNSAFE: 'true',
      GODOT_MCP_ALLOW_UNSAFE_CONFIRM: 'true',
      GODOT_PATH: godotPath(),
      // the bridge's first connection otherwise opens a Terminal.app window with the dashboard,
      // one per server process — they pile up over runs
      GODOT_MCP_NO_DASHBOARD: '1',
      ...extraEnv,
    };
    this.transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(REPO, 'build', 'index.js')],
      env,
      stderr: 'pipe',
      cwd: LAB,
    });
    this.client = new Client({ name: 'stalopxa-acceptance', version: '1.0.0' });
    await this.client.connect(this.transport);
    this.transport.stderr?.on('data', (d: Buffer) => { this.stderr.push(String(d)); if (this.stderr.length > 2000) this.stderr.shift(); });
    if (env.GODOT_MCP_MODE === 'editor') await this.waitEditor();
  }

  /** The server dials the editor asynchronously after start: wait for the link. */
  async waitEditor(timeoutMs = 30_000): Promise<void> {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const r = await this.raw('godot_get_context', { include_scene: false });
      if (r.json?.data?.mode === 'editor' && r.json?.data?.connections?.editor?.connected) return;
      await new Promise((res) => setTimeout(res, 500));
    }
    throw new Error('server never connected to the lab editor');
  }

  async stop(): Promise<void> {
    try { await this.client?.close(); } catch { /* ignore */ }
  }

  async listToolNames(): Promise<string[]> {
    const r = await this.client.listTools();
    return r.tools.map((t) => t.name);
  }

  async listTools() {
    return (await this.client.listTools()).tools;
  }

  /** Call a tool; follow a confirmation_token through confirm_and_execute. */
  async call(tool: string, args: Record<string, unknown>, timeoutMs = 180_000): Promise<CallResult> {
    if (PROJECT_TOOLS.has(tool) && args.project_path === undefined) args = { project_path: LAB, ...args };
    let res = await this.raw(tool, args, timeoutMs);
    // the server allows 5 confirmation tokens per second; a real client retries
    for (let i = 0; i < 10 && res.json?.error_code === 'RATE_LIMIT'; i++) {
      await new Promise((r) => setTimeout(r, 1100));
      res = await this.raw(tool, args, timeoutMs);
    }
    if (res.json && typeof res.json === 'object' && res.json.requires_confirmation && res.json.confirmation_token) {
      res = await this.raw('confirm_and_execute', { token: res.json.confirmation_token }, timeoutMs);
    }
    return res;
  }

  async raw(tool: string, args: Record<string, unknown>, timeoutMs = 180_000): Promise<CallResult> {
    appendFileSync(CALLS_LOG, [tool, args.action ?? '', args.method ?? ''].join('\t') + '\n');
    const r = await this.client.callTool({ name: tool, arguments: args }, { timeout: timeoutMs });
    const texts: string[] = (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text);
    const text = texts.filter((t) => !t.startsWith('_duration_ms:')).join('\n');
    let json: CallResult["json"];
    for (const t of texts) {
      try { json = JSON.parse(t); break; } catch { /* not json */ }
    }
    const images = (r.content ?? []).filter((c) => c.type === 'image').map((c) => ({ data: c.data, mimeType: c.mimeType }));
    return { raw: text, json, isError: r.isError === true, images };
  }
}

/** True when a tool answer is a failure in any of the server's shapes. */
export function isFailure(r: CallResult): boolean {
  if (r.isError) return true;
  const j = r.json;
  if (!j || typeof j !== 'object') return false;
  if (j.success === false || j.ok === false) return true;
  if (j.error || j.error_code) return true;
  return false;
}
