import type { SecretaryDispatchFile, SecretaryUserQuestion } from '@shared/types/secretary';

export const QUESTION_TEXT_MAX_CHARS = 500;
export const QUESTION_OPTIONS_MAX = 4;
export const QUESTION_OPTION_MAX_CHARS = 80;
export const QUESTIONS_MAX = 10;

export function postSecretaryQuestion(
  file: SecretaryDispatchFile,
  input: {
    id: string;
    secretaryConversationId: string;
    question: string;
    options?: readonly string[];
    createdAt: number;
  }
): { ok: true; question: SecretaryUserQuestion } | { ok: false; error: string } {
  const question = input.question.trim();
  if (!question) return { ok: false, error: 'invalid arguments: "question" is required' };
  if (question.length > QUESTION_TEXT_MAX_CHARS) {
    return {
      ok: false,
      error: `invalid arguments: "question" is ${question.length} characters, max ${QUESTION_TEXT_MAX_CHARS}`,
    };
  }
  const options = (input.options ?? [])
    .map((opt) => opt.replace(/\s+/gu, ' ').trim())
    .filter(Boolean)
    .slice(0, QUESTION_OPTIONS_MAX)
    .map((opt) =>
      opt.length > QUESTION_OPTION_MAX_CHARS ? `${opt.slice(0, QUESTION_OPTION_MAX_CHARS)}…` : opt
    );
  const item: SecretaryUserQuestion = {
    id: input.id,
    secretaryConversationId: input.secretaryConversationId,
    question,
    ...(options.length > 0 ? { options } : {}),
    createdAt: input.createdAt,
  };
  const existing = (file.questions ?? []).filter((entry) => entry.id !== input.id);
  file.questions = [...existing, item].slice(-QUESTIONS_MAX);
  return { ok: true, question: item };
}

export function removeSecretaryQuestion(file: SecretaryDispatchFile, questionId: string): boolean {
  if (!file.questions?.length) return false;
  const kept = file.questions.filter((entry) => entry.id !== questionId);
  if (kept.length === file.questions.length) return false;
  file.questions = kept.length > 0 ? kept : undefined;
  return true;
}
