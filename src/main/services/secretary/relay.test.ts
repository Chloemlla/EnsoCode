import type { SecretaryDispatchFile } from '@shared/types/secretary';
import { describe, expect, it } from 'vitest';
import { closeRelayAsk, escalateRelayAsk, listEscalatedRelays, openRelayAsk } from './relay';

function emptyFile(): SecretaryDispatchFile {
  return { version: 1, dispatched: {}, named: [], proposals: {}, outbox: [] };
}

describe('secretary relay escalation', () => {
  it('放行挂起的 ask-relay 并保留附注，已收尾或超时则拒绝', () => {
    const file = emptyFile();
    openRelayAsk(
      file,
      {
        conversationId: 'c1',
        askId: 'a1',
        question: '是否强推？',
        options: ['允许', '拒绝'],
        expiresAt: 1_000,
        label: 'App · PR',
      },
      100
    );
    expect(listEscalatedRelays(file)).toEqual([]);

    const escalated = escalateRelayAsk(
      file,
      { conversationId: 'c1', askId: 'a1', note: '  涉及\n  强制推送  ' },
      200
    );
    expect(escalated.ok).toBe(true);
    expect(listEscalatedRelays(file)).toEqual([
      { conversationId: 'c1', askId: 'a1', note: '涉及 强制推送', escalatedAt: 200 },
    ]);

    // 超时拒绝
    expect(escalateRelayAsk(file, { conversationId: 'c1', askId: 'a1' }, 1_000)).toEqual({
      ok: false,
      error: 'timed-out',
    });

    // 用户直接回答后从 escalated 列表消失且不可再放行
    closeRelayAsk(
      file,
      { conversationId: 'c1', askId: 'a1', by: 'user', answer: '拒绝' },
      300,
      'App'
    );
    expect(listEscalatedRelays(file)).toEqual([]);
    expect(escalateRelayAsk(file, { conversationId: 'c1', askId: 'a1' }, 400)).toEqual({
      ok: false,
      error: 'already-closed:user-answered',
    });
  });
});
