import { type ComponentRef, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import {
  Platform,
  ScrollView,
  type StyleProp,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { motionIsStill } from "../../components/motion";

/** Pages each way before the row of pages is laid out again: more than five years of days. */
const reach = 2000;

/**
 * Days, weeks or months side by side, turned with a swipe. A page is named by a whole number that
 * counts from any fixed day, and only the page on screen and its neighbors are drawn. `onIndex`
 * runs as soon as a swipe is past halfway, so the title and the page change together.
 */
export function Pager({
  index,
  onIndex,
  locked = false,
  style,
  testID,
  children,
}: {
  index: number;
  onIndex: (index: number) => void;
  /** Something on the page is being dragged, so the page holds still. */
  locked?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: (index: number, width: number) => ReactNode;
}) {
  const window = useWindowDimensions();
  const [width, setWidth] = useState(window.width);
  const block = Math.round(index / (2 * reach));
  return (
    <View
      style={style}
      testID={testID}
      onLayout={({ nativeEvent }) => {
        if (nativeEvent.layout.width > 0) setWidth(nativeEvent.layout.width);
      }}
    >
      <Pages
        // A new width or block moves every page, so the row starts again at the right one.
        key={`${block}-${width}`}
        first={block * 2 * reach - reach - 1}
        index={index}
        width={width}
        onIndex={onIndex}
        locked={locked}
      >
        {children}
      </Pages>
    </View>
  );
}

function Pages({
  first,
  index,
  width,
  onIndex,
  locked,
  children,
}: {
  first: number;
  index: number;
  width: number;
  onIndex: (index: number) => void;
  locked: boolean;
  children: (index: number, width: number) => ReactNode;
}) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [start] = useState(() => ({ x: (index - first) * width, y: 0 }));
  /** The page last seen in the middle, and the one a button sent the row to. */
  const seen = useRef<number | null>(null);
  const target = useRef<number | null>(null);
  const placed = useRef(false);
  /** A row that was replaced can still report a last scroll, back at its first page. */
  const gone = useRef(false);
  useLayoutEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  useLayoutEffect(() => {
    if (seen.current === index) return;
    const near = placed.current && seen.current !== null && Math.abs(seen.current - index) === 1;
    seen.current = index;
    target.current = index;
    scroller.current?.scrollTo({
      x: (index - first) * width,
      y: 0,
      animated: near && !motionIsStill(),
    });
  }, [index, first, width]);
  return (
    <ScrollView
      ref={scroller}
      horizontal
      // A browser snaps to children, and these are placed by hand.
      pagingEnabled={Platform.OS !== "web"}
      directionalLockEnabled
      scrollEnabled={!locked}
      scrollsToTop={false}
      showsHorizontalScrollIndicator={false}
      contentOffset={start}
      onContentSizeChange={() => {
        // A row that is not laid out yet can't be scrolled, so it is put in place once it is.
        if (placed.current) return;
        placed.current = true;
        scroller.current?.scrollTo({ x: (index - first) * width, y: 0, animated: false });
      }}
      scrollEventThrottle={16}
      style={{ flex: 1 }}
      contentContainerStyle={{ width: (2 * reach + 3) * width }}
      onScrollBeginDrag={() => {
        target.current = null;
      }}
      onScroll={({ nativeEvent }) => {
        if (gone.current) return;
        const x = nativeEvent.contentOffset.x / width;
        if (target.current !== null) {
          // On its way to a day that was tapped; the days it passes are not chosen.
          if (Math.abs(x - (target.current - first)) < 0.01) target.current = null;
          return;
        }
        const at = first + Math.round(x);
        if (at === seen.current) return;
        seen.current = at;
        onIndex(at);
      }}
    >
      {[index - 1, index, index + 1].map((page) => (
        <View
          key={page}
          // Only the page on screen is read aloud.
          aria-hidden={page !== index}
          accessibilityElementsHidden={page !== index}
          importantForAccessibility={page === index ? "auto" : "no-hide-descendants"}
          style={{ position: "absolute", top: 0, bottom: 0, left: (page - first) * width, width }}
        >
          {children(page, width)}
        </View>
      ))}
    </ScrollView>
  );
}
