import { Redirect, router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { GuidedSetupPage } from "../../components/guided-setup-page";
import { Icon, type IconName } from "../../components/icons";
import { SetupAvatarMotion } from "../../components/setup-avatar";
import { useWorkspaceAccess } from "../../navigation/access";
import { spacing, useTheme } from "../../theme";
import { alertPermissionChanged } from "../notifications/events";
import { type PendingPermissions, requestLocation, requestNotifications } from "./device";
import { permissionsToAsk, rememberAsked } from "./prompt";

/** "Notifications and location are on": one line for one or both answers. */
function answerLine(names: string[], state: "on" | "off") {
  const line = names.join(" and ");
  const plural = names.length > 1 || names[0] === "notifications";
  return `${line.charAt(0).toUpperCase()}${line.slice(1)} ${plural ? "are" : "is"} ${state}`;
}

/**
 * Every permission nohmi uses, asked for together right after sign-in. Continue leads straight to
 * the iOS prompts, where the person can still say no, so the page needs no second way out.
 */
export function PermissionsScreen() {
  const everything = useWorkspaceAccess().full;
  const [pending, setPending] = useState<PendingPermissions | null>(null);
  const [asking, setAsking] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    let live = true;
    permissionsToAsk(everything).then(
      (value) => live && setPending(value),
      () => live && setPending({ notifications: false, location: false }),
    );
    return () => {
      live = false;
    };
  }, [everything]);
  if (pending && !pending.notifications && !pending.location) return <Redirect href="/" />;

  async function ask(wanted: PendingPermissions) {
    if (busy.current) return;
    busy.current = true;
    setAsking(true);
    try {
      const on: string[] = [];
      const off: string[] = [];
      if (wanted.notifications) {
        const granted = await requestNotifications();
        (granted ? on : off).push("notifications");
        if (granted) alertPermissionChanged();
      }
      if (wanted.location) ((await requestLocation()) ? on : off).push("location");
      // Location is remembered only once it was asked for. Forgetting it means one more question.
      if (wanted.location) await rememberAsked().catch(() => {});
      if (off.length)
        actionToast(answerLine(off, "off")).message("You can change this in iOS Settings.");
      else actionToast(answerLine(on, "on")).success();
    } catch {
      // Never hold the app behind a prompt iOS cannot show. Unanswered, it is asked next launch.
      actionToast("Couldn’t ask for permission").error("nohmi will ask again next time it opens.");
    }
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }
  return (
    <SetupAvatarMotion>
      <GuidedSetupPage
        step={0}
        title="Stay up to date"
        next={() => pending && void ask(pending)}
        nextLabel="Continue"
        disabled={asking || !pending}
      >
        <View style={{ gap: spacing.xl }}>
          {/* The page keeps its frame while iOS answers, so it is never blank. */}
          {!pending && <ActivityIndicator accessibilityLabel="Checking permissions" />}
          {pending?.notifications && (
            <Reason
              icon="notification"
              title="Notifications"
              detail={
                everything
                  ? "Due tasks, mail that needs you and changes in your money. Mail and Finances together send at most 4 an hour and 12 a day, besides the morning briefing. Turn any of them off in Settings."
                  : "Changes in your money. At most 4 an hour and 12 a day. Turn them off in Settings."
              }
            />
          )}
          {pending?.location && (
            <Reason
              icon="location"
              title="Location"
              detail="Local weather and the sky on Today. Only while you’re using nohmi."
            />
          )}
        </View>
      </GuidedSetupPage>
    </SetupAvatarMotion>
  );
}

function Reason({ icon, title, detail }: { icon: IconName; title: string; detail: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: spacing.lg }}>
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.surface,
        }}
      >
        <Icon name={icon} color={t.ink} />
      </View>
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Text style={{ color: t.ink, fontSize: 18, fontWeight: "600" }}>{title}</Text>
        <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 23 }}>{detail}</Text>
      </View>
    </View>
  );
}
