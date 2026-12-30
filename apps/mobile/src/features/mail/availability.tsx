import type { MailSetupAccount } from "@personal-os/domain";
import { router } from "expo-router";
import { Text, View } from "react-native";
import { Action } from "../../components/forms/form-rows";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useTheme } from "../../theme";
import { leavePage } from "../shell/leave-page";
import { accountName, mailAvailability } from "./account-identity";

/** Cached conversations and local drafts still work while their provider needs attention. */
export function MailAvailability({
  accounts,
  sender,
  broken,
}: {
  accounts: MailSetupAccount[];
  sender?: MailSetupAccount;
  /**
   * The broken connections the page's alert already names, once the server has said which there are.
   * Anything else that is behind catches up by itself.
   */
  broken?: readonly { id: string }[] | undefined;
}) {
  const t = useTheme();
  const rows = sender ? [sender] : accounts;
  const affected = rows.filter((account) => {
    const access = mailAvailability(account);
    if (sender) return !access.send;
    if (!broken) return access.stale || access.reconnect;
    return access.reconnect && !broken.some(({ id }) => id === account.accountId);
  });
  if (!affected.length) return null;
  const reconnect = affected.some((account) => mailAvailability(account).reconnect);
  return (
    <View accessibilityRole="alert" style={{ gap: 4, paddingVertical: 6 }}>
      {affected.map((account) => {
        const access = mailAvailability(account);
        const detail = sender
          ? "Sending is unavailable. You can still save a draft."
          : access.stale && !broken
            ? "Mail may be out of date."
            : "Reconnect to restore Mail access.";
        return (
          <Text key={account.accountId} style={{ fontSize: 14, color: t.ink }}>
            {accountName(accounts, account)} · {detail}
          </Text>
        );
      })}
      {reconnect && (
        <SettingsAccentProvider workspace="mail">
          <Action
            label="Reconnect"
            onPress={() => leavePage(() => router.push("/settings/connections"))}
          />
        </SettingsAccentProvider>
      )}
    </View>
  );
}
