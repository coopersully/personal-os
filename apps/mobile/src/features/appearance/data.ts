import { ApiClientError } from "@personal-os/api-client";
import {
  type Appearance,
  type AppearanceKind,
  type SetAppearanceInput,
  setAppearanceInputSchema,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { unusedColor } from "./look-colors";

export type Look = Pick<Appearance, "icon" | "color" | "description">;
const none: Look = { icon: null, color: null, description: null };
const looksKey = (owner: string | undefined) => ["appearances", owner] as const;

/** Every look the person has chosen. One read serves all workspaces. */
export function useAppearances(): readonly Appearance[] {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const { data } = useQuery({
    queryKey: looksKey(owner),
    queryFn: async () => {
      try {
        return await session.api().listAppearances();
      } catch (error) {
        // A server from before looks existed: every record keeps its standard icon.
        if (error instanceof ApiClientError && error.status === 404) return [];
        throw error;
      }
    },
    enabled: !!owner,
    staleTime: 60_000,
    // Standard icons stand in for a failed read, so nothing is missing from the page.
    meta: { scopedReadFeedback: true },
  });
  return data ?? unread;
}
const unread: readonly Appearance[] = [];

/** Finds one record's look among them; a record without one gets the standard look. */
export function useLooks() {
  const all = useAppearances();
  return (kind: AppearanceKind, id: string | undefined): Look =>
    all.find((item) => item.kind === kind && item.recordId === id) ?? none;
}

/**
 * The look of the record an editor has open. A saved record keeps each choice as soon as it is
 * made. A record being created has no id yet, so its look waits for `saveFor` once it exists.
 */
export function useRecordLook(kind: AppearanceKind, id: string | undefined) {
  const { session, state } = useAuth();
  const client = useQueryClient();
  const looks = useLooks();
  const [draft, setDraft] = useState<Partial<Look>>({});
  const [pending, setPending] = useState(false);
  const key = looksKey(state.user?.id);

  async function write(recordId: string, change: Partial<Look>, announce: boolean) {
    const toast = announce ? actionToast("Saving look…").loading() : undefined;
    setPending(true);
    try {
      const input = setAppearanceInputSchema.parse(change) as SetAppearanceInput;
      const saved = await session.api().setAppearance(kind, recordId, input);
      client.setQueryData<Appearance[]>(key, (rows = []) => [
        ...rows.filter((row) => row.kind !== kind || row.recordId !== recordId),
        saved,
      ]);
      void client.invalidateQueries({ queryKey: key });
      if (announce) actionToast("Look saved").success({ id: toast });
      return true;
    } catch {
      actionToast(
        announce
          ? "Couldn’t save the look. Try again."
          : "Saved, but without the icon and color you chose. Open it to choose them again.",
      ).error({ id: toast });
      return false;
    } finally {
      setPending(false);
    }
  }

  return {
    look: id ? looks(kind, id) : { ...none, ...draft },
    pending,
    /** A look chosen for a record that isn't saved yet. */
    drafted: !id && Object.keys(draft).length > 0,
    /** True once the choice is kept, so the sheet can close. */
    change: async (change: Partial<Look>) => {
      if (id) return write(id, change, true);
      setDraft((current) => ({ ...current, ...change }));
      return true;
    },
    /**
     * Gives a record just created the look chosen for it. Never undoes the record. `standard` is
     * what the form showed before any choice.
     */
    saveFor: async (recordId: string, standard: Partial<Look> = {}) => {
      const chosen = { ...standard, ...draft };
      if (!id && Object.keys(chosen).length) await write(recordId, chosen, false);
    },
  };
}
export type RecordLook = ReturnType<typeof useRecordLook>;

/**
 * The color a new record starts with, given the colors already in use. It is settled once those
 * are known, so saving the record doesn't change what the form shows.
 */
export function useNewColor(first: string, used: readonly string[] | undefined) {
  const settled = useRef<string>(undefined);
  if (used) settled.current ??= unusedColor(first, used);
  return settled.current ?? first;
}
