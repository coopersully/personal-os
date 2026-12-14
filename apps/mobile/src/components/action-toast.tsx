import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { type ToastAction, type ToastProps, toast } from "sonner-native";
import { radius, spacing, touchTarget } from "../theme-metrics";
import { Icon } from "./icons";

export const dismissToast = toast.dismiss;

export type ToastId = ToastProps["id"];

type Variant = "loading" | "success" | "error" | "info";
type Options = Pick<Partial<ToastProps>, "id" | "duration" | "important"> & {
  action?: ToastAction;
};

function ToastControl({ action }: Pick<Options, "action">) {
  if (!action) return null;
  const { label, onClick } = action;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onClick}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
        minHeight: touchTarget,
        justifyContent: "center",
        paddingHorizontal: spacing.md,
        borderRadius: radius.control,
        backgroundColor: "#d2e2f2",
      }}
    >
      {label === "Undo" && <Icon name="reply" size={16} color="#0e2338" />}
      <Text style={{ color: "#0e2338", fontSize: 14, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

function ToastCard({
  title,
  description,
  variant,
  action,
}: {
  title: string;
  description: string;
  variant: Variant;
  action?: Options["action"];
}) {
  return (
    <View
      style={{
        marginHorizontal: spacing.lg,
        padding: spacing.md,
        gap: spacing.sm,
        backgroundColor: "#0e2338",
        backgroundImage:
          "radial-gradient(ellipse at top left, #305c80 0%, #193952 44%, #0e2338 88%)",
        borderRadius: radius.panel,
        borderWidth: 1,
        borderColor: "#507da2",
        shadowColor: "#3898e4",
        shadowOpacity: 0.34,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        {variant === "loading" ? (
          <ActivityIndicator size="small" color="#f5faff" />
        ) : (
          <Icon
            name={variant === "success" ? "save" : variant === "error" ? "attention" : "info"}
            size={20}
            color={variant === "error" ? "#ff9cad" : "#f5faff"}
          />
        )}
        <Text
          numberOfLines={1}
          accessibilityRole="header"
          style={{ flex: 1, color: "#f5faff", fontSize: 16, fontWeight: "600" }}
        >
          {title}
        </Text>
        <ToastControl action={action} />
      </View>
      <Text style={{ color: "#cfdfed", fontSize: 14, lineHeight: 19 }}>{description}</Text>
    </View>
  );
}

/** Bind feedback to the short action name. Each phase supplies its own confirmed detail. */
export function actionToast(title: string) {
  const deliver =
    (variant: Variant) =>
    (description: string, options: Options = {}) =>
      toast.custom(
        <ToastCard
          title={title}
          description={description}
          variant={variant}
          action={options.action}
        />,
        {
          id: options.id,
          duration: options.duration,
          important: options.important,
        },
      );
  return {
    loading: deliver("loading"),
    success: deliver("success"),
    error: deliver("error"),
    info: deliver("info"),
  };
}
