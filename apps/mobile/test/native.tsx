import {
  type FocusEventHandler,
  type PropsWithChildren,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

// Accessible event adapter for application behavior tests, not native layout/glass assertions.
type Props = PropsWithChildren<{
  accessibilityLabel?: string;
  accessibilityRole?: string;
  accessibilityState?: { checked?: boolean; expanded?: boolean; selected?: boolean };
  testID?: string;
}>;
export const Platform = {
  OS: "web",
  select: <T,>(by: { web?: T; default?: T }) => by.web ?? by.default,
};
export const AppState = { addEventListener: () => ({ remove: () => {} }) };
export const StyleSheet = {
  create: <T,>(value: T) => value,
  hairlineWidth: 1,
  absoluteFillObject: {},
};
export const useColorScheme = () => "light";
export const useWindowDimensions = () => ({ width: 390, height: 844, fontScale: 1, scale: 3 });
export const Keyboard = { addListener: () => ({ remove: () => {} }), dismiss: () => {} };
export const View = ({
  children,
  testID,
  accessibilityRole,
  accessibilityLabel,
  role,
  "aria-label": ariaLabel,
  "aria-hidden": ariaHidden,
  tabIndex,
  onKeyDown,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: Props & {
  role?: string;
  "aria-label"?: string;
  "aria-hidden"?: boolean;
  tabIndex?: number;
} & Partial<
    Record<
      "onKeyDown" | "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel",
      // biome-ignore lint/suspicious/noExplicitAny: the adapter forwards DOM events untyped, as React Native Web does.
      (event: any) => void
    >
  >) => {
  const label = ariaLabel ?? accessibilityLabel;
  return (
    <div
      data-testid={testID}
      role={role ?? accessibilityRole ?? (label ? "group" : undefined)}
      {...(label ? { "aria-label": label } : {})}
      aria-hidden={ariaHidden}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {children}
    </div>
  );
};
export const Text = ({ children, accessibilityRole, onPress }: Props & { onPress?: () => void }) =>
  accessibilityRole === "header" ? (
    <h2>{children}</h2>
  ) : accessibilityRole === "link" ? (
    // biome-ignore lint/a11y/useSemanticElements: it has no address, only something to press.
    <button type="button" role="link" onClick={onPress}>
      {children}
    </button>
  ) : (
    <span>{children}</span>
  );
export const ScrollView = View;
export const KeyboardAvoidingView = View;
export const StatusBar = () => null;
export const ActivityIndicator = () => <span role="progressbar" />;
export const Image = ({ accessibilityLabel }: Props) => (
  <span role="img" aria-label={accessibilityLabel ?? "Image"} />
);
export function Pressable({
  children,
  onPress,
  onLongPress,
  onHoverIn,
  onHoverOut,
  onBlur,
  disabled,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole,
  accessibilityState,
  "aria-checked": ariaChecked,
  "aria-current": ariaCurrent,
  style,
  ref,
}: Omit<Props, "children"> & {
  children?: ReactNode | ((state: { pressed: boolean }) => ReactNode);
  "aria-checked"?: boolean;
  "aria-current"?: string | undefined;
  accessibilityHint?: string;
  ref?: Ref<HTMLButtonElement>;
  onPress?: () => void;
  onLongPress?: (event: { nativeEvent: { pageX: number; pageY: number } }) => void;
  onHoverIn?: () => void;
  onHoverOut?: () => void;
  onBlur?: FocusEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  style?: unknown;
}) {
  const [pressed, setPressed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => {
    const element = button.current as HTMLButtonElement;
    // A menu opens where its control is.
    if (!("measureInWindow" in element))
      Object.assign(element, {
        measureInWindow: (done: (x: number, y: number, width: number, height: number) => void) =>
          done(20, 100, 200, 44),
      });
    return element;
  });
  if (typeof style === "function") style({ pressed });
  const semantics = {
    role: accessibilityRole ?? "button",
    ...(accessibilityRole === "checkbox" ||
    accessibilityRole === "radio" ||
    accessibilityRole === "switch"
      ? { "aria-checked": ariaChecked ?? accessibilityState?.checked ?? false }
      : {}),
  };
  return (
    <button
      ref={button}
      type="button"
      aria-label={accessibilityLabel}
      aria-description={accessibilityHint}
      {...semantics}
      aria-current={ariaCurrent as "page" | undefined}
      aria-expanded={accessibilityState?.expanded}
      aria-pressed={accessibilityState?.selected}
      disabled={disabled}
      onClick={onPress}
      onBlur={onBlur}
      onContextMenu={(event) => {
        event.preventDefault();
        onLongPress?.({ nativeEvent: { pageX: event.pageX, pageY: event.pageY } });
      }}
      onMouseDown={() => setPressed(true)}
      onMouseUp={() => setPressed(false)}
      onMouseEnter={onHoverIn}
      onMouseLeave={onHoverOut}
    >
      {typeof children === "function" ? children({ pressed }) : children}
    </button>
  );
}
export function TextInput({
  value,
  onChangeText,
  accessibilityLabel,
  placeholder,
  onBlur,
  onFocus,
  onSubmitEditing,
  onKeyPress,
  editable,
  secureTextEntry,
  accessibilityHint,
  ref,
}: {
  accessibilityHint?: string;
  ref?: Ref<HTMLInputElement>;
  value?: string;
  onChangeText?: (value: string) => void;
  accessibilityLabel?: string;
  placeholder?: string;
  onBlur?: () => void;
  onFocus?: () => void;
  onSubmitEditing?: () => void;
  onKeyPress?: (event: { preventDefault: () => void; nativeEvent: KeyboardEvent }) => void;
  editable?: boolean;
  secureTextEntry?: boolean;
}) {
  return (
    <input
      ref={ref}
      aria-label={accessibilityLabel}
      aria-description={accessibilityHint}
      placeholder={placeholder}
      value={value ?? ""}
      type={secureTextEntry ? "password" : "text"}
      disabled={editable === false}
      onChange={(event) => onChangeText?.(event.target.value)}
      onBlur={onBlur}
      onFocus={onFocus}
      onKeyDown={(event) => {
        onKeyPress?.(event as never);
        if (event.key === "Enter") onSubmitEditing?.();
      }}
    />
  );
}
export function Modal({
  visible,
  children,
  onDismiss,
}: Props & { visible: boolean; onDismiss?: () => void }) {
  const was = useRef(false);
  // iOS says when a modal has left the screen.
  useEffect(() => {
    if (was.current && !visible) onDismiss?.();
    was.current = visible;
  });
  return visible ? <div role="dialog">{children}</div> : null;
}
export const Switch = ({
  value,
  onValueChange,
  accessibilityLabel,
  disabled,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel?: string;
  disabled?: boolean;
}) => (
  <input
    type="checkbox"
    role="switch"
    aria-checked={value}
    aria-label={accessibilityLabel}
    checked={value}
    disabled={disabled}
    onChange={(event) => onValueChange(event.target.checked)}
  />
);
export const RefreshControl = ({ onRefresh }: { onRefresh: () => void }) => (
  <button type="button" onClick={onRefresh}>
    Refresh list
  </button>
);
export function FlatList<T>({
  data,
  renderItem,
  keyExtractor,
  ListHeaderComponent,
  ListEmptyComponent,
  ListFooterComponent,
  refreshControl,
}: {
  data: T[];
  renderItem: (entry: { item: T; index: number }) => ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  ListHeaderComponent?: ReactNode;
  ListEmptyComponent?: ReactNode;
  ListFooterComponent?: ReactNode;
  refreshControl?: ReactNode;
}) {
  return (
    <div>
      {ListHeaderComponent}
      {refreshControl}
      {data.length
        ? data.map((item, index) => (
            <div key={keyExtractor?.(item, index) ?? index}>{renderItem({ item, index })}</div>
          ))
        : ListEmptyComponent}
      {ListFooterComponent}
    </div>
  );
}
// Motion stand-ins: gestures are exercised through each component's buttons and accessibility actions.
export const Animated = {
  View,
  Text,
  Value: class {
    setValue() {}
    addListener() {
      return "listener";
    }
    removeListener() {}
    // What it gives can be interpolated again.
    interpolate() {
      return this;
    }
  },
  spring: () => ({ start: () => {} }),
  timing: () => ({
    start: (done?: (result: { finished: boolean }) => void) => done?.({ finished: true }),
    stop: () => {},
  }),
  createAnimatedComponent: <T,>(component: T) => component,
};
const ease = (value: number) => value;
export const Easing = {
  linear: ease,
  back: () => ease,
  out: (curve: (value: number) => number) => curve,
};
export const PanResponder = { create: () => ({ panHandlers: {} }) };
// Reduce Motion stays on, as `useReduceMotion` assumes before the first read resolves.
export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => true,
  isScreenReaderEnabled: async () => false,
  announceForAccessibility: (_text: string) => {},
  addEventListener: () => ({ remove: () => {} }),
};
