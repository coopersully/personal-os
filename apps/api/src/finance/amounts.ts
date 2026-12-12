export function decimalToCents(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100);
}
