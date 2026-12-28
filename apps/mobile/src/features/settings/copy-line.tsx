import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { touchTarget, useTheme } from "../../theme";

const mono = Platform.OS === "ios" ? "Menlo" : "ui-monospace, Menlo, monospace";

/** Something to paste elsewhere, with its Copy button. The button itself says that it worked. */
export function CopyLine({ label, text }: { label: string; text: string }) {
  const t = useTheme();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: t.canvas,
      }}
    >
      <Text
        selectable
        accessibilityLabel={`${label}: ${text}`}
        style={{
          flex: 1,
          minWidth: 0,
          paddingVertical: 11,
          color: t.ink,
          fontFamily: mono,
          fontSize: 13,
          lineHeight: 19,
        }}
      >
        {text}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copied ? `Copied ${label}` : `Copy ${label}`}
        onPress={() =>
          void Clipboard.setStringAsync(text).then(
            () => setCopied(true),
            () => actionToast("Couldn’t copy it").error("Select the text and copy it yourself."),
          )
        }
        style={({ pressed }) => ({
          minHeight: touchTarget,
          minWidth: 72,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Text maxFontSizeMultiplier={1.4} style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>
          {copied ? "Copied" : "Copy"}
        </Text>
      </Pressable>
    </View>
  );
}
