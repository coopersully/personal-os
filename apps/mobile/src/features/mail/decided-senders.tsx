import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { separatorWidth } from "../../components/separator";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useMail } from "./data";
import { useScreenSender } from "./rules";

const SHOWN = 5;

/** The latest senders let in or screened out, each with Undo, which asks about them again. */
export function DecidedSenders() {
  const t = useTheme();
  const { api, owner } = useMail();
  const screen = useScreenSender();
  const senders = useQuery({
    queryKey: ["mail", owner, "screened-senders"],
    queryFn: () => api.listScreenedMailSenders(),
    enabled: !!owner,
    meta: { scopedReadFeedback: true },
  });
  const decided = [...(senders.data ?? [])]
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))
    .filter(({ address }) => !screen.busy(address))
    .slice(0, SHOWN);
  if (!decided.length) return null;
  return (
    <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}>
        You decided
      </Text>
      <View style={{ backgroundColor: t.surface, borderRadius: 22, overflow: "hidden" }}>
        {decided.map(({ address, decision }, index) => (
          <View
            key={address}
            style={{
              minHeight: 60,
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.md,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.sm,
              borderTopWidth: index ? separatorWidth(0.5) : 0,
              borderColor: t.line,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              {/* The whole address, however large the text: it is all that says who this is. */}
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{address}</Text>
              <Text style={{ color: t.secondary, fontSize: 14 }}>
                {decision === "allowed" ? "Let in to your inbox" : "Screened out"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Undo for ${address}`}
              onPress={() => void screen(address, null, decision)}
              style={{ minHeight: touchTarget, minWidth: touchTarget, justifyContent: "center" }}
            >
              <Text style={{ color: t.information, fontWeight: "600", textAlign: "right" }}>
                Undo
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  );
}
