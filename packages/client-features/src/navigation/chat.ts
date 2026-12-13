// Platform renderers supply semantic colors and the text/attachment primitives.
export function ChatBubble<T>({
  mine,
  ink,
  canvas,
  subtle,
  render,
}: {
  mine: boolean;
  ink: string;
  canvas: string;
  subtle: string;
  render: (
    style: {
      alignSelf: "flex-end" | "flex-start";
      borderRadius: number;
      paddingHorizontal: number;
      paddingVertical: number;
      backgroundColor: string;
    },
    textColor: string,
  ) => T;
}) {
  return render(
    {
      alignSelf: mine ? "flex-end" : "flex-start",
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 14,
      backgroundColor: mine ? ink : subtle,
    },
    mine ? canvas : ink,
  );
}
