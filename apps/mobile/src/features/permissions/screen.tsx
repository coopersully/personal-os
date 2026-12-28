import { Redirect, router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme } from "../../theme";
import { FootButton } from "../auth/setup-buttons";
import { SetupPage, SetupRow, SetupRows } from "../auth/setup-page";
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
  const t = useTheme();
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
    <SetupPage
      title="Stay up to date"
      foot={
        <FootButton
          primary
          label="Continue"
          disabled={asking || !pending}
          onPress={() => pending && void ask(pending)}
        />
      }
    >
      {/* The page keeps its frame while iOS answers, so it is never blank. */}
      {!pending && <ActivityIndicator accessibilityLabel="Checking permissions" />}
      {pending && (
        <SetupRows>
          {pending.notifications && (
            <SetupRow
              key="notifications"
              icon="notification"
              color={t.mail}
              title="Notifications"
              detail={
                everything
                  ? "Due tasks, mail that needs you and changes in your money. Mail and Finances together send at most 4 an hour and 12 a day, besides the morning briefing. Turn any of them off in Settings."
                  : "Changes in your money. At most 4 an hour and 12 a day. Turn them off in Settings."
              }
            />
          )}
          {pending.location && (
            <SetupRow
              key="location"
              icon="location"
              color={t.calendar}
              title="Location"
              detail="Local weather and the sky on Today. Only while you’re using nohmi."
            />
          )}
        </SetupRows>
      )}
    </SetupPage>
  );
}
