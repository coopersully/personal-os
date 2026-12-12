import { type PropsWithChildren, type ReactNode, type Ref, useState } from "react";

// Accessible event adapter for application behavior tests, not native layout/glass assertions.
type Props = PropsWithChildren<{
  accessibilityLabel?: string;
  accessibilityRole?: string;
  accessibilityState?: { checked?: boolean; expanded?: boolean; selected?: boolean };
  testID?: string;
}>;
export const Platform = { OS: "web" };
export const StyleSheet = {
  create: <T,>(value: T) => value,
  hairlineWidth: 1,
  absoluteFillObject: {},
};
export const useColorScheme = () => "light";
export const useWindowDimensions = () => ({ width: 390, height: 844, fontScale: 1, scale: 3 });
export const Keyboard = { addListener: () => ({ remove: () => {} }) };
export const View = ({
  children,
  testID,
  accessibilityRole,
  accessibilityLabel,
  role,
  "aria-label": ariaLabel,
}: Props & { role?: string; "aria-label"?: string }) => {
  const label = ariaLabel ?? accessibilityLabel;
  return (
    <div
      data-testid={testID}
      role={role ?? accessibilityRole ?? (label ? "group" : undefined)}
      {...(label ? { "aria-label": label } : {})}
    >
      {children}
    </div>
  );
};
export const Text = ({ children, accessibilityRole }: Props) =>
  accessibilityRole === "header" ? <h2>{children}</h2> : <span>{children}</span>;
export const ScrollView = View;
export const KeyboardAvoidingView = View;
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
  disabled,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole,
  accessibilityState,
  style,
  ref,
}: Props & {
  accessibilityHint?: string;
  ref?: Ref<HTMLButtonElement>;
  onPress?: () => void;
  onLongPress?: (event: { nativeEvent: { pageX: number; pageY: number } }) => void;
  onHoverIn?: () => void;
  onHoverOut?: () => void;
  disabled?: boolean;
  style?: unknown;
}) {
  const [pressed, setPressed] = useState(false);
  if (typeof style === "function") style({ pressed });
  const semantics = {
    role: accessibilityRole ?? "button",
    ...(accessibilityRole === "checkbox" ||
    accessibilityRole === "radio" ||
    accessibilityRole === "switch"
      ? { "aria-checked": accessibilityState?.checked ?? false }
      : {}),
  };
  return (
    <button
      ref={ref}
      type="button"
      aria-label={accessibilityLabel}
      aria-description={accessibilityHint}
      {...semantics}
      aria-expanded={accessibilityState?.expanded}
      aria-pressed={accessibilityState?.selected}
      disabled={disabled}
      onClick={onPress}
      onContextMenu={(event) => {
        event.preventDefault();
        onLongPress?.({ nativeEvent: { pageX: event.pageX, pageY: event.pageY } });
      }}
      onMouseDown={() => setPressed(true)}
      onMouseUp={() => setPressed(false)}
      onMouseEnter={onHoverIn}
      onMouseLeave={onHoverOut}
    >
      {children}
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
        if (event.key === "Enter") onSubmitEditing?.();
      }}
    />
  );
}
export const Modal = ({ visible, children }: Props & { visible: boolean }) =>
  visible ? <div role="dialog">{children}</div> : null;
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
/** Animations finish at once, so tests see each animation's end state. */
class AnimatedValue {
  constructor(public value: number) {}
  setValue(value: number) {
    this.value = value;
  }
  interpolate() {
    return this;
  }
}
export const Animated = {
  View,
  Value: AnimatedValue,
  timing: (value: AnimatedValue, config: { toValue: number }) => ({
    start: (done?: (result: { finished: boolean }) => void) => {
      value.setValue(config.toValue);
      done?.({ finished: true });
    },
    stop: () => {},
  }),
};
export const AccessibilityInfo = {
  isReduceMotionEnabled: () => Promise.resolve(false),
  addEventListener: () => ({ remove: () => {} }),
};
