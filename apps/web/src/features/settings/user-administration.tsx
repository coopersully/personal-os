import {
  type AdminUserChange,
  accountSetupWorkspaceSchema,
  type ManagedUser,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { api } from "../../api";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation";

export function UserAdministration({ ownerId }: { ownerId: string }) {
  const client = useQueryClient();
  const accounts = useQuery({
    queryKey: ["managed-users", ownerId],
    queryFn: api.listManagedUsers,
  });
  const update = useFeedbackMutation({
    feedback: { action: "update this user", pending: "Updating user…", success: "User updated." },
    mutationFn: ({ user, change }: { user: ManagedUser; change: AdminUserChange }) =>
      api.changeManagedUser(user.id, change),
    onSuccess: async (_, { user }) => {
      if (user.id === ownerId) await client.invalidateQueries({ queryKey: ["me"] });
      await client.invalidateQueries({ queryKey: ["managed-users", ownerId] });
    },
  });
  return (
    <section aria-label="User administration" className="space-y-4">
      <h2 className="text-lg font-semibold">People and workspaces</h2>
      {accounts.isPending && <p>Loading people…</p>}
      {accounts.isError && (
        <Button variant="outline" onClick={() => void accounts.refetch()}>
          Retry loading people
        </Button>
      )}
      {accounts.data?.map((user) => (
        <fieldset
          key={user.id}
          disabled={update.isPending}
          className="space-y-2 rounded-lg border p-4"
        >
          <legend className="px-1 font-medium">
            {user.displayName} · {user.email}
          </legend>
          {user.admin ? (
            <span>Admin</span>
          ) : !user.emailVerified ? (
            <span>Awaiting email verification</span>
          ) : (
            <Button
              variant="outline"
              onClick={() => update.mutate({ user, change: { kind: "promote" } })}
            >
              Make admin
            </Button>
          )}
          <p className="text-sm">Visible workspaces</p>
          <div className="flex flex-wrap gap-4">
            {accountSetupWorkspaceSchema.options.map((workspace) => (
              <label key={workspace} className="flex items-center gap-2 capitalize">
                <input
                  type="checkbox"
                  checked={!user.hiddenWorkspaces.includes(workspace)}
                  onChange={(event) =>
                    update.mutate({
                      user,
                      change: { kind: "visibility", workspace, visible: event.target.checked },
                    })
                  }
                />
                {workspace}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </section>
  );
}
