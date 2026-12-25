import {
  type AgentAccessArea,
  type AgentAccessChoice,
  type AgentAccessLevel,
  type OAuthAuthorizeRequest,
  type User,
  unpackAuthorizeRequest,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { FormFeedback } from "../../components/feedback-places";
import { FootButton } from "../../components/forms/foot-buttons";
import { ToggleRow } from "../../components/forms/form-rows";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import { NohmiMark } from "../../components/nohmi-mark";
import { Placeholder } from "../../components/placeholder";
import { relativeTime } from "../../components/when";
import { radius, spacing, touchTarget, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { SetupPage, SetupRows } from "../auth/setup-page";
import { useSettingsAction } from "../settings/data";
import { ProviderMark } from "../settings/provider-mark";
import { errorMessage } from "../tasks/data";
import { fillWindow } from "./fill-window";
import { shellNavigate } from "./navigate";
import { rememberPendingConnect, takePendingConnect } from "./pending-connect";

const areas: Record<AgentAccessArea, { label: string; detail?: string; icon: IconName }> = {
  mail: { label: "Mail", icon: "mail" },
  tasks: { label: "Tasks", detail: "Goals and reminders too", icon: "tasks" },
  calendar: { label: "Calendar", icon: "calendar" },
  finances: { label: "Finances", icon: "finances" },
  memory: {
    label: "Memory",
    detail: "What nohmi knows about you, and saved X posts",
    icon: "memory",
  },
  today: { label: "Today", detail: "Daily brief, activity and upkeep", icon: "today" },
  texting: { label: "Texting", detail: "Your texts with nohmi and their settings", icon: "reply" },
};
const levels: Record<AgentAccessLevel, string> = { off: "Off", read: "Read", change: "Change" };

/**
 * The mark follows the address the answer goes to. Any app can call itself Claude when it asks, so
 * its name alone never earns a brand's artwork.
 */
const brandOf = (host: string) =>
  host === "claude.ai" || host === "claude.com" ? "claude" : undefined;

/** Starts where the person left this app before, or at everything it asks for the first time. */
const startingLevel = (
  offered: readonly AgentAccessLevel[],
  before: AgentAccessLevel | undefined,
): AgentAccessLevel => {
  const order: readonly AgentAccessLevel[] = ["off", "read", "change"];
  const most = order.indexOf(before ?? "off");
  return offered.findLast((level) => order.indexOf(level) <= most) ?? "off";
};

/** Local apps return to a port on this computer, which means nothing to a person. */
const placeOf = (host: string) =>
  /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host) ? "an app on this computer" : host;

/** An app opened nohmi to sign in: what it may read and change, then back to where it waits. */
export function ConnectAppScreen({ user, search }: { user: User; search: string }) {
  const request = unpackAuthorizeRequest(new URLSearchParams(search).get("request"));
  if (!request)
    return (
      <Refused message="Part of the link is missing. Go back to the app and connect it again." />
    );
  if (!user.emailVerified) return <ConfirmEmailFirst email={user.email} search={search} />;
  return <Approval user={user} request={request} />;
}

const notConfirmed = new Error("The email is not confirmed yet.");

/** Coming back to this tab re-reads the account, so a confirmed email moves on by itself. */
function ConfirmEmailFirst({ email, search }: { email: string; search: string }) {
  const t = useTheme();
  const { session } = useAuth();
  const action = useSettingsAction();
  useEffect(() => rememberPendingConnect(search), [search]);
  const check = async () => {
    const epoch = session.epoch();
    const result = await action.run(
      async (api) => {
        const me = await api.getMe();
        if (!me.emailVerified) throw notConfirmed;
        return me;
      },
      "Email confirmed",
      "Checking your email…",
      (error) =>
        error === notConfirmed ? "Not confirmed yet. Open the link we sent." : errorMessage(error),
    );
    if (result.ok) session.acceptUserUpdate(result.value, epoch);
  };
  return (
    <View style={styles.page}>
      <SetupPage
        title="Confirm your email to connect this app"
        detail={`Open the link we sent to ${email}. You come back here afterwards.`}
        foot={
          <FormFeedback>
            <FootButton
              label="Send another"
              disabled={action.pending}
              onPress={() =>
                void action.run(
                  (api) => api.resendEmailVerification(),
                  { unseen: `Sent to ${email}` },
                  "Sending another email…",
                )
              }
            />
            <FootButton
              label="I confirmed it"
              color={t.primary}
              ink={t.onPrimary}
              disabled={action.pending}
              onPress={() => void check()}
            />
          </FormFeedback>
        }
      />
    </View>
  );
}

function Refused({
  title = "This app can’t connect yet",
  message,
  action,
}: {
  title?: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.page}>
      <SetupPage
        title={title}
        detail={message}
        foot={
          <>
            <FootButton label="Open nohmi" onPress={() => shellNavigate("/", { replace: true })} />
            {action}
          </>
        }
      />
    </View>
  );
}

function Approval({ user, request }: { user: User; request: OAuthAuthorizeRequest }) {
  const t = useTheme();
  const { session } = useAuth();
  const action = useSettingsAction();
  const [changed, setChanged] = useState<AgentAccessChoice>({});
  const [sameAgent, setSameAgent] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const asked = useQuery({
    queryKey: ["oauth-approval", session.epoch(), request],
    meta: { scopedReadFeedback: true },
    queryFn: () => session.api().getOAuthApproval(request),
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => void takePendingConnect(), []);
  useEffect(() => {
    // Back from an app that did not open can restore this page exactly as it was left.
    const restored = () => setLeaving(false);
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
  const leave = (url: string) => {
    setLeaving(true);
    window.location.assign(url);
  };
  const approval = asked.data;
  if (!approval)
    return asked.isError ? (
      <Refused
        message={errorMessage(asked.error)}
        action={
          <FootButton
            label="Try again"
            color={t.primary}
            ink={t.onPrimary}
            onPress={() => void asked.refetch()}
          />
        }
      />
    ) : (
      <View style={styles.page}>
        <SetupPage title="Connect an app" foot={null}>
          <Placeholder label="Loading what the app asks for" />
        </SetupPage>
      </View>
    );
  if (!approval.options.length)
    return (
      <Refused
        title={`${approval.clientName} can’t use this account`}
        message={`${user.email} doesn’t have the parts of nohmi it asked for.`}
        action={
          <FootButton
            label="Go back"
            color={t.primary}
            ink={t.onPrimary}
            onPress={() => leave(approval.cancelUrl)}
          />
        }
      />
    );

  const earlier = sameAgent ? approval.earlier : null;
  const access: AgentAccessChoice = Object.fromEntries(
    approval.options.map(({ area, levels }) => [
      area,
      changed[area] ??
        (earlier && !approval.allOrNothing
          ? startingLevel(levels, earlier.access[area])
          : levels.at(-1)),
    ]),
  );
  const nothing = Object.values(access).every((level) => level === "off");
  const busy = action.pending || leaving;
  const brand = brandOf(approval.returnsTo);
  const connect = async () => {
    const result = await action.run(
      (api) =>
        api.approveOAuth({
          request,
          access,
          account: user.id,
          ...(earlier ? { sameAs: earlier.connectionId } : {}),
        }),
      `${approval.clientName} is connected`,
      `Connecting ${approval.clientName}…`,
    );
    if (result.ok) leave(result.value);
  };
  const asks = [
    ...(access.mail === "change" ? ["sending mail"] : []),
    ...(access.finances === "change" ? ["changing a bank connection"] : []),
  ].join(" and ");
  return (
    <View style={styles.page}>
      <SetupPage
        title={`What can ${approval.clientName} do in nohmi?`}
        foot={
          <FormFeedback>
            <FootButton label="Cancel" disabled={busy} onPress={() => leave(approval.cancelUrl)} />
            <FootButton
              label="Connect"
              color={t.primary}
              ink={t.onPrimary}
              disabled={busy || nothing}
              onPress={() => void connect()}
            />
          </FormFeedback>
        }
      >
        <View accessible={false} aria-hidden style={styles.marks}>
          <View style={[styles.app, { backgroundColor: t.surface }]}>
            {brand ? (
              <ProviderMark brand={brand} size={32} decorative />
            ) : (
              <Text style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>
                {approval.clientName.trim().slice(0, 1).toUpperCase() || "?"}
              </Text>
            )}
          </View>
          <View style={[styles.link, { borderColor: t.secondary }]} />
          <NohmiMark size={56} />
        </View>
        <Text style={[styles.note, { color: t.secondary }]}>
          Signed in as {user.email}. Sends you back to{" "}
          <Text style={{ color: t.ink, fontWeight: "600" }}>{placeOf(approval.returnsTo)}</Text>.
        </Text>
        <SetupRows>
          {approval.options.map(({ area, levels: offered }) => (
            <AccessRow
              key={area}
              area={area}
              offered={approval.allOrNothing ? [] : offered}
              value={access[area] ?? "off"}
              disabled={busy}
              onChange={(level) => setChanged((current) => ({ ...current, [area]: level }))}
            />
          ))}
        </SetupRows>
        {approval.earlier && (
          <SetupRows>
            <ToggleRow
              label="Same agent as before"
              detail={
                sameAgent
                  ? `Keeps its name and schedules, and ends its old sign-in${approval.earlier.lastUsedAt ? `, last used ${relativeTime(approval.earlier.lastUsedAt)}` : ""}.`
                  : "Connects as a new agent. The old one stays connected."
              }
              value={sameAgent}
              disabled={busy}
              onChange={setSameAgent}
            />
          </SetupRows>
        )}
        <Text style={[styles.note, { color: t.secondary }]}>
          {nothing
            ? "Leave at least one on to connect."
            : asks
              ? `It asks you before ${asks}, unless you turned that off in Agents.`
              : "Turn off anything it doesn’t need."}
        </Text>
      </SetupPage>
    </View>
  );
}

function AccessRow({
  area,
  offered,
  value,
  disabled,
  onChange,
}: {
  area: AgentAccessArea;
  offered: readonly AgentAccessLevel[];
  value: AgentAccessLevel;
  disabled: boolean;
  onChange: (level: AgentAccessLevel) => void;
}) {
  const t = useTheme();
  const { label, detail, icon } = areas[area];
  const color =
    area === "memory"
      ? rowTone.memory
      : area === "today"
        ? rowTone.orange
        : area === "texting"
          ? rowTone.gray
          : t[area];
  return (
    <View style={styles.row}>
      <RowTile icon={icon} color={color} />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 72 }}>
        <Text maxFontSizeMultiplier={1.8} style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>
          {label}
        </Text>
        {detail && <Text style={{ color: t.secondary, fontSize: 13 }}>{detail}</Text>}
      </View>
      {offered.length ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={label}
          style={[styles.levels, { backgroundColor: t.canvas }]}
        >
          {offered.map((level) => {
            const checked = level === value;
            return (
              <Pressable
                key={level}
                accessibilityRole="radio"
                accessibilityLabel={`${label}: ${levels[level]}`}
                accessibilityState={{ checked, disabled }}
                // React Native Web drops the state above.
                aria-checked={checked}
                disabled={disabled}
                onPress={() => onChange(level)}
                style={[
                  styles.level,
                  checked && { backgroundColor: level === "off" ? t.secondary : color },
                ]}
              >
                <Text
                  maxFontSizeMultiplier={1.4}
                  style={{
                    color: checked ? (level === "off" ? t.canvas : "#ffffff") : t.secondary,
                    fontSize: 14,
                    fontWeight: checked ? "600" : "500",
                  }}
                >
                  {levels[level]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Text style={{ color: t.secondary, fontSize: 14 }}>Read and send</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // The document itself does not scroll, so the page fills the window and scrolls inside it.
  page: {
    ...fillWindow,
    maxWidth: 520,
    maxHeight: 820,
    margin: "auto",
  },
  marks: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginVertical: spacing.sm,
  },
  app: {
    width: 56,
    height: 56,
    borderRadius: radius.menu,
    alignItems: "center",
    justifyContent: "center",
  },
  link: { width: 40, borderTopWidth: 2, borderStyle: "dotted" },
  note: { fontSize: 13, lineHeight: 18 },
  row: {
    minHeight: 61,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  levels: { flexDirection: "row", borderRadius: radius.pill, padding: 3 },
  level: {
    minHeight: touchTarget - 6,
    minWidth: 46,
    paddingHorizontal: 9,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
