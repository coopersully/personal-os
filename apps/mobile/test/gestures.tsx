import type { ReactNode } from "react";

/**
 * Gestures without a native driver. A test finds the gesture an element listens to with
 * `gestureOn` and calls its steps itself, inside `act`.
 */
// biome-ignore lint/suspicious/noExplicitAny: a test sends only the parts of an event it is about.
type Step = (event: any) => void;
export type TestGesture = {
  kind: "pan" | "pinch";
  enabled?: boolean;
  onActivate?: Step;
  onUpdate?: Step;
  onDeactivate?: Step;
};

const listening = new WeakMap<Element, TestGesture>();

export const usePanGesture = (gesture: object) => ({ ...gesture, kind: "pan" }) as TestGesture;
export const usePinchGesture = (gesture: object) => ({ ...gesture, kind: "pinch" }) as TestGesture;
export const GestureHandlerRootView = ({ children }: { children?: ReactNode }) => children;
export const GestureDetector = ({
  gesture,
  children,
}: {
  gesture: TestGesture;
  children: ReactNode;
}) => (
  <div
    ref={(node) => {
      if (node) listening.set(node, gesture);
    }}
  >
    {children}
  </div>
);

export function gestureOn(element: Element, kind: TestGesture["kind"] = "pan"): TestGesture {
  for (let at: Element | null = element; at; at = at.parentElement) {
    const gesture = listening.get(at);
    if (gesture?.kind === kind) return gesture;
  }
  throw new Error(`Nothing here listens for a ${kind}`);
}
