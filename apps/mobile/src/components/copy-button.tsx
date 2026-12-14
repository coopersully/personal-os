import { useEffect, useState } from "react";
import { Clipboard, Platform } from "react-native";
import { useSettingsAction } from "../features/settings/data";
import { SettingsActionRow } from "../features/settings/settings-row";

export function CopyButton({
  label,
  value,
  description,
}: {
  label: string;
  value?: string;
  description: string;
}) {
  const action = useSettingsAction();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timeout);
  }, [copied]);
  return (
    <SettingsActionRow
      label={label}
      icon={copied ? "check" : "copy"}
      disabled={!value || action.pending}
      onPress={() => {
        if (!value) return;
        void action
          .run(
            async () => {
              if (Platform.OS === "web") await navigator.clipboard.writeText(value);
              else Clipboard.setString(value);
            },
            description,
            { title: "Copy", pending: "Copying…" },
          )
          .then((result) => {
            if (result.ok) setCopied(true);
          });
      }}
    />
  );
}
