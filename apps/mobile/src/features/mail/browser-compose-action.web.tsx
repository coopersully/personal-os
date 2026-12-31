import { GlassButton } from "../../components/glass-button";
import { useSettingsAccent } from "../../components/settings-accent";

/** New message, in a row of its own so even a partly scrolled Star stays clear of it. */
export function BrowserComposeAction({ onPress }: { onPress: () => void }) {
  const accent = useSettingsAccent("mail");
  return (
    <div
      style={{
        display: "flex",
        position: "relative",
        zIndex: 3,
        justifyContent: "flex-end",
        flexShrink: 0,
        padding: "4px 20px var(--floating-action-bottom, 16px)",
      }}
    >
      <GlassButton size="floating" label="New message" icon="add" tint={accent} onPress={onPress} />
    </div>
  );
}
