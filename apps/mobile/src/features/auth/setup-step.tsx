import type { PropsWithChildren } from "react";
import { Image, Text, View } from "react-native";
import aura from "../../../assets/welcome-aura.png";
import orb from "../../../assets/welcome-orb.png";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";

const titles = [
  "Paste the reply prompt",
  "Connect Agent Chat",
  "Choose the API trigger",
  "Register your routine",
];

export function SetupStep({ step, children }: PropsWithChildren<{ step: number }>) {
  const t = useTheme();
  return (
    <View>
      <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 8 }}>
        {step <= titles.length && (
          <>
            <Text
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: titles.length, now: step }}
              style={{ color: t.secondary, fontSize: 13 }}
            >
              Claude setup · Step {step} of {titles.length}
            </Text>
            <View style={{ flexDirection: "row", gap: 4 }}>
              {titles.map((title, i) => (
                <View
                  key={title}
                  style={{
                    flex: 1,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: i < step ? t.information : t.line,
                  }}
                />
              ))}
            </View>
          </>
        )}
        <Text
          accessibilityRole="header"
          style={{
            color: t.ink,
            fontSize: 26,
            fontWeight: "700",
            letterSpacing: -0.6,
            marginTop: 4,
          }}
        >
          {titles[step - 1] ?? "Enable replies"}
        </Text>
      </View>
      {children}
    </View>
  );
}

export function ReplyIllustration({ message }: { message: boolean }) {
  const t = useTheme();
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        marginHorizontal: 12,
        marginBottom: 4,
        borderRadius: 14,
        backgroundColor: t.dark ? "#20384a" : "#deeffc",
        minHeight: 96,
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        gap: 14,
      }}
    >
      <View style={{ width: 66, height: 66 }}>
        {[aura, orb].map((source, i) => (
          <Image
            key={i === 0 ? "aura" : "orb"}
            source={source}
            accessible={false}
            style={{ position: "absolute", width: "100%", height: "100%" }}
          />
        ))}
      </View>
      <View style={{ width: 28, height: 2, backgroundColor: t.dark ? "#53718a" : "#9fbed6" }} />
      <View
        style={{
          backgroundColor: message ? "#005be6" : t.canvas,
          borderRadius: 20,
          paddingHorizontal: 16,
          paddingVertical: 9,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        {message ? (
          <Text style={{ color: "#fff", fontSize: 17 }}>hello</Text>
        ) : (
          <>
            <Icon name="settings" size={18} color={t.ink} />
            <Icon name="comment" size={20} color={t.information} />
          </>
        )}
      </View>
    </View>
  );
}
