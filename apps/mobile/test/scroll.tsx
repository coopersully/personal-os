import { type PropsWithChildren, type Ref, useImperativeHandle, useState } from "react";

type Offset = { x?: number; y?: number; animated?: boolean };
type ScrollProps = PropsWithChildren<{
  testID?: string;
  ref?: Ref<{ scrollTo: (to: Offset) => void }>;
  onContentSizeChange?: () => void;
  onScrollBeginDrag?: () => void;
  onScroll?: (event: { nativeEvent: { contentOffset: { x: number; y: number } } }) => void;
}>;

type Scroller = ScrollProps & { at: Offset };
const scrollers = new WeakMap<Element, Scroller>();

/** A scroll view whose finger is the test: `scrollerOf` finds it, and `swipe` moves it. */
export function ScrollView(props: ScrollProps) {
  const { ref, testID, children } = props;
  const [at] = useState<Offset>({});
  useImperativeHandle(ref, () => ({ scrollTo: (to) => void Object.assign(at, to) }));
  return (
    <div
      data-testid={testID}
      ref={(node) => {
        if (node) scrollers.set(node, { ...props, at });
      }}
    >
      {children}
    </div>
  );
}

/** The scroll view an element is, or the first one inside it, with where it was last sent. */
export function scrollerOf(element: Element): Scroller {
  for (const node of [element, ...element.querySelectorAll("*")]) {
    const scroller = scrollers.get(node);
    if (scroller) return scroller;
  }
  throw new Error("Nothing here scrolls");
}

/** A finger that pulls a scroll view sideways by some pixels. */
export function swipe(element: Element, by: number) {
  const { at, onScrollBeginDrag, onScroll } = scrollerOf(element);
  at.x = (at.x ?? 0) + by;
  onScrollBeginDrag?.();
  onScroll?.({ nativeEvent: { contentOffset: { x: at.x, y: at.y ?? 0 } } });
}
