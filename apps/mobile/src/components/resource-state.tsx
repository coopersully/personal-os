import { Text, View } from "react-native";
import { spacing, useTheme } from "../theme";
import { Action } from "./forms/form-rows";
import { Placeholder } from "./placeholder";
/** One named loading indicator per resource. Its retry and empty state replace it. */
export function ResourceState({
  resource,
  loading,
  retry,
  empty,
}: {
  resource?: string;
  loading?: boolean;
  retry?: () => void;
  empty?: string;
}) {
  const t = useTheme();
  // Where the rows will be, not inset like a message.
  if (loading) return <Placeholder label={resource ? `Loading ${resource}` : "Loading"} />;
  return (
    <View style={{ padding: spacing.xl, alignItems: "center", gap: spacing.sm }}>
      {retry ? (
        <Action label="Retry loading" onPress={retry} />
      ) : (
        <Text style={{ color: t.secondary, textAlign: "center", fontSize: 16 }}>
          {empty ?? "Nothing here yet."}
        </Text>
      )}
    </View>
  );
}
