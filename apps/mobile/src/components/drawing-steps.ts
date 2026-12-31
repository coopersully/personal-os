const within = (progress: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (progress - from) / (to - from)));

/** One step of a drawing, from 0 to 1 while the whole goes `from` … `to`, slowing into place. */
export const step = (progress: number, from: number, to: number) =>
  1 - (1 - within(progress, from, to)) ** 3;
