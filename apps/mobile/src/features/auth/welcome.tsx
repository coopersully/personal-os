import { Linking, Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { NohmiMark } from "../../components/nohmi-mark";
import { useTheme } from "../../theme";
import { mobileAppOrigin } from "./origin";
import { SetupArc, SetupSky, SkyButton, setupSky } from "./setup-sky";

/** The first thing a signed-out person sees. An invitation is redeemed on the web, then signs in here. */
export function Welcome({ onSignIn }: { onSignIn: () => void }) {
  const t = useTheme();
  const { ink, quiet } = setupSky.dawn;
  return (
    <SetupSky sky="dawn">
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel="nohmi"
        style={{ alignSelf: "center" }}
      >
        {/* The tile stays dark on this sky, whichever appearance the phone is in. */}
        <NohmiMark size={84} inverted={t.dark} />
      </View>
      <View style={{ height: 43 }} />
      <SetupArc sky="dawn" />
      <View style={{ flex: 1, minHeight: 24 }} />
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.4}
        style={{ color: ink, fontSize: 40, lineHeight: 42, fontWeight: "700", letterSpacing: -1.3 }}
      >
        Your mail, tasks, calendar and money, looked after
      </Text>
      <Text style={{ color: quiet, fontSize: 18, lineHeight: 24, marginTop: 10, marginBottom: 28 }}>
        You look when something needs you.
      </Text>
      <SkyButton label="Sign in with email" onPress={onSignIn} />
      <Pressable
        accessibilityRole="link"
        onPress={() =>
          void Linking.openURL(`${mobileAppOrigin}/signup`).catch(() =>
            actionToast("Couldn’t open the invitation page.").error(),
          )
        }
        style={{ minHeight: 44, marginTop: 5, alignItems: "center", justifyContent: "center" }}
      >
        <Text style={{ color: ink, fontSize: 15 }}>Have an invite code?</Text>
      </Pressable>
    </SetupSky>
  );
}
