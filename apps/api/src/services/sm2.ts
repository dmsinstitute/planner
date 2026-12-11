import type { FlashcardReviewGrade } from "@dms/shared";

/** easeFactor stored as millipoints (2500 = 2.5). */
export type Sm2State = {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
};

export function applySm2(
  state: Sm2State,
  grade: FlashcardReviewGrade,
  now = new Date(),
): Sm2State & { dueAt: string; lastReviewedAt: string } {
  let { easeFactor, intervalDays, repetitions } = state;
  const ease = easeFactor / 1000;

  if (grade === "again") {
    repetitions = 0;
    intervalDays = 0;
    easeFactor = Math.max(1300, Math.round((ease - 0.2) * 1000));
    const due = new Date(now.getTime() + 10 * 60 * 1000);
    return {
      easeFactor,
      intervalDays,
      repetitions,
      dueAt: due.toISOString(),
      lastReviewedAt: now.toISOString(),
    };
  }

  if (repetitions === 0) {
    intervalDays = 1;
  } else if (repetitions === 1) {
    intervalDays = grade === "hard" ? 2 : grade === "easy" ? 4 : 3;
  } else {
    const mult =
      grade === "hard" ? 1.2 : grade === "easy" ? Math.max(ease, 1.3) * 1.3 : ease;
    intervalDays = Math.max(1, Math.round(intervalDays * mult));
  }

  if (grade === "hard") {
    easeFactor = Math.max(1300, Math.round((ease - 0.15) * 1000));
  } else if (grade === "easy") {
    easeFactor = Math.round((ease + 0.15) * 1000);
  }

  repetitions += 1;
  const due = new Date(now);
  due.setDate(due.getDate() + intervalDays);
  return {
    easeFactor,
    intervalDays,
    repetitions,
    dueAt: due.toISOString(),
    lastReviewedAt: now.toISOString(),
  };
}
