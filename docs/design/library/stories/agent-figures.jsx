import React, { useState } from "react";
import { AgentAvatar, AgentPortraitDirectory } from "@/components/agent-identity";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { FinanceActivityEntry } from "@/features/finances/activity-entry";
import { AuthorizedConnectionPicker } from "@/features/finances/automation-registration";
import { AccountForm, AgentAccountRow } from "@/features/settings/agent-accounts";
import { ProfileSection } from "@/features/settings/profile-rows";
import finance from "./finance-fixtures.json";

const examples = [
  ["listen", "Alder", "codex", "Personal", "Sunday budget", "00000000-0000-4000-8000-000000000004"],
  ["greet", "Rowan", "claude", "Studio", "Studio supplies", "00000000-0000-4000-8000-000000000007"],
  ["consider", "Ash", "codex", "Household", "Grocery plan", "00000000-0000-4000-8000-000000000006"],
  [
    "present",
    "Olive",
    "codex",
    "Personal",
    "Sunday budget",
    "00000000-0000-4000-8000-000000000009",
  ],
  ["lean", "Aspen", "claude", "Studio", "Studio supplies", "00000000-0000-4000-8000-000000000001"],
  ["fold", "Birch", "codex", "Household", "Grocery plan", "00000000-0000-4000-8000-000000000000"],
  [
    "acknowledge",
    "Cedar",
    "codex",
    "Personal",
    "Sunday budget",
    "00000000-0000-4000-8000-000000000003",
  ],
  [
    "celebrate",
    "Maple",
    "claude",
    "Studio",
    "Studio supplies",
    "00000000-0000-4000-8000-000000000002",
  ],
  ["ready", "Elm", "codex", "Household", "Grocery plan", "00000000-0000-4000-8000-000000000005"],
];
const accounts = examples.map(([id, displayName, platform, accountLabel, , avatarSeed]) => ({
  id,
  displayName,
  platform,
  accountLabel,
  avatarSeed,
  avatarVersion: 1,
}));
export function AgentFigureExamples() {
  return (
    <AgentPortraitDirectory.Provider value="../../../apps/web/public/brand/agents/">
      <AgentExamples />
    </AgentPortraitDirectory.Provider>
  );
}
function AgentExamples() {
  const [directory, setDirectory] = useState(accounts);
  const [selected, select] = useState("listen");
  const [editing, setEditing] = useState(false);
  const account = directory.find((a) => a.id === selected);
  return (
    <div className="agent-contexts">
      <ProfileSection title="Agent profile">
        {account && (
          <div className="agent-profile-figure bg-muted">
            <AgentAvatar account={account} large />
          </div>
        )}
        {account ? (
          <AgentAccountRow account={account} connectionCount={1} onEdit={() => setEditing(true)} />
        ) : (
          <p className="p-4">Choose a connection.</p>
        )}
      </ProfileSection>
      <ProfileSection title="Connection picker">
        <div className="p-4">
          <AuthorizedConnectionPicker
            id="agent-preview-connection"
            eligible={directory.map((a) => ({
              id: a.id,
              label: a.accountLabel || a.displayName,
              agentAccount: a,
            }))}
            connection={selected}
            onChange={select}
          />
        </div>
      </ProfileSection>
      <section aria-label="Agent activity">
        <h2 className="mb-2 px-1 text-xs font-medium text-muted-foreground">Activity</h2>
        {account ? (
          <FinanceActivityEntry
            key={selected}
            entry={{
              ...finance.activity,
              agentAccount: account,
              explanation: examples.find((row) => row[0] === selected)[4],
              evidence: { ...finance.activity.evidence, totalChanges: 1, nextCursor: null },
            }}
          />
        ) : (
          <p className="p-4">Choose a connection.</p>
        )}
      </section>
      <ResponsiveDialog open={editing} onOpenChange={setEditing}>
        <ResponsiveDialogContent aria-describedby={undefined}>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit agent account</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          {account && (
            <AccountForm
              key={selected}
              account={account}
              pending={false}
              save={async (patch) => {
                setDirectory(directory.map((a) => (a.id === selected ? { ...a, ...patch } : a)));
                setEditing(false);
              }}
            />
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </div>
  );
}
