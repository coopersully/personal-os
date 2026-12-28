import { ApiClientError } from "@personal-os/api-client";
import { parseDestination } from "@personal-os/client-features/navigation";
import { useQuery } from "@tanstack/react-query";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState, Linking, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Screen } from "../../components/screen";
import { spacing } from "../../theme";
import { mobileAppOrigin, useAuth } from "../auth/context";
import { Card, Copy, FinanceRow, ReadState } from "../finances/ui";
import { expoFinanceAlias } from "../finances/web-route";

/** The app's own screen for a notification's web address, or undefined when only the web has one. */
export function financeNotificationScreen(webPath: string): string | undefined {
  const parsed = parseDestination(webPath);
  const url = new URL(parsed.status === "valid" ? parsed.href : webPath, "https://nohmi.invalid");
  return expoFinanceAlias(url.pathname, url.search);
}

/** Only authenticated server-generated web destinations may leave the app. */
export function financeNotificationWebUrl(value: string) {
  const url = new URL(value);
  const local =
    url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !local) ||
    url.origin !== mobileAppOrigin ||
    url.username ||
    url.password ||
    !["/finances/review", "/finances/activity"].includes(url.pathname) ||
    url.hash
  )
    throw new Error("This Finance destination is unavailable.");
  return url.href;
}
const statusPresentation: Record<string, { label: string; tone: "attention" | "incorrect" }> = {
  open: { label: "Needs your input", tone: "attention" },
  pending: { label: "Approval needed", tone: "attention" },
  awaiting_approval: { label: "Approval needed", tone: "attention" },
  completed_with_questions: { label: "Needs your input", tone: "attention" },
  blocked: { label: "Needs attention", tone: "attention" },
  failed_recoverable: { label: "Retry needed", tone: "attention" },
  failed_terminal: { label: "Bookkeeping failed", tone: "incorrect" },
};

export function FinanceNotificationScreen() {
  const { state, session } = useAuth();
  const params = useLocalSearchParams<{ eventId?: string; installationId?: string }>();
  return state.user ? (
    <NotificationDetail
      key={`${state.user.id}:${session.epoch()}:${params.eventId}:${params.installationId}`}
      eventId={params.eventId}
      installationId={params.installationId}
    />
  ) : null;
}
function NotificationDetail({
  eventId,
  installationId,
}: {
  eventId?: string;
  installationId?: string;
}) {
  const { state, session } = useAuth();
  const epoch = session.epoch();
  const live = useRef(true);
  const pending = useRef(false);
  const queryKey = [
    "finances",
    state.user?.id,
    "notification-detail",
    epoch,
    eventId,
    installationId,
  ];
  const query = useQuery({
    queryKey,
    meta: { scopedReadFeedback: true },
    staleTime: 0,
    retry: false,
    enabled: !!eventId && !!installationId,
    queryFn: () => {
      if (!eventId || !installationId) throw new Error("This Finance update is unavailable.");
      return session.api().getNativePushEvent(eventId, installationId);
    },
  });
  useEffect(() => {
    live.current = true;
    const app = AppState.addEventListener("change", (next) => {
      if (next === "active" && eventId && installationId) void query.refetch();
    });
    return () => {
      live.current = false;
      app.remove();
    };
  }, [eventId, installationId, query.refetch]);
  const available = !!eventId && !!installationId;
  const unavailable =
    !available ||
    (query.error instanceof ApiClientError && [403, 404].includes(query.error.status));
  const detail = !query.isError ? query.data?.detail : undefined;
  const screen = detail && financeNotificationScreen(detail.webPath);
  const status = detail ? statusPresentation[detail.status] : undefined;
  async function openWeb(url: string) {
    if (pending.current) return;
    pending.current = true;
    const id = actionToast("Opening Finance in your browser…").loading();
    try {
      // Revalidate before the handoff; an open screen can outlive a resolved source.
      const fresh = await query.refetch();
      if (!live.current || session.epoch() !== epoch) {
        dismissToast(id);
        return;
      }
      if (fresh.isError || fresh.data?.detail?.webUrl !== url) throw new Error("Unavailable");
      await Linking.openURL(financeNotificationWebUrl(url));
      if (live.current && session.epoch() === epoch)
        actionToast("Finance opened in your browser.").unseen({ id });
      else dismissToast(id);
    } catch {
      if (live.current && session.epoch() === epoch)
        actionToast("Couldn’t open this Finance update. Refresh it and try again.").error({ id });
      else dismissToast(id);
    } finally {
      pending.current = false;
    }
  }
  return (
    <Screen chrome refreshScope={["finances"]}>
      <View style={{ gap: spacing.lg, paddingTop: spacing.sm }}>
        {unavailable ? (
          <Card>
            <Copy secondary>
              This update is no longer available. It may have been resolved or replaced.
            </Copy>
          </Card>
        ) : (
          <ReadState query={{ ...query, feedbackKey: JSON.stringify(queryKey) }}>
            {detail ? (
              <Card>
                <Copy>{detail.title}</Copy>
                <Copy>{detail.summary}</Copy>
                <FinanceRow
                  title="Status"
                  value={status?.label ?? "Needs attention"}
                  valueTone={status?.tone ?? "attention"}
                  icon="attention"
                />
                {screen ? (
                  <FinanceRow
                    title="Open"
                    icon="finances"
                    onPress={() => router.push(screen as Href)}
                  />
                ) : (
                  <FinanceRow
                    title="Open in web"
                    subtitle="Review this update in your browser. You may need to sign in."
                    icon="finances"
                    onPress={() => void openWeb(detail.webUrl)}
                  />
                )}
              </Card>
            ) : (
              <Card>
                <Copy secondary>This update has no available detail.</Copy>
              </Card>
            )}
          </ReadState>
        )}
        <Card rows>
          <FinanceRow
            title="Continue in Finance chat"
            subtitle="Ask a question or discuss the next step"
            icon="reply"
            onPress={() =>
              router.push({
                pathname: "/(workspaces)/finances/assistant",
                params: { view: "Conversation" },
              })
            }
          />
        </Card>
      </View>
    </Screen>
  );
}
