/**
 * A screen's read always ends in a state the screen can draw.
 *
 * The repository layer promises to answer with a result instead of throwing, and most of it keeps that promise. What
 * it cannot promise is the world around it: the client factory, a mapping over a row shape that changed, a session
 * that expired between two calls. Those throw. A screen that writes `const result = await repo.read()` and nothing
 * else is one throw away from keeping its spinner for ever - and a spinner is worse than an error, because it tells
 * the reader their data is still coming when it is not.
 *
 * `guard` returns the read's own answer, or `null` after handing the failure to the screen. Every caller has to deal
 * with the `null`, which is the point: the failure path cannot be forgotten by accident.
 */
export async function guard<T>(read: () => Promise<T>, onThrow: (error: unknown) => void): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    onThrow(error);
    return null;
  }
}
