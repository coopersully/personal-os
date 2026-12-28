import { type PropsWithChildren, useEffect, useRef, useState } from "react";
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewProps,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { motion, radius, spacing, useReduceMotion, useTheme, withAlpha } from "../theme";
import { Icon } from "./icons";
import { Modal } from "./modal";
export function SecondaryItem({
  children,
  attention = false,
  onPress,
}: PropsWithChildren<{ attention?: boolean; onPress?: () => void }>) {
  const t = useTheme();
  const style = {
    backgroundColor: t.canvas,
    borderRadius: radius.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...(attention ? { backgroundColor: withAlpha(t.warning, 0.14) } : {}),
  };
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={style}>
      {children}
    </Pressable>
  ) : (
    <View style={style}>{children}</View>
  );
}
/** A measured disclosure; it opens instantly when the system asks for reduced motion. */
/**
 * Opens to its content's height, scrolling when its parent leaves less room than that. The height
 * comes from scroll content, which native layout measures in full even while the region is closed;
 * a plain child of a zero-height region measures zero and could never open.
 */
export function Collapsible({
  expanded,
  children,
  ...scroll
}: PropsWithChildren<
  { expanded: boolean } & Omit<ScrollViewProps, "style" | "onContentSizeChange">
>) {
  const progress = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  const [contentHeight, setContentHeight] = useState(0);
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: expanded ? 1 : 0,
      duration: reduceMotion ? 0 : motion.feedback,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [expanded, progress, reduceMotion]);
  return (
    <Animated.View
      pointerEvents={expanded ? "auto" : "none"}
      accessibilityElementsHidden={!expanded}
      importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
      style={{
        height: progress.interpolate({ inputRange: [0, 1], outputRange: [0, contentHeight] }),
        flexShrink: 1,
        minHeight: 0,
        opacity: progress,
        overflow: "hidden",
      }}
    >
      <ScrollView
        bounces={false}
        {...scroll}
        style={{ flex: 1 }}
        onContentSizeChange={(_width, height) => setContentHeight(height)}
      >
        {children}
      </ScrollView>
    </Animated.View>
  );
}
function NativeSheet({
  title,
  children,
  cards = false,
  close,
}: PropsWithChildren<{ title: string; cards?: boolean; close?: () => void }>) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const { width } = useWindowDimensions();
  const android = Platform.OS === "android";
  return (
    <>
      {!close && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={cards ? "Cards" : title}
          onPress={() => setOpen(true)}
          style={{
            width: cards ? 44 : 28,
            height: cards ? 44 : 28,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {cards ? (
            <Text style={{ color: t.ink }}>Cards</Text>
          ) : (
            <Icon name="comment" size={16} color={t.secondary} />
          )}
        </Pressable>
      )}
      {(open || close) && (
        <Modal
          visible
          animationType="slide"
          transparent={android}
          presentationStyle={width < 768 ? "pageSheet" : "formSheet"}
          onRequestClose={close ?? (() => setOpen(false))}
        >
          <View
            style={
              android
                ? {
                    flex: 1,
                    justifyContent: width < 768 ? "flex-end" : "center",
                    alignItems: "center",
                    backgroundColor: "rgba(0,0,0,0.35)",
                  }
                : { flex: 1 }
            }
          >
            <ScrollView
              style={
                android
                  ? {
                      flexGrow: 0,
                      width: "100%",
                      maxWidth: width < 768 ? undefined : 480,
                      maxHeight: "85%",
                      borderRadius: 16,
                      backgroundColor: t.canvas,
                    }
                  : undefined
              }
              contentContainerStyle={{
                padding: 24,
                gap: 12,
                flexGrow: 1,
                backgroundColor: t.canvas,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Text
                  accessibilityRole="header"
                  style={{ flex: 1, color: t.ink, fontSize: 19, fontWeight: "600" }}
                >
                  {title}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Close ${title}`}
                  onPress={close ?? (() => setOpen(false))}
                  style={{ height: 44, width: 44, alignItems: "center", justifyContent: "center" }}
                >
                  <Icon name="cancel" color={t.secondary} size={18} />
                </Pressable>
              </View>
              {children}
            </ScrollView>
          </View>
        </Modal>
      )}
    </>
  );
}

export function CardsMenu({ children }: import("@personal-os/web/dashboard-ui").CardsMenuProps) {
  return (
    <NativeSheet title="Dashboard cards" cards>
      {children}
    </NativeSheet>
  );
}
export function AgentNote({ title, text }: { title: string; text: string }) {
  const t = useTheme();
  return (
    <NativeSheet title={title + " agent note"}>
      <Text style={{ color: t.ink, fontSize: 16, lineHeight: 24 }}>{text}</Text>
    </NativeSheet>
  );
}

export function CardOptions({
  description,
  title,
  close,
  children,
}: PropsWithChildren<{ title: string; close: () => void; description?: string }>) {
  const t = useTheme();
  return (
    <NativeSheet title={title} close={close}>
      {description && <Text style={{ color: t.secondary }}>{description}</Text>}
      {children}
    </NativeSheet>
  );
}

import { RowActions } from "./row-actions";
export function CardActionsDropdown(
  props: import("@personal-os/web/dashboard-ui").CardActionsProps,
) {
  return <RowActions {...props} placement="header" />;
}

export function SpendingSegment({
  label,
  amount,
  color,
}: import("@personal-os/web/dashboard-ui").SpendingSegmentProps) {
  return (
    <View accessible accessibilityLabel={label} style={{ flex: amount, backgroundColor: color }} />
  );
}
