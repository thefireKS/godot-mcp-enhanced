// Error text in editor/middleware catches: the reason reaches the client (a bare
// "Internal error" hid every cause), with the user's home directory redacted to "~".
import { describe, it, expect, vi } from 'vitest';

// mock logger(避免真实文件 IO + 测试隔离;debug/error 调用应为 no-op)
vi.mock('../../src/core/logger.js', () => ({
  getLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { EditorToolExecutor } from '../../src/core/EditorToolExecutor.js';
import { executeMiddleware } from '../../src/core/middleware.js';
import type { EditorConnection } from '../../src/core/EditorConnection.js';
import type { DispatchContext, HandlerResult } from '../../src/types.js';

/** 构造一个 conn.request 总 reject 给定错误的 stub EditorConnection。 */
function makeConn(rejectErr: unknown): EditorConnection {
  return {
    request: vi.fn().mockRejectedValue(rejectErr),
    onNotification: vi.fn(),
    offNotification: vi.fn(),
    addOnDisconnectHandler: vi.fn(),
    addOnReconnectHandler: vi.fn(),
  } as unknown as EditorConnection;
}

describe('editor/middleware catches: reason reaches the client, home redacted', () => {
  it('EditorToolExecutor 主 catch(非连接错误): the reason is kept, home path redacted', async () => {
    const msg = 'res://scenes/main.gd:42 - Parse Error: undefined var at /Users/alice/proj';
    const executor = new EditorToolExecutor(makeConn(new Error(msg)));
    const result = await executor.execute('add_node', { node_path: 'root', node_type: 'Node', node_name: 'X' });
    const text = (result.content?.[0] as { text?: string } | undefined)?.text ?? '';
    expect(text).toContain('Parse Error: undefined var');
    expect(text).toContain('res://scenes/main.gd:42');
    expect(text).not.toContain('alice');
  });

  it('EditorToolExecutor sync_start catch: reason kept, home path redacted', async () => {
    const msg = 'cannot open /home/bob/internal_path.gd';
    const executor = new EditorToolExecutor(makeConn(new Error(msg)));
    const result = await executor.execute('editor', { action: 'sync_start' });
    const text = (result.content?.[0] as { text?: string } | undefined)?.text ?? '';
    expect(text).toContain('internal_path.gd');
    expect(text).not.toContain('bob');
  });

  it('EditorToolExecutor 连接错误(回归): 保留连接语义 + editor_disconnected/do_not_retry 标志', async () => {
    // 连接错误 message 是连接语义(非 PII),允许外传;关键是降级标志不被 PII 修复破坏
    const err = Object.assign(new Error('Disconnected from editor'), { code: 'NOT_CONNECTED' });
    const executor = new EditorToolExecutor(makeConn(err));
    const result = await executor.execute('add_node', { node_path: 'root', node_type: 'Node', node_name: 'X' });
    const parsed = JSON.parse((result.content?.[0] as { text?: string } | undefined)?.text ?? '{}');
    expect(result.isError).toBe(true);
    expect(parsed.editor_disconnected).toBe(true);
    expect(parsed.do_not_retry).toBe(true);
  });

  it('middleware executeTool 兜底 catch: reason kept, home path redacted', async () => {
    const msg = 'res://bar/fail.gd:1 failed in C:\\Users\\carol\\game';
    const ctx: DispatchContext = {
      toolName: 'script',
      args: {},
      startTime: 0,
      phase: 'before',
      traceId: 't1',
    };
    const throwFn = async (): Promise<HandlerResult> => { throw new Error(msg); };
    const result = await executeMiddleware([], ctx, throwFn);
    const text = (result.content?.[0] as { text?: string } | undefined)?.text ?? '';
    expect(text).toContain('res://bar/fail.gd:1');
    expect(text).not.toContain('carol');
  });
});
