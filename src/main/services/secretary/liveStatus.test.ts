import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllSecretaryLiveStatuses,
  clearSecretaryLiveStatus,
  getSecretaryLiveStatus,
  LIVE_STATUS_MAX_CHARS,
  setSecretaryLiveStatus,
} from './liveStatus';

describe('secretary liveStatus', () => {
  beforeEach(() => {
    clearAllSecretaryLiveStatuses();
  });

  it('规范化为单行并截断到上限，null 或纯空白清空', () => {
    const res = setSecretaryLiveStatus('s1', '  正在等\n  2 个 PR 跑 CI  ', 100);
    expect(res).toEqual({
      changed: true,
      status: { text: '正在等 2 个 PR 跑 CI', updatedAt: 100 },
    });
    expect(getSecretaryLiveStatus('s1')).toEqual({ text: '正在等 2 个 PR 跑 CI', updatedAt: 100 });

    const long = 'x'.repeat(LIVE_STATUS_MAX_CHARS + 20);
    const clipped = setSecretaryLiveStatus('s1', long, 200);
    expect(clipped.status?.text.length).toBe(LIVE_STATUS_MAX_CHARS + 1);

    expect(setSecretaryLiveStatus('s1', '   ', 300)).toEqual({ changed: true, status: null });
    expect(getSecretaryLiveStatus('s1')).toBeNull();
    expect(setSecretaryLiveStatus('s1', null, 400)).toEqual({ changed: false, status: null });
  });

  it('支持按秘书或全量清理', () => {
    setSecretaryLiveStatus('s1', 'working', 1);
    setSecretaryLiveStatus('s2', 'checking', 2);
    expect(clearSecretaryLiveStatus('s1')).toBe(true);
    expect(clearSecretaryLiveStatus('s1')).toBe(false);
    expect(getSecretaryLiveStatus('s1')).toBeNull();
    expect(getSecretaryLiveStatus('s2')?.text).toBe('checking');
    expect(clearAllSecretaryLiveStatuses()).toBe(true);
    expect(clearAllSecretaryLiveStatuses()).toBe(false);
  });
});
