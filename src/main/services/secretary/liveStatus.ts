import type { SecretaryLiveStatus } from '@shared/types/secretary';

export const LIVE_STATUS_MAX_CHARS = 80;

const statuses = new Map<string, SecretaryLiveStatus>();

export function normalizeLiveStatus(text: string | null | undefined): string | null {
  if (typeof text !== 'string') return null;
  const singleLine = text.replace(/\s+/gu, ' ').trim();
  if (!singleLine) return null;
  return singleLine.length > LIVE_STATUS_MAX_CHARS
    ? `${singleLine.slice(0, LIVE_STATUS_MAX_CHARS)}…`
    : singleLine;
}

/** 更新或清空某位秘书的一句话实时状态；返回是否发生变化 */
export function setSecretaryLiveStatus(
  secretaryId: string,
  text: string | null,
  now = Date.now()
): { changed: boolean; status: SecretaryLiveStatus | null } {
  const normalized = normalizeLiveStatus(text);
  const previous = statuses.get(secretaryId) ?? null;
  if (normalized === null) {
    if (!previous) return { changed: false, status: null };
    statuses.delete(secretaryId);
    return { changed: true, status: null };
  }
  const next: SecretaryLiveStatus = { text: normalized, updatedAt: now };
  statuses.set(secretaryId, next);
  return { changed: previous?.text !== normalized, status: next };
}

export function getSecretaryLiveStatus(secretaryId: string): SecretaryLiveStatus | null {
  return statuses.get(secretaryId) ?? null;
}

export function clearSecretaryLiveStatus(secretaryId: string): boolean {
  return statuses.delete(secretaryId);
}

export function clearAllSecretaryLiveStatuses(): boolean {
  if (statuses.size === 0) return false;
  statuses.clear();
  return true;
}
