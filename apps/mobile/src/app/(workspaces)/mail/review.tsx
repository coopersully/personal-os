import { View } from "react-native";
import { Screen } from "../../../components/screen";
import { SettingsAccentProvider } from "../../../components/settings-accent";
import { MailDecisions } from "../../../features/decisions/mail-decisions";
import { DecidedSenders } from "../../../features/mail/decided-senders";

/** Everything Mail asks, in one place. New senders ask here with or without an agent. */
export default function MailReview() {
  return (
    <SettingsAccentProvider workspace="mail">
      <Screen chrome tabBar refreshScope={["decisions", "mail"]}>
        <View style={{ gap: 14 }}>
          <MailDecisions />
          <DecidedSenders />
        </View>
      </Screen>
    </SettingsAccentProvider>
  );
}
