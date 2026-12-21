/** Only the web shell owns a canonical Mail destination. Native lists use their screen params. */
export function useBrowserMailSearch(): {
  scope: string;
  route: string;
  change: (save: () => string | undefined) => void;
} | null {
  return null;
}
