import { scopedQueryKey } from "@personal-os/client-features/query";
import {
  dayWords,
  type TodayGlance,
  type TodayGlanceSource,
  type TodayGlanceWorkspace,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api, errorMessage } from "@/api";
import { Button } from "@/components/ui/button";
import { WorkspaceIcon, workspaceIdentities } from "@/components/workspace-identity";
import { useTaskQueryScope } from "@/features/tasks/task-query";
import { useTodayGlanceQuery } from "./glance-query";

/**
 * Today's coverage footer. Every source says when it was checked, and a source that is not
 * covered offers its one honest repair: Retry asks the owning workspace to sync where the web
 * client can and rereads the glance, Reconnect appears only when the connection's own health
 * says so, and Add appears only for a source that is not connected. A stale source is still
 * syncing; it is not a failure and gets no reconnect advice.
 */

const connectionsPath = "/settings?page=connections";
const connectorsKey = ["connectors"] as const;
const financeAccountsKey = ["finance-accounts"] as const;

/** Where a source that needs reconnecting is repaired. */
function reconnectPath(workspace: TodayGlanceWorkspace): string {
  return workspace === "finances" ? "/finances/accounts" : connectionsPath;
}

/** What the reconnect toast tells the person to open; it matches where Reconnect goes. */
function reconnectAdvice(workspace: TodayGlanceWorkspace): string {
  return workspace === "finances"
    ? "Open Finances accounts to reconnect your bank."
    : "Open Settings › Connections to reconnect it.";
}

/** Where a source that is not connected is set up. */
function setupPath(workspace: TodayGlanceWorkspace): string {
  if (workspace === "finances") return "/finances";
  if (workspace === "tasks") return "/tasks";
  return connectionsPath;
}

/** "6:10", or "yesterday 6:10" / "Dec 5 6:10" for an earlier day, in the planning time zone. */
export function checkedClock(iso: string, timeZone: string, now: Date): string {
  const checked = new Date(iso);
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone })
    .format(checked)
    .replace(/\s?[AP]M$/, "");
  return `${dayWords(checked, now, timeZone)}${time}`;
}

/** A stale source's line: still syncing, never a failure. */
export function stillSyncingLine(
  source: Pick<TodayGlanceSource, "checkedAt">,
  timeZone: string,
  now: Date,
): string {
  return source.checkedAt
    ? `Still syncing · last checked ${checkedClock(source.checkedAt, timeZone, now)}`
    : "Still syncing · not checked yet";
}

type ConnectorAccount = Awaited<ReturnType<typeof api.listConnectors>>[number];
type FinanceAccounts = Awaited<ReturnType<typeof api.listFinanceAccounts>>;

const usesConnectors = (workspace: TodayGlanceWorkspace) =>
  workspace === "mail" || workspace === "calendar";
const connectorServes = (workspace: TodayGlanceWorkspace) => (account: ConnectorAccount) =>
  workspace === "mail" ? account.mailEnabled : account.calendarEnabled;
const connectorNeedsReconnect = (account: ConnectorAccount) =>
  account.health?.state === "reconnect";
const financeNeedsReconnect = (data: FinanceAccounts) =>
  data.accounts.some((account) => account.status === "needs_reauth");

/** Whether each failed source's own connection health says to reconnect. */
function useReconnectNeeds(sources: TodayGlanceSource[]) {
  const { scope } = useTaskQueryScope();
  const failed = (workspace: TodayGlanceWorkspace) =>
    sources.some((source) => source.workspace === workspace && source.coverage === "failed");
  const connectorsFailed = failed("mail") || failed("calendar");
  const connectors = useQuery({
    enabled: !!scope && connectorsFailed,
    queryFn: () => api.listConnectors(),
    queryKey: scopedQueryKey("connectors", "today", scope),
  });
  const finances = useQuery({
    enabled: !!scope && failed("finances"),
    queryFn: () => api.listFinanceAccounts(),
    queryKey: scopedQueryKey("finance-accounts", "today", scope),
  });
  return (workspace: TodayGlanceWorkspace): boolean => {
    if (usesConnectors(workspace))
      return (connectors.data ?? [])
        .filter(connectorServes(workspace))
        .some(connectorNeedsReconnect);
    if (workspace === "finances")
      return finances.data ? financeNeedsReconnect(finances.data) : false;
    return false;
  };
}

/**
 * Retry for one source: syncs the owning workspace where the web client can, rereads the glance,
 * and reports through one Sonner toast from loading to outcome. A second tap on the same source
 * while its retry runs is ignored, and a result for a replaced account is dropped.
 */
export function useCoverageRetry() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { scope, isCurrent } = useTaskQueryScope();
  const glanceOptions = useTodayGlanceQuery();
  const retrying = useRef(new Set<TodayGlanceWorkspace>());

  /** Asks the workspace to sync and says whether its connection needs the person to reconnect. */
  async function syncWorkspace(workspace: TodayGlanceWorkspace): Promise<{ reconnect: boolean }> {
    try {
      if (usesConnectors(workspace)) {
        const accounts = (await api.listConnectors()).filter(connectorServes(workspace));
        if (!isCurrent()) return { reconnect: false };
        const reconnect = accounts.filter(connectorNeedsReconnect);
        await Promise.allSettled(
          accounts
            .filter((account) => !reconnect.includes(account))
            .map((account) => api.syncConnector(account.id)),
        );
        if (isCurrent()) void queryClient.invalidateQueries({ queryKey: connectorsKey });
        return { reconnect: reconnect.length > 0 };
      }
      if (workspace === "finances") {
        const data = await api.listFinanceAccounts();
        if (!isCurrent()) return { reconnect: false };
        // One sync per connected bank link; accounts that share a link sync together.
        const links = new Map<string, string>();
        for (const account of data.accounts)
          if (account.provider === "plaid" && account.status === "connected")
            links.set(account.providerConnectionId ?? account.id, account.id);
        await Promise.allSettled([...links.values()].map((id) => api.syncFinanceAccount(id)));
        if (isCurrent()) void queryClient.invalidateQueries({ queryKey: financeAccountsKey });
        return { reconnect: financeNeedsReconnect(data) };
      }
    } catch {
      // The reread below reports the source honestly either way.
    }
    return { reconnect: false };
  }

  async function run(workspace: TodayGlanceWorkspace) {
    if (!isCurrent()) return;
    const label = workspaceIdentities[workspace].label;
    const id = toast.loading(`Checking ${label}…`);
    const { reconnect } = await syncWorkspace(workspace);
    // An account replaced during the sync gets no reread and no result.
    if (!isCurrent()) return void toast.dismiss(id);
    let glance: TodayGlance;
    try {
      glance = await queryClient.fetchQuery({ ...glanceOptions, staleTime: 0 });
    } catch (error) {
      if (!isCurrent()) return void toast.dismiss(id);
      toast.error(`Couldn’t check ${label}.`, { id, description: errorMessage(error) });
      return;
    }
    if (!isCurrent()) return void toast.dismiss(id);
    const source = glance.sources.find((entry) => entry.workspace === workspace);
    if (source?.coverage === "covered") toast.success(`${label} checked.`, { id });
    else if (source?.coverage === "stale")
      toast.info(`${label} is still syncing.`, {
        id,
        description: stillSyncingLine(source, glance.timeZone, new Date()),
      });
    else if (source?.coverage === "failed" && reconnect)
      toast.error(`${label} needs to be reconnected.`, {
        id,
        description: reconnectAdvice(workspace),
        action: {
          label: "Reconnect",
          onClick: () => isCurrent() && navigate(reconnectPath(workspace)),
        },
      });
    else if (source?.coverage === "not_connected")
      toast.error(`${label} isn’t connected.`, {
        id,
        action: { label: "Add", onClick: () => isCurrent() && navigate(setupPath(workspace)) },
      });
    else
      toast.error(`${label} still couldn’t be checked.`, {
        id,
        description: "nohmi will keep trying. You can retry later.",
      });
  }

  /** Whether the signed-in account is known; until then Retry is disabled, never a no-op. */
  const ready = !!scope;
  const retry = async (workspace: TodayGlanceWorkspace) => {
    if (!ready || retrying.current.has(workspace)) return;
    retrying.current.add(workspace);
    try {
      await run(workspace);
    } finally {
      retrying.current.delete(workspace);
    }
  };
  return { ready, retry };
}

export function CoverageSection({
  now,
  sources,
  timeZone,
}: {
  now: Date;
  sources: TodayGlanceSource[];
  timeZone: string;
}) {
  const needsReconnect = useReconnectNeeds(sources);
  const { ready, retry } = useCoverageRetry();
  return (
    <section aria-labelledby="today-coverage" className="today-briefing__coverage">
      <h3 id="today-coverage" className="today-briefing__label">
        Coverage
      </h3>
      <ul>
        {sources.map((source) => (
          <CoverageRow
            key={source.workspace}
            now={now}
            reconnect={source.coverage === "failed" && needsReconnect(source.workspace)}
            retry={() => void retry(source.workspace)}
            retryReady={ready}
            source={source}
            timeZone={timeZone}
          />
        ))}
      </ul>
    </section>
  );
}

function CoverageRow({
  now,
  reconnect,
  retry,
  retryReady,
  source,
  timeZone,
}: {
  now: Date;
  reconnect: boolean;
  retry: () => void;
  retryReady: boolean;
  source: TodayGlanceSource;
  timeZone: string;
}) {
  const label = workspaceIdentities[source.workspace].label;
  const status = (() => {
    switch (source.coverage) {
      case "covered":
        return source.checkedAt
          ? `Checked ${checkedClock(source.checkedAt, timeZone, now)}`
          : "Checked";
      case "stale":
        return stillSyncingLine(source, timeZone, now);
      case "failed":
        return "Couldn’t check";
      case "not_connected":
        return "Not connected";
      case "no_access":
        return "No access";
    }
  })();
  const canRetry = source.coverage === "failed" || source.coverage === "stale";
  const add = source.coverage === "not_connected";
  return (
    <li data-coverage={source.coverage} data-workspace={source.workspace}>
      <WorkspaceIcon size="sm" workspace={source.workspace} />
      <span className="today-briefing__source">{label}</span>
      <span className="today-briefing__source-status">{status}</span>
      {canRetry || add ? (
        <span className="today-briefing__repairs">
          {canRetry ? (
            <Button
              aria-label={`Retry ${label}`}
              disabled={!retryReady}
              onClick={retry}
              size="sm"
              variant="ghost"
            >
              Retry
            </Button>
          ) : null}
          {reconnect ? (
            <Button asChild size="sm" variant="ghost">
              <Link to={reconnectPath(source.workspace)}>Reconnect {label}</Link>
            </Button>
          ) : null}
          {add ? (
            <Button asChild size="sm" variant="ghost">
              <Link to={setupPath(source.workspace)}>Add {label}</Link>
            </Button>
          ) : null}
        </span>
      ) : null}
    </li>
  );
}
