// Final Build rules from Arrjack8847/learn-build-robot at 444ef548d5372ed2baf9de4aa48d02b331869cd3.
// Physical completion and checklist answers are self-reported, not independently verified.
export const TIME_LIMIT_SECONDS = 900;
export const CHECK_COUNT = 5;
export const PASS_CHECK_COUNT = 4;

export function evaluateFinalBuild(startedAt, finishedAt, checks, acknowledgedFinish) {
  if (!(startedAt instanceof Date) || !(finishedAt instanceof Date) ||
      !Number.isFinite(startedAt.getTime()) || !Number.isFinite(finishedAt.getTime()) ||
      finishedAt.getTime() < startedAt.getTime()) throw new Error('INVALID_CHALLENGE_TIME');
  if (!Array.isArray(checks) || checks.length !== CHECK_COUNT ||
      !checks.every(check => typeof check === 'boolean') ||
      typeof acknowledgedFinish !== 'boolean') throw new Error('INVALID_CHALLENGE_ASSESSMENT');
  const elapsedMs = finishedAt.getTime() - startedAt.getTime();
  const elapsedSeconds = Math.ceil(elapsedMs / 1000);
  const overtimeSeconds = Math.max(0, elapsedSeconds - TIME_LIMIT_SECONDS);
  const criteriaMet = checks.filter(Boolean).length;
  return {
    timeLimitSeconds: TIME_LIMIT_SECONDS,
    elapsedSeconds, overtimeSeconds, criteriaMet,
    passed: acknowledgedFinish && criteriaMet >= PASS_CHECK_COUNT &&
      elapsedMs <= TIME_LIMIT_SECONDS * 1000,
    assessment: { checks: [...checks], acknowledgedFinish, selfReported: true }
  };
}
