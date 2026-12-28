import { type FinanceGroupIcon, financeGroupIcon } from "@personal-os/domain";
import { hasPictures } from "../../components/picture-screen";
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

/** What a description could say, from the kind of category it is. */
const examples: Partial<Record<FinanceGroupIcon, string>> = {
  home: "Rent, repairs and things for the house.",
  groceries: "The weekly shop and cleaning supplies.",
  dining: "Restaurants, takeout and coffee.",
  transport: "Gas, parking, trains and rides.",
  travel: "Flights, hotels and money spent on trips.",
  subscriptions: "Streaming, apps and memberships.",
  health: "Doctors, prescriptions and the gym.",
  shopping: "Clothes, electronics and online orders.",
  income: "Paychecks and side work.",
  savings: "Money moved into savings.",
  debt: "Card and loan payments.",
  education: "Classes, books and tuition.",
  gifts: "Birthdays, holidays and donations.",
  entertainment: "Movies, concerts and games.",
};

function example(name: string) {
  if (/\bpets?\b/i.test(name)) return "Food, toys and the vet.";
  // The icon rules read "care" as "car", which would describe child care as gas and parking.
  return (
    examples[financeGroupIcon(name.replace(/care\b/i, ""))] ?? "What belongs in this category."
  );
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
      describe={hasPictures ? example(name) : "Food, toys and the vet."}
      inset={!hasPictures}
    />
  );
}
