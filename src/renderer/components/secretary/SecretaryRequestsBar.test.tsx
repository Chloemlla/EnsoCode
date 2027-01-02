import type { ApprovalRequestInfo, AskRequestInfo } from '@shared/types/agent';
import type { SecretaryState } from '@shared/types/secretary';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n', () => ({ useI18n: () => ({ t: (k: string) => k, locale: 'zh' }) }));
vi.mock('@/components/chat/ApprovalBar', () => ({ ApprovalBar: () => null }));
vi.mock('@/components/chat/AskBar', () => ({ AskBar: () => null }));
vi.mock('@/stores/secretary', () => ({
  secretaryIdOfProject: () => 'sec-1',
  useSecretaryStore: () => ({}),
}));
vi.mock('@/stores/secretaryReturn', () => ({ openSessionFromSecretary: vi.fn() }));
vi.mock('@/stores/sessions', () => ({ useSessionsStore: () => ({}) }));

import { collectSecretaryRequestItems } from './SecretaryRequestsBar';

function baseSecretary(overrides: Partial<SecretaryState> = {}): SecretaryState {
  return {
    secretaryId: 'sec-1',
    enabled: true,
    projectId: 'proj-sec',
    profile: null,
    persona: '',
    board: { needsYou: [], running: [], done: [], todos: [] },
    proposals: {},
    takeovers: [],
    ...overrides,
  };
}

const approval = (id: string, phase?: 'reviewing'): ApprovalRequestInfo =>
  ({
    requestId: id,
    tool: 'bash',
    kind: 'command',
    summary: `run ${id}`,
    ...(phase ? { phase } : {}),
  }) as ApprovalRequestInfo;

const ask = (id: string, opts: { relay?: boolean; answered?: boolean } = {}): AskRequestInfo =>
  ({
    requestId: id,
    question: `Question ${id}`,
    ...(opts.relay ? { relay: { name: '阿秘' } } : {}),
    ...(opts.answered ? { answered: { by: 'user', answer: 'yes' } } : {}),
  }) as AskRequestInfo;

describe('collectSecretaryRequestItems', () => {
  it('汇总审批、已放行的 ask-relay 与秘书非阻塞提问，忽略未放行的 ask-relay 与 reviewing 审批', () => {
    const secretary = baseSecretary({
      takeovers: [
        {
          conversationId: 'c1',
          projectId: 'p1',
          projectName: 'App',
          title: 'Fix auth',
          grantedAt: 1,
          via: 'proposal',
          secretaryConversationId: 'sec-conv',
        },
      ],
      escalatedAsks: [
        { conversationId: 'c1', askId: 'ask-esc', note: '需要拍板', escalatedAt: 20 },
      ],
      questions: [
        {
          id: 'secq-1',
          secretaryConversationId: 'sec-conv',
          question: '是否合并到 main？',
          options: ['合并', '暂缓'],
          createdAt: 30,
        },
      ],
    });

    const conversations = {
      c1: {
        id: 'c1',
        title: 'Fix auth',
        pendingApprovals: [approval('ap-1'), approval('ap-rev', 'reviewing')],
        pendingAsks: [
          ask('ask-hidden', { relay: true }),
          ask('ask-esc', { relay: true }),
          ask('ask-direct'),
          ask('ask-done', { answered: true }),
        ],
      },
      unrelated: {
        id: 'unrelated',
        title: 'Other',
        pendingApprovals: [approval('ap-other')],
      },
    };

    const items = collectSecretaryRequestItems(secretary, conversations, 'Untitled');
    expect(items.map((item) => item.key)).toEqual([
      'approval:c1:ap-1',
      'ask:c1:ask-esc',
      'ask:c1:ask-direct',
      'question:secq-1',
    ]);
    expect(items[1]?.kind === 'ask' ? items[1].note : undefined).toBe('需要拍板');
  });
});
