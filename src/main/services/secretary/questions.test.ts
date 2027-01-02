import type { SecretaryDispatchFile } from '@shared/types/secretary';
import { describe, expect, it } from 'vitest';
import {
  postSecretaryQuestion,
  QUESTION_OPTIONS_MAX,
  QUESTION_TEXT_MAX_CHARS,
  QUESTIONS_MAX,
  removeSecretaryQuestion,
} from './questions';

function emptyFile(): SecretaryDispatchFile {
  return { version: 1, dispatched: {}, named: [], proposals: {}, outbox: [] };
}

describe('secretary non-blocking questions', () => {
  it('校验问题非空与长度、最多保留 4 个选项与 10 张卡片', () => {
    const file = emptyFile();
    expect(
      postSecretaryQuestion(file, {
        id: 'q0',
        secretaryConversationId: 'sec-1',
        question: '   ',
        createdAt: 1,
      }).ok
    ).toBe(false);
    expect(
      postSecretaryQuestion(file, {
        id: 'q0',
        secretaryConversationId: 'sec-1',
        question: 'a'.repeat(QUESTION_TEXT_MAX_CHARS + 1),
        createdAt: 1,
      }).ok
    ).toBe(false);

    const posted = postSecretaryQuestion(file, {
      id: 'q1',
      secretaryConversationId: 'sec-1',
      question: '优先发哪个版本？',
      options: ['iOS', 'Android', 'Web', 'Desktop', 'Extra'],
      createdAt: 10,
    });
    expect(posted.ok).toBe(true);
    if (posted.ok) expect(posted.question.options).toHaveLength(QUESTION_OPTIONS_MAX);

    for (let i = 2; i <= QUESTIONS_MAX + 3; i++) {
      postSecretaryQuestion(file, {
        id: `q${i}`,
        secretaryConversationId: 'sec-1',
        question: `Q${i}`,
        createdAt: i * 10,
      });
    }
    expect(file.questions).toHaveLength(QUESTIONS_MAX);
    expect(file.questions?.[0]?.id).toBe('q4');

    expect(removeSecretaryQuestion(file, 'q4')).toBe(true);
    expect(removeSecretaryQuestion(file, 'q4')).toBe(false);
  });
});
