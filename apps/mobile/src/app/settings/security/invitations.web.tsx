import { SecurityInvitationsScreen } from "../../../features/settings/security";
import { SettingsWebAddress } from "../../../features/settings/web-page";

/** Browser: the canonical `/settings?page=…` address replaces this one (NOH-158). */
export default function BrowserSettingsAddress() {
  return (
    <SettingsWebAddress selected="security">
      <SecurityInvitationsScreen />
    </SettingsWebAddress>
  );
}
