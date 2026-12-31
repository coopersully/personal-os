import { EntityPicker } from "../../components/forms/entity-picker";
import type { Heading } from "./headings";

/** The page's headings, where there is no room for them beside it. One goes there. */
export const HeadingsSheet = ({
  headings,
  onPick,
  onClose,
}: {
  headings: readonly Heading[];
  onPick: (id: string) => void;
  onClose: () => void;
}) => (
  <EntityPicker
    title="Contents"
    icon="text"
    value={null}
    options={headings.map(({ id, title }) => ({ label: title, value: id }))}
    onChange={(id) => id && onPick(id)}
    onClose={onClose}
  />
);
