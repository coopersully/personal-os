import type { NoteSummary } from "@personal-os/domain";
import { EntityPicker } from "../../components/forms/entity-picker";
import { noteTitle, useNotes } from "./queries";

/** Puts a page inside another page or collection, or back on its own. */
export function MoveSheet({
  page,
  onMove,
  onClose,
}: {
  page: Pick<NoteSummary, "id" | "parentId">;
  onMove: (parentId: string | null) => void;
  onClose: () => void;
}) {
  const { data } = useNotes({ view: "all", limit: 500 });
  const pages = data?.pages ?? [];
  const parents = new Map(pages.map(({ id, parentId }) => [id, parentId]));
  /** A page can't go inside itself or anything under it. */
  const under = (id: string) => {
    const seen = new Set<string>();
    for (let at: string | null | undefined = id; at && !seen.has(at); at = parents.get(at)) {
      if (at === page.id) return true;
      seen.add(at);
    }
    return false;
  };
  return (
    <EntityPicker
      title="Move to"
      icon="note"
      value={page.parentId}
      options={[
        { label: "On its own", value: null, icon: "home" },
        ...pages
          .filter(({ id }) => !under(id))
          .map((one) => ({
            label: noteTitle(one),
            value: one.id,
            icon: one.kind === "collection" ? ("grid" as const) : ("note" as const),
          })),
      ]}
      onChange={(parentId) => {
        if (parentId !== page.parentId) onMove(parentId);
      }}
      onClose={onClose}
    />
  );
}
