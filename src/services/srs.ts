import { UserProgress, VocabularyItem } from '../types/vocab';

const DAY_MS = 24 * 60 * 60 * 1000;

export function createInitialProgress(vocabId: string): UserProgress {
  return {
    vocabId,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    nextReviewAt: 0,
    quizPassCount: 0,
    quizFailCount: 0,
    isFavorite: false,
    updatedAt: Date.now(),
  };
}

export function toggleFavoriteProgress(
  prev: UserProgress | undefined,
  vocabId: string,
): UserProgress {
  const base = prev ?? createInitialProgress(vocabId);
  return {
    ...base,
    isFavorite: !base.isFavorite,
    updatedAt: Date.now(),
  };
}

/**
 * Update SM-2 SRS progress after a quiz attempt.
 */
export function updateProgressAfterQuiz(
  prev: UserProgress | undefined,
  vocabId: string,
  passed: boolean,
): UserProgress {
  const base = prev ?? createInitialProgress(vocabId);
  const now = Date.now();

  if (!passed) {
    return {
      ...base,
      repetitions: 0,
      intervalDays: 1,
      easeFactor: Math.max(1.3, Number((base.easeFactor - 0.2).toFixed(2))),
      nextReviewAt: now + DAY_MS,
      quizFailCount: base.quizFailCount + 1,
      updatedAt: now,
    };
  }

  const nextReps = base.repetitions + 1;
  let nextInterval = 1;
  if (nextReps === 1) {
    nextInterval = 1;
  } else if (nextReps === 2) {
    nextInterval = 3;
  } else {
    nextInterval = Math.round(base.intervalDays * base.easeFactor);
  }

  return {
    ...base,
    repetitions: nextReps,
    intervalDays: Math.max(1, nextInterval),
    easeFactor: Math.min(2.8, Number((base.easeFactor + 0.05).toFixed(2))),
    nextReviewAt: now + Math.max(1, nextInterval) * DAY_MS,
    quizPassCount: base.quizPassCount + 1,
    updatedAt: now,
  };
}

/**
 * Return due reviews first, followed by unstudied words.
 */
export function getDueVocabularies(
  vocabularies: VocabularyItem[],
  progressList: UserProgress[],
): VocabularyItem[] {
  const now = Date.now();
  const progressMap = new Map(progressList.map((p) => [p.vocabId, p]));

  const due: VocabularyItem[] = [];
  const fresh: VocabularyItem[] = [];

  for (const v of vocabularies) {
    const p = progressMap.get(v.id);
    if (!p) {
      fresh.push(v);
    } else if (p.nextReviewAt <= now) {
      due.push(v);
    }
  }

  due.sort((a, b) => {
    const pa = progressMap.get(a.id)!;
    const pb = progressMap.get(b.id)!;
    return pa.nextReviewAt - pb.nextReviewAt;
  });

  fresh.sort((a, b) => b.createdAt - a.createdAt);
  return [...due, ...fresh];
}

export type QuizMode = 'mc' | 'typing';

/**
 * Determine quiz mode: 4-choice MC until quizPassCount reaches threshold, then Hangul typing.
 */
export function getQuizModeForWord(
  progress: UserProgress | undefined,
  upgradeThreshold: number,
): QuizMode {
  const passes = progress?.quizPassCount ?? 0;
  return passes >= upgradeThreshold ? 'typing' : 'mc';
}
