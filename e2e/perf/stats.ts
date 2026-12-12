// Distribution summaries for the web performance baseline (NOH-144).
export type Summary = {
  n: number;
  median: number;
  p90: number;
  mean: number;
  stdev: number;
  /** Coefficient of variation: stdev / mean (0 when the mean is 0). */
  cv: number;
  min: number;
  max: number;
};

/** Linear-interpolated quantile, q in [0, 1]. */
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const low = sorted[lower] ?? Number.NaN;
  const high = sorted[upper] ?? Number.NaN;
  return low + (high - low) * (position - lower);
}

export function summarize(values: number[]): Summary {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = n ? sorted.reduce((total, value) => total + value, 0) / n : Number.NaN;
  const variance =
    n > 1 ? sorted.reduce((total, value) => total + (value - mean) ** 2, 0) / (n - 1) : 0;
  const stdev = Math.sqrt(variance);
  return {
    n,
    median: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    mean,
    stdev,
    cv: mean ? stdev / mean : 0,
    min: sorted[0] ?? Number.NaN,
    max: sorted[n - 1] ?? Number.NaN,
  };
}
