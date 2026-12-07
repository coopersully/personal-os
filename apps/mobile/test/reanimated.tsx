import type { PropsWithChildren } from "react";

// Reanimated stand-in for jsdom behavior tests: motion is not observable there, so views render
// their children and the animation builders are inert.
const View = ({ children }: PropsWithChildren) => <>{children}</>;
const chain = { duration: () => chain };
export default { View };
export const LinearTransition = chain;
export const useReducedMotion = () => false;
export const useSharedValue = <T,>(value: T) => ({ value });
export const useAnimatedStyle = (factory: () => unknown) => factory();
export const withSequence = (...steps: unknown[]) => steps.at(-1);
export const withSpring = (value: unknown) => value;
export const withTiming = (value: unknown) => value;
