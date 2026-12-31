export type BoardDrag = {
  /** The column a card is held over. */
  over: string | null;
  column: (id: string) => object;
  card: (page: string) => object;
};
/** On iPhone a sideways drag scrolls the board, so a card moves with its menu. */
export const useBoardDrag = (_onMove: (page: string, column: string) => void): BoardDrag => ({
  over: null,
  column: () => ({}),
  card: () => ({}),
});
