import {
  type AppearanceIcon,
  appearanceIcons,
  suggestAppearanceIcon,
  type TaskList,
  type TaskProject,
} from "@personal-os/domain";
import { View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { entityDictionary } from "../../product/entities";
import { useTheme } from "../../theme";
import { listIcons, listTint, normalizedListColor } from "../tasks/list-presentation";
import type { Look, useLooks } from "./data";
import { standardColor } from "./look-colors";

/** The registry glyph for each icon a person can choose. */
export const lookIcons: Record<AppearanceIcon, IconName> = {
  groceries: "categoryGroceryCart",
  coffee: "coffee",
  dining: "categoryDining",
  running: "running",
  swimming: "swimming",
  walking: "walking",
  bicycle: "bicycle",
  basketball: "basketball",
  exercise: "exercise",
  meditation: "meditation",
  medicine: "medicine",
  health: "categoryHealth",
  water: "water",
  bed: "bed",
  pet: "pet",
  plant: "plant",
  tree: "tree",
  music: "music",
  headphones: "headphones",
  game: "game",
  entertainment: "categoryEntertainment",
  camera: "camera",
  palette: "palette",
  education: "categoryEducation",
  code: "code",
  laptop: "laptop",
  phone: "phone",
  travel: "categoryTravel",
  car: "categoryTransport",
  location: "location",
  globe: "globe",
  repair: "repair",
  home: "home",
  clothes: "clothes",
  scissors: "scissors",
  shopping: "shopping",
  gift: "categoryGift",
  umbrella: "umbrella",
  shield: "shield",
  key: "key",
  money: "moneyBag",
  bank: "finances",
  wallet: "wallet",
  dollar: "categoryDollar",
  receipt: "receipt",
  briefcase: "briefcase",
  people: "people",
  heart: "heart",
  mail: "mail",
  note: "note",
  calendar: "calendar",
  clock: "clock",
  sun: "today",
  moon: "moon",
  idea: "idea",
  trophy: "trophy",
  flag: "flag",
  target: "target",
  fire: "fire",
  sparkles: "categorySparkles",
  star: "star",
  inbox: "inbox",
  project: "project",
  list: "views",
};
const known = (icon: string | null): icon is AppearanceIcon => !!icon && icon in appearanceIcons;

/**
 * The icon to draw: the one chosen, then the one the name suggests, then the record's standard
 * one. An icon this version doesn't have yet falls through the same way.
 */
export function lookIcon(look: Look, name: string, fallback: IconName): IconName {
  if (known(look.icon)) return lookIcons[look.icon];
  const suggested = suggestAppearanceIcon(name);
  return suggested ? lookIcons[suggested] : fallback;
}

/** A list or project as the person set it up. A look chosen here wins over the list's older icon. */
export function containerLook(
  kind: "list" | "project",
  record: TaskList | TaskProject,
  look: Look,
) {
  const list = kind === "list" ? (record as TaskList) : undefined;
  const older = list?.icon && list.icon !== "list" ? listIcons[list.icon] : undefined;
  return {
    icon:
      list?.kind === "inbox"
        ? ("inbox" as const)
        : look.icon || !older
          ? lookIcon(look, record.name, entityDictionary[kind].icon)
          : older,
    color:
      look.color ??
      (normalizedListColor(list?.color) ||
        (list?.kind === "inbox" ? null : standardColor(record.id))),
  };
}

/** A habit's or goal's look, with a color of its own while the person has chosen none. */
export function recordLook(
  kind: "habit" | "goal",
  record: { id: string },
  looks: ReturnType<typeof useLooks>,
): Look {
  const look = looks(kind, record.id);
  return { ...look, color: look.color ?? standardColor(record.id) };
}

/** A record's icon on a soft patch of its own color. Lists are round and projects are square. */
export function RecordIcon({
  icon,
  color,
  shape = "square",
  size = 40,
  solid = false,
}: {
  icon: IconName;
  color?: string | null;
  shape?: "round" | "square";
  size?: number;
  /** Fills the patch with the color itself, for a card already tinted with it. */
  solid?: boolean;
}) {
  const t = useTheme();
  const tint = listTint(color, t.dark, t.secondary);
  return (
    <View
      testID="record-icon"
      style={{
        width: size,
        height: size,
        borderRadius: shape === "round" ? size / 2 : size * 0.28,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: solid ? tint : color ? `${tint}${t.dark ? "3d" : "24"}` : t.canvas,
      }}
    >
      <Icon name={icon} color={solid ? t.canvas : tint} size={Math.round(size * 0.55)} />
    </View>
  );
}
