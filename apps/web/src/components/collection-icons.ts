import {
  CalendarIcon,
  HouseIcon,
  ListTodoIcon,
  ReceiptIcon,
  StarIcon,
  TargetIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/icons";

// Values are also stored in per-account sidebar preferences. Keep them stable.
export const collectionIconOptions = [
  { icon: ListTodoIcon, label: "List", value: "list" },
  { icon: HouseIcon, label: "Home", value: "home" },
  { icon: StarIcon, label: "Star", value: "star" },
  { icon: TargetIcon, label: "Goal", value: "target" },
  { icon: CalendarIcon, label: "Calendar", value: "calendar" },
  { icon: WalletIcon, label: "Money", value: "wallet" },
  { icon: UsersIcon, label: "People", value: "people" },
  { icon: ReceiptIcon, label: "Shopping", value: "receipt" },
] as const;
