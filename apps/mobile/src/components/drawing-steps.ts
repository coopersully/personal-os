const within = (progress: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (progress - from) / (to - from)));

/** One step of a drawing, from 0 to 1 while the whole goes `from` … `to`, slowing into place. */
export const step = (progress: number, from: number, to: number) =>
  1 - (1 - within(progress, from, to)) ** 3;

/** Like `step`, but it grows a little past its size and comes back, for dots and stones. */
export const popStep = (progress: number, from: number, to: number) => {
  const rest = within(progress, from, to) - 1;
  // Rounding would otherwise start it just below zero, which is not a size.
  return Math.max(0, 1 + 2.7 * rest ** 3 + 1.7 * rest ** 2);
};
