import type { ApprovalRequestInfo, AskRequestInfo } from '@shared/types/agent';
import type { SecretaryState, SecretaryUserQuestion } from '@shared/types/secretary';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageCircleQuestion,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ApprovalBar } from '@/components/chat/ApprovalBar';
import { AskBar } from '@/components/chat/AskBar';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { secretaryIdOfProject, useSecretaryStore } from '@/stores/secretary';
import { openSessionFromSecretary } from '@/stores/secretaryReturn';
import { useSessionsStore } from '@/stores/sessions';

export type SecretaryRequestItem =
  | {
      key: string;
      kind: 'approval';
      conversationId: string;
      title: string;
      approval: ApprovalRequestInfo;
    }
  | {
      key: string;
      kind: 'ask';
      conversationId: string;
      title: string;
      ask: AskRequestInfo;
      note?: string;
    }
  | {
      key: string;
      kind: 'question';
      question: SecretaryUserQuestion;
    };

interface SessionSnapshot {
  id: string;
  projectId?: string;
  title?: string;
  secretaryOrigin?: { secretaryConversationId: string };
  pendingApprovals?: ApprovalRequestInfo[];
  pendingAsks?: AskRequestInfo[];
}

/** 收集当前秘书名下所有待用户处理的卡片：子会话审批、已放行直答的子会话提问、秘书非阻塞提问卡 */
export function collectSecretaryRequestItems(
  secretary: Pick<
    SecretaryState,
    'board' | 'takeovers' | 'escalatedAsks' | 'questions' | 'projectId'
  >,
  conversations: Readonly<Record<string, SessionSnapshot>>,
  fallbackTitle: string
): SecretaryRequestItem[] {
  const trackedIds = new Set<string>();
  for (const card of secretary.board.running) {
    if (card.kind === 'session') trackedIds.add(card.conversationId);
  }
  for (const card of secretary.board.needsYou) {
    if (card.kind === 'session') trackedIds.add(card.conversationId);
  }
  for (const takeover of secretary.takeovers) trackedIds.add(takeover.conversationId);
  const escalatedByKey = new Map<string, { note?: string; escalatedAt: number }>();
  for (const entry of secretary.escalatedAsks ?? []) {
    trackedIds.add(entry.conversationId);
    escalatedByKey.set(`${entry.conversationId}|${entry.askId}`, {
      ...(entry.note ? { note: entry.note } : {}),
      escalatedAt: entry.escalatedAt,
    });
  }
  if (secretary.projectId) {
    for (const conv of Object.values(conversations)) {
      const secConvId = conv.secretaryOrigin?.secretaryConversationId;
      if (secConvId && conversations[secConvId]?.projectId === secretary.projectId) {
        trackedIds.add(conv.id);
      }
    }
  }

  const approvals: SecretaryRequestItem[] = [];
  const asks: SecretaryRequestItem[] = [];
  for (const conversationId of trackedIds) {
    const conv = conversations[conversationId];
    if (!conv) continue;
    const title = conv.title?.trim() || fallbackTitle;
    for (const approval of conv.pendingApprovals ?? []) {
      if (approval.phase === 'reviewing') continue;
      approvals.push({
        key: `approval:${conversationId}:${approval.requestId}`,
        kind: 'approval',
        conversationId,
        title,
        approval,
      });
    }
    for (const ask of conv.pendingAsks ?? []) {
      if (ask.answered) continue;
      const escalated = escalatedByKey.get(`${conversationId}|${ask.requestId}`);
      // 尚未由秘书放行的 ask-relay 留给秘书先判断是否代答；已放行或非 relay 提问直接展示
      if (ask.relay && !escalated) continue;
      asks.push({
        key: `ask:${conversationId}:${ask.requestId}`,
        kind: 'ask',
        conversationId,
        title,
        ask,
        ...(escalated?.note ? { note: escalated.note } : {}),
      });
    }
  }

  const questions: SecretaryRequestItem[] = (secretary.questions ?? []).map((question) => ({
    key: `question:${question.id}`,
    kind: 'question',
    question,
  }));

  return [...approvals, ...asks, ...questions];
}

export interface SecretaryRequestsBarProps {
  projectId: string;
  onAnswerQuestion: (question: SecretaryUserQuestion, answer: string) => void;
}

/** 秘书输入框上方的统一阻塞聚合条：1/N 翻页处理子会话审批、放行提问与秘书非阻塞提问卡 */
export function SecretaryRequestsBar({ projectId, onAnswerQuestion }: SecretaryRequestsBarProps) {
  const { t } = useI18n();
  const secretaryId = secretaryIdOfProject(projectId) ?? undefined;
  const secretary = useSecretaryStore((state) =>
    secretaryId
      ? (state.states[secretaryId] ??
        (state.focusedId === secretaryId ? state.secretary : undefined) ??
        state.secretary)
      : state.secretary
  );
  const conversations = useSessionsStore((state) => state.conversations);
  const items = useMemo(
    () => collectSecretaryRequestItems(secretary, conversations, t('Untitled session')),
    [secretary, conversations, t]
  );

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [draftById, setDraftById] = useState<Record<string, string>>({});

  if (items.length === 0) return null;

  const activeIndex = Math.max(
    0,
    selectedKey ? items.findIndex((item) => item.key === selectedKey) : 0
  );
  const active = items[activeIndex] ?? items[0];
  const secretaryName = secretary.profile?.name?.trim() || t('Secretary');

  const step = (delta: number) => {
    const next = Math.min(items.length - 1, Math.max(0, activeIndex + delta));
    setSelectedKey(items[next]?.key ?? null);
    setCollapsed(false);
  };

  const submitQuestion = (question: SecretaryUserQuestion, rawAnswer: string) => {
    const answer = rawAnswer.trim();
    if (!answer) return;
    setDraftById((prev) => {
      const { [question.id]: _, ...rest } = prev;
      return rest;
    });
    onAnswerQuestion(question, answer);
    void window.electronAPI.secretary.dismissQuestion(question.id, secretaryId);
  };

  const dismissQuestion = (questionId: string) => {
    void window.electronAPI.secretary.dismissQuestion(questionId, secretaryId);
  };

  const HeaderIcon = active.kind === 'approval' ? ShieldAlert : MessageCircleQuestion;

  return (
    <section
      data-enso="secretary-requests-bar"
      aria-label={t('Pending requests')}
      className="mx-3 mb-1.5 flex flex-col overflow-hidden rounded-lg border border-warning/40 bg-card text-card-foreground"
    >
      <header className="flex min-h-8 items-center gap-1.5 px-2.5 py-1 text-xs">
        <HeaderIcon aria-hidden className="size-3.5 shrink-0 text-warning" />
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {active.kind === 'question' ? (
            <span className="truncate font-medium text-foreground">{secretaryName}</span>
          ) : (
            <button
              type="button"
              data-enso="secretary-request-open-session"
              onClick={() => openSessionFromSecretary(active.conversationId)}
              className="inline-flex min-w-0 items-center gap-1 font-medium text-foreground hover:underline"
              title={t('Open session')}
            >
              <span className="truncate">{active.title}</span>
              <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
            </button>
          )}
          {active.kind === 'ask' && active.note && (
            <span
              data-enso="secretary-request-note"
              className="truncate rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
              title={active.note}
            >
              {active.note}
            </span>
          )}
        </div>

        {items.length > 1 && (
          <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground tabular-nums">
            <button
              type="button"
              aria-label={t('Previous request')}
              disabled={activeIndex === 0}
              onClick={() => step(-1)}
              className="flex size-5 items-center justify-center rounded hover:bg-muted disabled:opacity-40"
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <span data-enso="secretary-request-counter">
              {activeIndex + 1} / {items.length}
            </span>
            <button
              type="button"
              aria-label={t('Next request')}
              disabled={activeIndex === items.length - 1}
              onClick={() => step(1)}
              className="flex size-5 items-center justify-center rounded hover:bg-muted disabled:opacity-40"
            >
              <ChevronRight className="size-3.5" />
            </button>
          </span>
        )}

        <button
          type="button"
          data-enso="secretary-requests-toggle"
          aria-label={collapsed ? t('Expand pending requests') : t('Collapse pending requests')}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
          className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronDown className={cn('size-3.5 transition-transform', collapsed && '-rotate-90')} />
        </button>

        {active.kind === 'question' && (
          <button
            type="button"
            data-enso="secretary-question-dismiss"
            aria-label={t('Dismiss question')}
            onClick={() => dismissQuestion(active.question.id)}
            className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </header>

      {!collapsed && (
        <div className="border-t border-border/60">
          {active.kind === 'approval' && (
            <ApprovalBar
              approvals={[active.approval]}
              onRespond={(requestId, decision) =>
                void window.electronAPI.agent.respondApproval(
                  active.conversationId,
                  requestId,
                  decision
                )
              }
            />
          )}
          {active.kind === 'ask' && (
            <AskBar
              asks={[active.ask]}
              autoFocus={false}
              onAnswer={(requestId, answer) =>
                void window.electronAPI.agent.respondAsk(active.conversationId, requestId, answer)
              }
            />
          )}
          {active.kind === 'question' && (
            <div
              data-enso="secretary-question-body"
              className="flex flex-col gap-2 px-3 py-2 text-xs"
            >
              <p className="whitespace-pre-wrap text-foreground">{active.question.question}</p>
              {active.question.options && active.question.options.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {active.question.options.map((option) => (
                    <button
                      key={option}
                      type="button"
                      data-enso="secretary-question-option"
                      onClick={() => submitQuestion(active.question, option)}
                      className="rounded-md border border-border bg-muted/60 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted"
                    >
                      {option}
                    </button>
                  ))}
                </div>
              )}
              <form
                className="flex items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitQuestion(active.question, draftById[active.question.id] ?? '');
                }}
              >
                <input
                  type="text"
                  data-enso="secretary-question-input"
                  value={draftById[active.question.id] ?? ''}
                  onChange={(event) =>
                    setDraftById((prev) => ({
                      ...prev,
                      [active.question.id]: event.target.value,
                    }))
                  }
                  placeholder={t('Type your reply…')}
                  className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <button
                  type="submit"
                  aria-label={t('Send reply')}
                  disabled={!(draftById[active.question.id] ?? '').trim()}
                  className="flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <Send className="size-3" />
                  {t('Reply')}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
