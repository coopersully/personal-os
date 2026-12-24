import { router, Stack } from "expo-router";
import type { PropsWithChildren } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { editorDismissOptions } from "../../components/editor-header";
import {
  FormSave,
  FormSaveSpace,
  formSaveGap,
  useFormKeyboardOffset,
} from "../../components/forms/form-save";
import { glassButtonSize } from "../../components/glass-button";
import type { IconName } from "../../components/icons";
import { confirmChoice } from "./goal-confirm";
import { FinanceScreen } from "./ui";

/** Ends the form above its floating action, with or without a keyboard, so neither covers a note. */
function ActionSpace() {
  const insets = useSafeAreaInsets();
  const keyboard = useFormKeyboardOffset();
  return (
    <>
      {!keyboard && (
        <View
          testID="form-action-space"
          style={{ height: Math.max(insets.bottom, 16) + glassButtonSize.floating + formSaveGap }}
        />
      )}
      {/* Always mounted: it measures the keyboard itself, from the event that opens it. */}
      <FormSaveSpace />
    </>
  );
}

/** Shared chrome of a Cash flow form: dismissal with a discard prompt, and the floating action. */
export function CashflowForm({
  title,
  edited,
  pending,
  invalid,
  saveLabel,
  saveIcon,
  discard = "Unsaved entries will be lost.",
  onSave,
  children,
}: PropsWithChildren<{
  title: string;
  edited: boolean;
  pending: boolean;
  invalid: boolean;
  saveLabel?: string;
  saveIcon?: IconName;
  discard?: string;
  onSave: () => void;
}>) {
  const close = () =>
    edited
      ? confirmChoice({
          title: "Discard changes?",
          message: discard,
          cancel: "Keep editing",
          accept: "Discard",
          destructive: true,
          onAccept: () => router.back(),
        })
      : router.back();
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          // The page heading below names the screen; the bar carries only dismissal.
          title: "",
          gestureEnabled: false,
          headerBackVisible: false,
          ...editorDismissOptions({
            label: edited ? "Cancel" : "Close",
            onPress: close,
            disabled: pending,
          }),
        }}
      />
      <FinanceScreen editor title={title}>
        {children}
      </FinanceScreen>
      <ActionSpace />
      <FormSave
        workspace="finances"
        disabled={!edited || pending || invalid}
        onPress={onSave}
        {...(saveLabel ? { label: saveLabel } : {})}
        {...(saveIcon ? { icon: saveIcon } : {})}
      />
    </View>
  );
}
