import {
  type FinanceSpendingGroup,
  financeGroupIcon,
  spendingGroupColor,
} from "@personal-os/domain";
import {
  BankIcon,
  CircleHelpIcon,
  DiningIcon,
  DollarIcon,
  EducationIcon,
  EntertainmentIcon,
  GiftIcon,
  GroceryCartIcon,
  HealthIcon,
  HouseIcon,
  LayersIcon,
  MerchantIcon,
  ReceiptIcon,
  SparklesIcon,
  TagsIcon,
  TransportIcon,
  TravelIcon,
  WalletIcon,
} from "@/components/icons";

/** A stable identity tint supports older responses and buckets without stored artwork. */
export function spendingGroupVisual(
  group: Pick<FinanceSpendingGroup, "id" | "kind" | "visual"> & { label?: string },
) {
  const color = spendingGroupColor(group);
  const stored = group.visual?.icon;
  const icon =
    stored && !["category", "bucket"].includes(stored)
      ? stored
      : financeGroupIcon(
          group.label ?? "",
          group.id === "uncategorized" ? "uncategorized" : (group.kind ?? "category"),
        );
  const icons = {
    category: TagsIcon,
    bucket: LayersIcon,
    uncategorized: CircleHelpIcon,
    home: HouseIcon,
    groceries: GroceryCartIcon,
    dining: DiningIcon,
    transport: TransportIcon,
    travel: TravelIcon,
    education: EducationIcon,
    gifts: GiftIcon,
    health: HealthIcon,
    entertainment: EntertainmentIcon,
    subscriptions: ReceiptIcon,
    shopping: MerchantIcon,
    income: DollarIcon,
    savings: BankIcon,
    debt: WalletIcon,
    lifestyle: SparklesIcon,
  };
  const Icon = icons[icon];
  return { color, icon, Icon, backgroundColor: `${color}26`, fillColor: `${color}3D` };
}
