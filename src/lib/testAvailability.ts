import type { Quiz, QuizAttempt } from '../types';

export type TestAccessState = 'open' | 'upcoming' | 'expired' | 'limit_reached';

export interface TestAccessStatus {
  allowed: boolean;
  status: TestAccessState;
  badgeLabel: string;
  detail: string;
  attemptsUsed: number;
  maxAttempts: number | null;
  availableFromDate: Date | null;
  availableUntilDate: Date | null;
}

function parseValidDate(value?: string): Date | null {
  if (!value || typeof value !== 'string') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatWindowDateTime(date: Date): string {
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getTestAccessStatus(
  quiz: Quiz,
  attempts: QuizAttempt[] = [],
  userId?: string,
  nowMs: number = Date.now(),
  bypassForStaff: boolean = false
): TestAccessStatus {
  const matchingAttempts = attempts.filter(
    (a) => a.quizId === quiz.id && (!userId || !a.userId || a.userId === userId)
  );
  const attemptsUsed = matchingAttempts.length;
  const rawMax = Number(quiz.maxAttempts);
  const maxAttempts = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : null;

  const availableFromDate = parseValidDate(quiz.availableFrom);
  const availableUntilDate = parseValidDate(quiz.availableUntil);

  if (availableFromDate && nowMs < availableFromDate.getTime()) {
    const label = `Opens ${formatWindowDateTime(availableFromDate)}`;
    return {
      allowed: bypassForStaff,
      status: 'upcoming',
      badgeLabel: label,
      detail: `This test window opens on ${formatWindowDateTime(availableFromDate)}.`,
      attemptsUsed,
      maxAttempts,
      availableFromDate,
      availableUntilDate,
    };
  }

  if (availableUntilDate && nowMs > availableUntilDate.getTime()) {
    const label = `Closed ${formatWindowDateTime(availableUntilDate)}`;
    return {
      allowed: bypassForStaff,
      status: 'expired',
      badgeLabel: 'Closed',
      detail: `This test window closed on ${formatWindowDateTime(availableUntilDate)}.`,
      attemptsUsed,
      maxAttempts,
      availableFromDate,
      availableUntilDate,
    };
  }

  if (maxAttempts !== null && attemptsUsed >= maxAttempts) {
    return {
      allowed: bypassForStaff,
      status: 'limit_reached',
      badgeLabel: `${attemptsUsed}/${maxAttempts} used`,
      detail: `You have reached the limit of ${maxAttempts} ${maxAttempts === 1 ? 'attempt' : 'attempts'}.`,
      attemptsUsed,
      maxAttempts,
      availableFromDate,
      availableUntilDate,
    };
  }

  let badgeLabel = 'Open';
  if (availableUntilDate) {
    badgeLabel = `Closes ${formatWindowDateTime(availableUntilDate)}`;
  } else if (maxAttempts !== null) {
    badgeLabel = `${attemptsUsed}/${maxAttempts} attempts`;
  }

  const detail = maxAttempts !== null
    ? `${maxAttempts - attemptsUsed} attempt${maxAttempts - attemptsUsed === 1 ? '' : 's'} remaining.`
    : availableUntilDate
      ? `Submit before ${formatWindowDateTime(availableUntilDate)}.`
      : 'Available anytime.';

  return {
    allowed: true,
    status: 'open',
    badgeLabel,
    detail,
    attemptsUsed,
    maxAttempts,
    availableFromDate,
    availableUntilDate,
  };
}
