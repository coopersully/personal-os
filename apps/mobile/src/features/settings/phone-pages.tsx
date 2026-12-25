import Constants from "expo-constants";
import { type Href, router, Stack } from "expo-router";
import { Linking, Text } from "react-native";
import { actionToast } from "../../components/action-toast";
import { DetailsBody } from "../../components/forms/details-body";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { publicDocumentUrl } from "../../lib/public-documents";
import { useWorkspaceAccess } from "../../navigation/access";
import { opensTour } from "../../navigation/tour-access";
import { useTheme } from "../../theme";
import { AppIconPicker } from "../appearance/app-icon-picker";
import { useAuth } from "../auth/context";
import { MorningBriefingSettings } from "../briefing/morning-settings";
import { PageRow, RowGroup } from "../tasks/page-parts";
import { opensSettings, settingsPath } from "./navigation";
import { accountRows, Initials } from "./phone-home";
import { PageNote, PhonePage } from "./phone-page";
import { settingsScreens } from "./settings-screen";

/** The person's account, and every setting that has no row of its own on the Settings page. */
export function PhoneAccountScreen() {
  const t = useTheme();
  const access = useWorkspaceAccess();
  const { user } = useAuth().state;
  const rows = accountRows.filter(
    ({ id }) =>
      (id === "tour" || settingsScreens[id]) &&
      (opensSettings(access, id) || opensTour(settingsPath(id))),
  );
  return (
    <PhonePage>
      <Stack.Screen options={{ title: "Account" }} />
      {user && (
        <RowGroup>
          <PageRow
            leading={<Initials name={user.displayName} />}
            title={user.displayName}
            detail={user.email}
          />
        </RowGroup>
      )}
      <RowGroup>
        {rows.map((row) => (
          <PageRow
            key={row.id}
            leading={<RowTile icon={row.icon} color={rowTone.gray} />}
            title={row.label}
            onPress={() => router.push(settingsPath(row.id) as Href)}
          />
        ))}
      </RowGroup>
      <Text selectable style={{ color: t.secondary, textAlign: "center", fontSize: 13 }}>
        nohmi {Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? "Development"} · Build{" "}
        {Constants.nativeBuildVersion ?? Constants.expoConfig?.ios?.buildNumber ?? "Development"}
      </Text>
    </PhonePage>
  );
}

/** When the day opens: the morning notification, and the check-ins that go with it. */
export function PhoneBriefingScreen() {
  return (
    <DetailsBody refreshScope={["today"]}>
      <Stack.Screen options={{ title: "Morning briefing" }} />
      <MorningBriefingSettings />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="today" color={rowTone.orange} />}
          title="Rituals"
          detail="Morning and evening check-ins"
          onPress={() => router.push("/settings/rituals")}
        />
        <PageRow
          leading={<RowTile icon="hand" color={rowTone.gray} />}
          title="Interruptions"
          detail="Which alerts reach this iPhone"
          onPress={() => router.push("/settings/notifications")}
        />
      </RowGroup>
    </DetailsBody>
  );
}

/** nohmi has no theme of its own: it follows the iPhone, so this says so and points there. */
export function PhoneLookScreen() {
  return (
    <PhonePage>
      <Stack.Screen options={{ title: "Look" }} />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="moon" color={rowTone.night} />}
          title="Light and dark"
          value="Automatic"
        />
        <PageRow
          leading={<RowTile icon="grid" color={rowTone.gray} />}
          title="Widgets & Siri"
          detail="What your Lock Screen may show"
          onPress={() => router.push("/settings/widgets")}
        />
        <PageRow
          leading={<RowTile icon="settings" color={rowTone.gray} />}
          title="iPhone settings for nohmi"
          onPress={() =>
            void Linking.openSettings().catch(() =>
              actionToast("Couldn’t open iPhone settings").error("Open the Settings app instead."),
            )
          }
        />
      </RowGroup>
      <PageNote text="nohmi matches your iPhone. Change Light, Dark or Automatic in Display & Brightness." />
      <AppIconPicker />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="grid" color={rowTone.gray} />}
          title="Workspace icons"
          detail="Put Mail, Tasks and more on your Home Screen"
          onPress={() =>
            void Linking.openURL(publicDocumentUrl("home-screen")).catch(() =>
              actionToast("Couldn’t open the guide").error("Open nohmi.xyz/home-screen in Safari."),
            )
          }
        />
      </RowGroup>
    </PhonePage>
  );
}
