import type { ManagedMailProfile, ManagedMailState } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import { ContentSkeleton } from "@/components/content-skeleton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { ManagedMailDeck } from "./managed-deck";
import { ManagedMailLists } from "./managed-lists";

import { managedMailKey, managedMailViews } from "./managed-navigation";
export function ManagedMailPage({
  view,
  inactiveFallback = <Navigate replace to="/mail" />,
}: {
  view: keyof typeof managedMailViews;
  inactiveFallback?: ReactNode;
}) {
  const [params] = useSearchParams();
  const target = params.get("decision");
  const state = useQuery({
    queryKey: managedMailKey,
    queryFn: api.getManagedMailState,
    refetchInterval: 30_000,
  });
  const hosts = useQuery({
    queryKey: ["managed-mail-hosts"],
    queryFn: api.getManagedMailHostSetup,
    enabled: view === "decisions",
  });
  if (view === "decisions") {
    if (hosts.isPending) return <ContentSkeleton label="Checking Mail upkeep" />;
    if (!hosts.data?.schedules.some((s) => s.state === "active")) return inactiveFallback;
  }
  return (
    <section className="wide-page mx-auto grid w-full max-w-3xl content-start gap-5 pb-8">
      <h1 className="text-xl font-semibold">{managedMailViews[view]}</h1>
      <QueryFeedback query={state} title="Couldn’t load the Mail assistant." />
      {state.isPending && <ContentSkeleton label="Loading Mail assistant" rows={3} />}
      {state.data &&
        (view === "setup" ? (
          <>
            <ManagedMailSetup state={state.data} />
            <MailHostSetup />
          </>
        ) : (
          <>
            {!state.data.profile.setupComplete && (
              <Button asChild variant="outline">
                <Link to="/mail?managed=setup">Set up the Mail assistant</Link>
              </Button>
            )}
            {view === "lists" ? (
              <ManagedMailLists lists={state.data.lists} />
            ) : (
              <ManagedMailDeck state={state.data} target={target} key={target} />
            )}
          </>
        ))}
    </section>
  );
}

const levels = { quiet: "Quiet", balanced: "Balanced", proactive: "Proactive" } as const;
const axes = { flag: "Flag emails", alerts: "Alert me", followUp: "Follow up" } as const;

function ManagedMailSetup({ state }: { state: ManagedMailState }) {
  const [profile, setProfile] = useState(state.profile);
  const builtin = state.lists.filter((list) => list.kind !== "custom");
  const [enabled, setEnabled] = useState(() =>
    builtin.filter((list) => list.enabled).map((list) => list.id),
  );
  const client = useQueryClient();
  const save = useFeedbackMutation({
    feedback: {
      action: "save Mail assistant settings",
      pending: "Saving Mail settings…",
      success: "Mail settings saved.",
    },
    mutationFn: () =>
      api.updateManagedMailProfile({ ...profile, setupComplete: true, enabledListIds: enabled }),
    onSuccess: () => client.invalidateQueries({ queryKey: managedMailKey }),
  });
  const forget = useFeedbackMutation({
    feedback: {
      action: "remove the Mail preference",
      pending: "Removing preference…",
      success: "Preference removed.",
    },
    mutationFn: api.removeManagedMailPreference,
    onSuccess: () => client.invalidateQueries({ queryKey: managedMailKey }),
  });
  function level(key: "preset" | keyof typeof axes, value: ManagedMailProfile["preset"]) {
    setProfile((p) =>
      key === "preset"
        ? { ...p, preset: value, flag: value, alerts: value, followUp: value }
        : { ...p, [key]: value },
    );
  }
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <fieldset disabled={save.isPending} className="grid gap-4">
        <legend className="mb-2 font-medium">Stewardship profile</legend>
        {Object.entries({ preset: "Profile", ...axes }).map(([key, label]) => (
          <label
            htmlFor={`mail-level-${key}`}
            key={key}
            className="flex items-center justify-between gap-3"
          >
            {label}
            <NativeSelect
              id={`mail-level-${key}`}
              aria-label={label}
              value={profile[key as keyof typeof axes | "preset"]}
              onChange={(e) =>
                level(
                  key as keyof typeof axes | "preset",
                  e.target.value as ManagedMailProfile["preset"],
                )
              }
            >
              {Object.entries(levels).map(([value, title]) => (
                <NativeSelectOption key={value} value={value}>
                  {title}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        ))}
        <label htmlFor="managed-mail-goal" className="grid gap-1">
          Mail goal
          <Input
            id="managed-mail-goal"
            maxLength={2000}
            value={profile.goal}
            onChange={(e) => setProfile({ ...profile, goal: e.target.value })}
          />
        </label>
        <label htmlFor="managed-mail-instructions" className="grid gap-1">
          Instructions
          <Textarea
            id="managed-mail-instructions"
            maxLength={8000}
            value={profile.instructions}
            onChange={(e) => setProfile({ ...profile, instructions: e.target.value })}
          />
        </label>
      </fieldset>
      <fieldset disabled={save.isPending} className="grid gap-3">
        <legend className="mb-2 font-medium">Managed lists</legend>
        {builtin.map((list) => (
          <label htmlFor={`enable-${list.id}`} className="flex items-center gap-2" key={list.id}>
            <Checkbox
              id={`enable-${list.id}`}
              checked={enabled.includes(list.id)}
              onCheckedChange={(checked) =>
                setEnabled((ids) =>
                  checked ? [...ids, list.id] : ids.filter((id) => id !== list.id),
                )
              }
            />
            {list.title}
          </label>
        ))}
      </fieldset>
      {!!state.appliedPreferences?.length && (
        <section className="grid gap-2">
          <h2 className="font-medium">Learned preferences</h2>
          {state.appliedPreferences.map((preference) => (
            <div key={preference.id} className="flex items-center justify-between gap-2">
              <p>{preference.summary}</p>
              <Button
                type="button"
                variant="ghost"
                disabled={forget.isPending}
                onClick={() => forget.mutate(preference.id)}
              >
                Remove
              </Button>
            </div>
          ))}
        </section>
      )}
      <Button className="justify-self-start" type="submit" disabled={save.isPending}>
        Save settings
      </Button>
    </form>
  );
}

function MailHostSetup() {
  const client = useQueryClient();
  const disconnect = useFeedbackMutation({
    mutationFn: (saved: { id: string; version: number }) =>
      api.cancelManagedMailHost(saved.id, saved.version),
    feedback: {
      action: "disconnect the Mail host",
      pending: "Disconnecting Mail host…",
      success: "Mail host disconnected.",
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["managed-mail-hosts"] }),
  });
  const status = useQuery({
    queryKey: ["managed-mail-hosts"],
    queryFn: api.getManagedMailHostSetup,
  });
  const copy = useFeedbackMutation({
    feedback: {
      action: "copy the installation instructions",
      pending: "Copying instructions…",
      success: "Installation instructions copied.",
    },
    mutationFn: (value: string) => navigator.clipboard.writeText(value),
  });
  return (
    <section className="grid gap-3 border-t pt-4">
      <h2 className="font-medium">Recurring Mail maintenance</h2>
      <QueryFeedback query={status} title="Couldn’t load Mail automation setup." />
      {status.data && (
        <>
          {status.data.schedules.length ? (
            status.data.schedules.map((schedule) => (
              <div key={schedule.id}>
                <strong>{schedule.label}</strong> ·{" "}
                {schedule.hostSurface === "codex_desktop" ? "Codex" : "Claude"} ·{" "}
                {schedule.state === "revoked"
                  ? "disconnected"
                  : schedule.state.replaceAll("_", " ")}
                <p className="text-sm text-muted-foreground">{schedule.hostAutomationId}</p>
                <p className="text-sm text-muted-foreground">
                  {schedule.lastObservedAt
                    ? `Last check ${new Date(schedule.lastObservedAt).toLocaleString()}`
                    : "Awaiting first check"}
                </p>
                {schedule.state === "active" && (
                  <details className="mt-2">
                    <summary>Disconnect host</summary>
                    <p className="my-2 text-sm">
                      Disconnecting retires unfinished work after its running lease ends. Manage the
                      external schedule in its host.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={disconnect.isPending}
                      onClick={() => disconnect.mutate(schedule)}
                    >
                      Disconnect from nohmi
                    </Button>
                  </details>
                )}
              </div>
            ))
          ) : (
            <p className="text-sm">No host has registered a recurring Mail check.</p>
          )}
          <details>
            <summary>Host installation instructions</summary>
            <p className="my-2 whitespace-pre-wrap text-sm">{status.data.bootstrap}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={copy.isPending}
              onClick={() => copy.mutate(status.data.bootstrap)}
            >
              Copy instructions
            </Button>
          </details>
        </>
      )}
    </section>
  );
}
