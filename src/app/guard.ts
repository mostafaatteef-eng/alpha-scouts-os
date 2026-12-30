/**
 * A screen's read always ends in a state the screen can draw - including a read that never answers.
 *
 * The repository layer promises to answer with a result instead of throwing, and most of it keeps that promise. What
 * it cannot promise is the world around it: the client factory, a mapping over a row shape that changed, a session
 * that expired between two calls - and the request that is simply never answered. A screen that writes
 * `const result = await repo.read()` is one throw, or one silent request, away from keeping its spinner for ever. A
 * spinner is worse than an error, because it tells the reader their data is still coming when it is not.
 *
 * `guard` races the read against a deadline and returns the read's own answer, or `null` after handing the failure to
 * the screen. Every caller has to deal with the `null`, which is the point: the failure path cannot be forgotten by
 * accident. Measured on the promise-and-law screen on 30 December: 28 seconds on «جارٍ تحميل السجل…» before anything
 * changed. The deadline is what makes that a number with a ceiling.
 */
export const GUARD_TIMEOUT_MS = 12000;

export async function guard<T>(
  read: () => Promise<T>,
  onThrow: (error: unknown) => void,
  timeoutMs: number = GUARD_TIMEOUT_MS,
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('guard: the read did not answer in time')), timeoutMs);
    });
    return await Promise.race([read(), deadline]);
  } catch (error) {
    onThrow(error);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
