// 2026-08-11 P0-1: runtime_assert 4 action 行为测试
// 审查发现 assertNodeState/assertSceneStructure/assertScreenText/assertPerf 的 mismatch
// 计算零覆盖(仅 screenshot_diff 有 3 测试)。删掉 mismatch 逻辑不会让任何测试红 = 接线零验证
// (wiring-zero-verification-test-gap 教训复发)。本文件为 4 action 各补 happy/mismatch/error
// 路径,对齐 runtime-assert-screenshot-diff.test.ts 的 sendToBridge mock 范式。
//
// mock 策略:sendToBridge per-test mockResolvedValue,覆盖 4 action 的 bridge 调用:
//   node_state→get_node_properties / scene_structure→get_tree /
//   screen_text→find_ui_elements / perf→get_performance
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/tools/game-bridge.js', () => ({
  sendToBridge: vi.fn(),
  setBridgeProjectDir: vi.fn(),
}));

import { sendToBridge } from '../src/tools/game-bridge.js';
import { handleTool } from '../src/tools/runtime-assert.js';

const mockedBridge = vi.mocked(sendToBridge);

/** handleTool 返回的 ToolResult.content[0].text 解析为对象。 */
function parse(result: unknown): Record<string, unknown> {
  const r = result as { content: Array<{ text: string }> };
  return JSON.parse(r.content[0]!.text);
}

beforeEach(() => mockedBridge.mockReset());

// ── node_state ──────────────────────────────────────────────────────────────

describe('runtime-assert node_state (P0-1)', () => {
  it('happy: 所有属性匹配 → passed:true', async () => {
    mockedBridge.mockResolvedValue({ result: { health: 100, name: 'Player' } });
    const r = await handleTool('runtime_assert', { action: 'node_state', path: '/root/Player', expect: { health: 100, name: 'Player' } }, {} as never);
    const p = parse(r);
    expect(p.success).toBe(true);
    expect(p.passed).toBe(true);
    expect(p.action).toBe('node_state');
    expect((p.details as Record<string, unknown>).properties_checked).toBe(2);
  });

  it('mismatch: 数值超容差 + 对象不等 → passed:false + mismatch', async () => {
    mockedBridge.mockResolvedValue({ result: { health: 50, position: { x: 1 } } });
    const r = await handleTool('runtime_assert', { action: 'node_state', path: '/root/Player', expect: { health: 100, position: { x: 0 } }, tolerance: 5 }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, unknown>).health).toEqual({ expected: 100, actual: 50 });
    expect((p.mismatch as Record<string, unknown>).position).toEqual({ expected: { x: 0 }, actual: { x: 1 } });
  });

  it('error: bridge 返回 error → success:false + BRIDGE_ERROR', async () => {
    mockedBridge.mockResolvedValue({ error: { message: 'connection refused' } });
    const r = await handleTool('runtime_assert', { action: 'node_state', path: '/root/Player', expect: { health: 100 } }, {} as never);
    const p = parse(r);
    expect(p.success).toBe(false);
    expect(p.error_code).toBe('BRIDGE_ERROR');
  });

  it('error: 缺 path/expect → INVALID_PARAMS', async () => {
    const r = await handleTool('runtime_assert', { action: 'node_state' }, {} as never);
    const p = parse(r);
    expect(p.success).toBe(false);
    expect(p.error_code).toBe('INVALID_PARAMS');
  });

  // PR-1b 修复(PR-1a e2e 发现): 真 bridge get_node_properties 返回嵌套
  // {properties:{...}, node},原实现按平铺读 → actual 恒 undefined(断言恒误判)。
  // 此前单测全部 mock 平铺形态,真实 shape 从未被覆盖。
  it('node_state 兼容真 bridge 嵌套 shape {properties:{...}, node}(PR-1a e2e 发现)', async () => {
    mockedBridge.mockResolvedValueOnce({ result: { properties: { health: 100 }, node: '/root/P' } });
    const r = await handleTool('runtime_assert', { action: 'node_state', path: '/root/P', expect: { health: 100 } }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
  });

  it('嵌套 shape 属性不匹配 → FAILED mismatch actual 为真值(非 undefined)', async () => {
    mockedBridge.mockResolvedValueOnce({ result: { properties: { health: 50 }, node: '/root/P' } });
    const r = await handleTool('runtime_assert', { action: 'node_state', path: '/root/P', expect: { health: 100 } }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, { actual: unknown }>).health!.actual).toBe(50);
  });
});

// ── scene_structure ─────────────────────────────────────────────────────────

describe('runtime-assert scene_structure (P0-1)', () => {
  it('happy: 期望存在的节点在树中 → passed:true', async () => {
    mockedBridge.mockResolvedValue({ result: { nodes: [{ path: '/root/Main/Player' }, { path: '/root/Main/Enemy' }] } });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Main/Player' }] }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
    expect((p.details as Record<string, unknown>).nodes_checked).toBe(1);
  });

  it('happy: 期望缺席的节点不在树中 → passed:true', async () => {
    mockedBridge.mockResolvedValue({ result: { nodes: [{ path: '/root/Main/Player' }] } });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Main/Boss', absent: true }] }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
  });

  it('mismatch: 期望存在但实际 absent → passed:false', async () => {
    mockedBridge.mockResolvedValue({ result: { nodes: [{ path: '/root/Main/Player' }] } });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Main/Boss' }] }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, unknown>)['/root/Main/Boss']).toEqual({ expected: 'present', actual: 'absent' });
  });

  // F-3: 前缀命名冲突(Player vs PlayerHealth)不再假通过
  it('F-3: 前缀命名冲突 — /root/Main/Player 期望存在但树里只有 PlayerHealth → 不假通过', async () => {
    mockedBridge.mockResolvedValue({ result: { nodes: [{ path: '/root/Main/PlayerHealth' }] } });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Main/Player' }] }, {} as never);
    const p = parse(r);
    // 原 treeJson.includes('/root/Main/Player') 会匹配到 PlayerHealth 前缀 → 假通过;
    // 修复后应精确匹配 → passed:false
    expect(p.passed).toBe(false);
  });

  it('F-3: absent 前缀冲突 — PlayerHealth 在树里,期望 Player absent 不应误报 present', async () => {
    mockedBridge.mockResolvedValue({ result: { nodes: [{ path: '/root/Main/PlayerHealth' }] } });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Main/Player', absent: true }] }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
  });

  it('mismatch: 期望 absent 但实际 present → passed:false (N.1 子分支)', async () => {
    // 审查 N.1: runtime-assert.ts:176 内层 if(exists) mismatch[expected:absent,actual:present]
    // 原三个 scene_structure 测试只测 absent+!exists→pass 和 present+!exists→mismatch,
    // 漏了 absent+exists→mismatch(场景清理失败/残留节点应报警)。
    mockedBridge.mockResolvedValue({ result: { nodes: [{ path: '/root/Main/Boss' }] } });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Main/Boss', absent: true }] }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, unknown>)['/root/Main/Boss']).toEqual({ expected: 'absent', actual: 'present' });
  });

  // v0.30 修复回归:真 bridge 的 get_tree 返回 {scene, tree:[{children:[...]}]} 嵌套形态,
  // 原 collectPaths 只递归 children/nodes 键、不进 tree 键 → 真实环境恒空集(节点全判 absent)。
  // 此前所有 mock 均为 {nodes:[...]},真实 shape 从未被测试覆盖(qa e2e 实测暴露)。
  it('回归: 真 bridge shape {scene, tree:[...]} 的节点可被匹配(修复前恒 absent)', async () => {
    mockedBridge.mockResolvedValue({
      result: {
        scene: 'res://scenes/main.tscn',
        tree: [
          {
            children: [
              { name: 'MCPBridge', path: '/root/MCPBridge', type: 'Node' },
              { name: 'Root', path: '/root/Root', type: 'Node3D' },
            ],
            name: 'root', path: '/root', type: 'Window',
          },
        ],
      },
    });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Root' }] }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
  });

  it('回归: 真 bridge shape 下 absent 断言正常判定', async () => {
    mockedBridge.mockResolvedValue({
      result: { scene: 'res://scenes/main.tscn', tree: [{ name: 'root', path: '/root', type: 'Window', children: [{ name: 'Root', path: '/root/Root', type: 'Node3D' }] }] },
    });
    const r = await handleTool('runtime_assert', { action: 'scene_structure', nodes: [{ path: '/root/Ghost', absent: true }] }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
  });

  it('error: 缺 nodes → INVALID_PARAMS', async () => {
    const r = await handleTool('runtime_assert', { action: 'scene_structure' }, {} as never);
    const p = parse(r);    expect(p.success).toBe(false);
    expect(p.error_code).toBe('INVALID_PARAMS');
  });
});

// ── screen_text ─────────────────────────────────────────────────────────────

describe('runtime-assert screen_text (P0-1)', () => {
  it('happy: present=true 且文本找到 → passed:true', async () => {
    mockedBridge.mockResolvedValue({ result: [{ name: 'Label', text: 'Game Over' }] });
    const r = await handleTool('runtime_assert', { action: 'screen_text', text: 'Game Over' }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
    expect((p.details as Record<string, unknown>).found).toBe(true);
  });

  it('happy: present=false 且文本未找到 → passed:true', async () => {
    mockedBridge.mockResolvedValue({ result: [{ name: 'Label', text: 'Hello' }] });
    const r = await handleTool('runtime_assert', { action: 'screen_text', text: 'Game Over', present: false }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
    expect((p.details as Record<string, unknown>).found).toBe(false);
  });

  it('mismatch: present=true 但未找到 → passed:false', async () => {
    mockedBridge.mockResolvedValue({ result: [{ name: 'Label', text: 'Hello' }] });
    const r = await handleTool('runtime_assert', { action: 'screen_text', text: 'Game Over' }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, unknown>).text).toEqual({ expected: 'present', actual: 'absent' });
  });

  it('mismatch: present=false 但文本找到 → passed:false (N.2 输入组合)', async () => {
    // 审查 N.2: runtime-assert.ts:204-210 else 分支的 !present+found 输入组合未独立测
    // (原只测 present+!found 进 else)。补此覆盖防有人改 :204 为 if(found) return pass。
    mockedBridge.mockResolvedValue({ result: [{ name: 'Label', text: 'Game Over' }] });
    const r = await handleTool('runtime_assert', { action: 'screen_text', text: 'Game Over', present: false }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, unknown>).text).toEqual({ expected: 'absent', actual: 'present' });
  });

  it('error: 缺 text → INVALID_PARAMS', async () => {
    const r = await handleTool('runtime_assert', { action: 'screen_text' }, {} as never);
    const p = parse(r);
    expect(p.success).toBe(false);
    expect(p.error_code).toBe('INVALID_PARAMS');
  });
});

// ── perf ────────────────────────────────────────────────────────────────────

describe('runtime-assert perf (P0-1)', () => {
  it('happy: 指标在容差内 → passed:true', async () => {
    mockedBridge.mockResolvedValue({ result: { fps: 60, memory_mb: 100 } });
    const r = await handleTool('runtime_assert', { action: 'perf', baseline: { fps: 60, memory_mb: 100 } }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(true);
    expect((p.details as Record<string, unknown>).metrics_checked).toBe(2);
  });

  it('mismatch: 指标超默认 10% 容差 → passed:false (ratio=0.5)', async () => {
    mockedBridge.mockResolvedValue({ result: { fps: 30 } });
    const r = await handleTool('runtime_assert', { action: 'perf', baseline: { fps: 60 } }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, unknown>).fps).toEqual({ expected: '>= 60', actual: 30 });
  });

  it('mismatch: 指标缺失(actualVal 非 number)→ passed:false + actual=missing', async () => {
    mockedBridge.mockResolvedValue({ result: { fps: 60 } });
    const r = await handleTool('runtime_assert', { action: 'perf', baseline: { fps: 60, memory_mb: 100 } }, {} as never);
    const p = parse(r);
    expect(p.passed).toBe(false);
    expect((p.mismatch as Record<string, unknown>).memory_mb).toEqual({ expected: 100, actual: 'missing' });
  });

  it('error: 缺 baseline → INVALID_PARAMS', async () => {
    const r = await handleTool('runtime_assert', { action: 'perf' }, {} as never);
    const p = parse(r);
    expect(p.success).toBe(false);
    expect(p.error_code).toBe('INVALID_PARAMS');
  });
});
