import {
  type AdminUserChange,
  accountSetupWorkspaceSchema,
  type ManagedUser,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useConfirmAction } from "@/components/confirm-action";
import { type DataColumn, DataTable } from "@/components/data-table";
import { DataViewEmpty, DataViewLoading, DataViewRecovery } from "@/components/data-view-state";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { api } from "../../api.js";

const workspaces = accountSetupWorkspaceSchema.options;
const names = { calendar: "Calendar", tasks: "Tasks", mail: "Mail", finances: "Finances" };
const role = (user: ManagedUser) => (user.admin ? "Admin" : "Standard user");
const columns: DataColumn<ManagedUser>[] = [
  {
    id: "person",
    label: "Person",
    primary: true,
    width: 220,
    value: (user) => user.displayName,
    cell: (user) => (
      <span className="flex min-w-0 flex-col items-start">
        <span>{user.displayName}</span>
        <span className="max-w-full truncate text-xs text-muted-foreground">{user.email}</span>
      </span>
    ),
  },
  {
    id: "role",
    label: "Role",
    width: 115,
    value: role,
    cell: (user) => <Badge variant={user.admin ? "secondary" : "ghost"}>{role(user)}</Badge>,
  },
  {
    id: "workspaces",
    label: "Visible workspaces",
    width: 150,
    value: (user) => {
      const visible = workspaces.filter((key) => !user.hiddenWorkspaces.includes(key));
      return visible.length === workspaces.length
        ? "All workspaces"
        : visible.map((key) => names[key]).join(", ") || "None";
    },
  },
];

export function UserAdministration({ ownerId }: { ownerId: string }) {
  const client = useQueryClient();
  const accounts = useQuery({
    queryKey: ["managed-users", ownerId],
    queryFn: api.listManagedUsers,
  });
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = accounts.data?.find((user) => user.id === selectedId);
  const { confirm, confirmation } = useConfirmAction();
  const update = useFeedbackMutation({
    feedback: { action: "update this user", pending: "Updating user…", success: "User updated." },
    mutationFn: ({ user, change }: { user: ManagedUser; change: AdminUserChange }) =>
      api.changeManagedUser(user.id, change),
    onSuccess: async (_, { user }) => {
      if (user.id === ownerId) await client.invalidateQueries({ queryKey: ["me"] });
      await client.invalidateQueries({ queryKey: ["managed-users", ownerId] });
    },
  });
  const term = query.trim().toLowerCase();
  const rows =
    accounts.data?.filter((user) =>
      (user.displayName + " " + user.email).toLowerCase().includes(term),
    ) ?? [];
  return (
    <section aria-label="People" className="flex min-w-0 flex-col gap-3">
      <DataViewRecovery
        query={accounts}
        title="Couldn’t load people."
        unavailableLabel="People unavailable"
      />
      {accounts.isPending ? (
        <DataViewLoading label="Loading people" />
      ) : (
        accounts.data && (
          <>
            <DataTable
              caption={
                <Input
                  type="search"
                  aria-label="Search people"
                  placeholder="Search people"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full max-w-56"
                />
              }
              label="People"
              rows={rows}
              columns={columns}
              rowId={(user) => user.id}
              rowLabel={(user) => `Manage ${user.displayName}`}
              onOpen={(user) => setSelectedId(user.id)}
              storageKey={`admin-people:${ownerId}`}
              fileName="people.csv"
            />
            {!rows.length && (
              <DataViewEmpty title={term ? "No matching people" : "No people yet"} />
            )}
          </>
        )
      )}
      <ResponsiveDialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        {selected && (
          <ResponsiveDialogContent>
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>{selected.displayName}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="break-all">
                {selected.email}
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <ResponsiveDialogBody className="flex flex-col gap-6">
              <FieldSet>
                <FieldLegend>Account role</FieldLegend>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="secondary">{role(selected)}</Badge>
                  {!selected.admin &&
                    (selected.emailVerified ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={update.isPending}
                        onClick={() =>
                          confirm({
                            intent: "default",
                            title: `Make ${selected.displayName} an admin?`,
                            description:
                              "They’ll be able to invite people, promote users, and manage workspace visibility.",
                            actionLabel: "Make admin",
                            onConfirm: () =>
                              update.mutate({ user: selected, change: { kind: "promote" } }),
                          })
                        }
                      >
                        Make admin
                      </Button>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        Awaiting email verification
                      </span>
                    ))}
                </div>
              </FieldSet>
              <FieldSet>
                <FieldLegend>Visible workspaces</FieldLegend>
                <p className="text-sm text-muted-foreground">
                  These settings control what appears in the app. Agents and background work keep
                  their access.
                </p>
                <FieldGroup>
                  {workspaces.map((workspace) => (
                    <Field orientation="horizontal" key={workspace}>
                      <FieldLabel htmlFor={`visible-${workspace}`}>{names[workspace]}</FieldLabel>
                      <Switch
                        id={`visible-${workspace}`}
                        disabled={update.isPending}
                        checked={!selected.hiddenWorkspaces.includes(workspace)}
                        onCheckedChange={(visible) =>
                          update.mutate({
                            user: selected,
                            change: { kind: "visibility", workspace, visible },
                          })
                        }
                      />
                    </Field>
                  ))}
                </FieldGroup>
              </FieldSet>
            </ResponsiveDialogBody>
          </ResponsiveDialogContent>
        )}
      </ResponsiveDialog>
      {confirmation}
    </section>
  );
}
