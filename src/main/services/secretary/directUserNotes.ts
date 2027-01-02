import { isSecretaryFlushText } from '@shared/secretary/silence';
import { wrapUntrusted } from '@shared/secretary/transcript';
import type { SecretaryDirectUserNote, SecretaryDispatchFile } from '@shared/types/secretary';
import { projectAliasesFromSettings, secretaryProjectName } from './projectLabel';
import { sessionLabel } from './relay';
import { secretaryContext, secretaryContexts, secretaryIdOfConversation } from './secretaries';
import { SecretaryStore } from './store';

export const DIRECT_USER_NOTE_MAX_CHARS = 500;
export const DIRECT_USER_NOTES_LIMIT = 10;

function clipNoteText(text: string): string {
  const normalized = text.replace(/\s+/gu, ' ').trim();
  if (!normalized) return '(attachments only)';
  return normalized.length > DIRECT_USER_NOTE_MAX_CHARS
    ? `${normalized.slice(0, DIRECT_USER_NOTE_MAX_CHARS)}…`
    : normalized;
}

/** 记录用户直接发给被托管会话的一条消息摘要；不主动唤醒秘书，只保留最近 N 条 */
export function recordDirectUserNote(
  file: SecretaryDispatchFile,
  input: {
    id: string;
    conversationId: string;
    label: string;
    text: string;
    at: number;
  }
): boolean {
  const existing = file.directUserNotes ?? [];
  if (existing.some((entry) => entry.id === input.id)) return false;
  const note: SecretaryDirectUserNote = {
    id: input.id,
    conversationId: input.conversationId,
    label: input.label,
    text: clipNoteText(input.text),
    at: input.at,
  };
  file.directUserNotes = [...existing, note].slice(-DIRECT_USER_NOTES_LIMIT);
  return true;
}

/** 撤销接管或会话删除时移除未捎带的记录 */
export function dropDirectUserNotesFor(
  file: SecretaryDispatchFile,
  conversationId: string
): boolean {
  if (!file.directUserNotes?.length) return false;
  const kept = file.directUserNotes.filter((entry) => entry.conversationId !== conversationId);
  if (kept.length === file.directUserNotes.length) return false;
  file.directUserNotes = kept.length > 0 ? kept : undefined;
  return true;
}

/** 投递确认成功后移除已捎带的条目；保留期间新写入的条目 */
export function consumeDirectUserNotes(
  file: SecretaryDispatchFile,
  ids: readonly string[]
): boolean {
  if (!file.directUserNotes?.length || ids.length === 0) return false;
  const consumed = new Set(ids);
  const kept = file.directUserNotes.filter((entry) => !consumed.has(entry.id));
  if (kept.length === file.directUserNotes.length) return false;
  file.directUserNotes = kept.length > 0 ? kept : undefined;
  return true;
}

/** 格式化为系统注入块：正文包进 untrusted-content，避免用户内容闭合外层标签 */
export function formatDirectUserNotesBlock(notes: readonly SecretaryDirectUserNote[]): string {
  if (notes.length === 0) return '';
  const lines = notes.map(
    (note) =>
      `- [session:${note.conversationId}] ${note.label}: ${wrapUntrusted(
        `user-direct:${note.conversationId}`,
        note.text
      )}`
  );
  return [
    '<secretary-user-direct>',
    'The user wrote directly to sessions you track and reads the replies there. Take what they said into account in future decisions, but do not answer, repeat, or relay these messages unless asked:',
    ...lines,
    '</secretary-user-direct>',
  ].join('\n');
}

/** 用户向普通会话发消息后，如该会话由某位秘书派出/接管，则记入待捎带列表（静默，不唤醒） */
export function recordUserDirectMessageToTrackedSession(input: {
  conversationId: string;
  text: string;
  id: string;
  title?: string;
  projectId?: string;
  projectPath?: string;
  projectName?: string;
  settings?: unknown;
}): void {
  const aliases = input.settings ? projectAliasesFromSettings(input.settings) : {};
  const now = Date.now();
  for (const ctx of secretaryContexts()) {
    const store = new SecretaryStore(ctx.dir);
    const file = store.dispatch();
    const record = file.dispatched[input.conversationId];
    if (!record) continue;
    const projectName =
      input.projectId && input.projectPath
        ? secretaryProjectName(
            { projectId: input.projectId, canonicalPath: input.projectPath },
            aliases
          )
        : (input.projectName ?? '');
    const label = sessionLabel(projectName, input.title ?? '', input.conversationId);
    if (
      recordDirectUserNote(file, {
        id: input.id,
        conversationId: input.conversationId,
        label,
        text: input.text,
        at: now,
      })
    ) {
      store.saveDispatch(file);
    }
  }
}

/**
 * 准备捎带到秘书本条消息尾部的 <secretary-user-direct> 块；
 * 调用方在 prompt/steer 返回 ok:true 后再调用 commit() 消费，失败则保留待下次重捎。
 */
export function prepareDirectUserNotesForSecretary(
  secretaryConversationId: string,
  baseText: string
): { text: string; commit: () => void } {
  if (isSecretaryFlushText(baseText)) return { text: baseText, commit: () => {} };
  const secretaryId = secretaryIdOfConversation(secretaryConversationId);
  if (!secretaryId) return { text: baseText, commit: () => {} };
  const ctx = secretaryContext(secretaryId);
  if (!ctx) return { text: baseText, commit: () => {} };
  const store = new SecretaryStore(ctx.dir);
  const notes = store.dispatch().directUserNotes;
  if (!notes?.length) return { text: baseText, commit: () => {} };
  const ids = notes.map((entry) => entry.id);
  const block = formatDirectUserNotesBlock(notes);
  const text = baseText.trim().length > 0 ? `${baseText}\n\n${block}` : block;
  return {
    text,
    commit: () => {
      const latest = store.dispatch();
      if (consumeDirectUserNotes(latest, ids)) store.saveDispatch(latest);
    },
  };
}
