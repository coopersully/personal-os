import { useAppearances, useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { lookIcon } from "../appearance/record-icon";
import { categoryIcon, categoryLabel } from "./category-presentation";
import { useFinanceRead } from "./data";

const useCategories = (enabled = true) =>
  useFinanceRead(["categories"], (api) => api.getFinanceCategories(), enabled);

/**
 * Draws a category's chosen icon wherever its name appears, and the standard one otherwise. Finance
 * rows carry a category's name rather than its id, so the person's categories connect the two. They
 * are read only once a category has a look.
 */
export function useCategoryIcon(): typeof categoryIcon {
  const looks = useAppearances().filter((item) => item.kind === "finance_category" && item.icon);
  const { data } = useCategories(looks.length > 0);
  return (label, supplied, fallback) => {
    const standard = categoryIcon(label, supplied, fallback);
    const id = data?.find((item) => item.name === label)?.id;
    const look = id && looks.find((item) => item.recordId === id);
    return look ? lookIcon(look, "", standard) : standard;
  };
}

/** The icon, color and description of the category with this name. */
export function CategoryLookRow({ name }: { name: string }) {
  const { data } = useCategories();
  const id = data?.find((item) => item.name === name)?.id;
  return id ? <CategoryLook key={id} id={id} name={name} /> : null;
}
function CategoryLook({ id, name }: { id: string; name: string }) {
  return (
    <LookRow
      record={useRecordLook("finance_category", id)}
      name={categoryLabel(name)}
      fallback={categoryIcon(name)}
      standard={{ icon: categoryIcon(name) }}
      describe="Food, toys and the vet."
    />
  );
}
