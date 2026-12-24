import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";

/** Records a person can recognize by an icon, a color and a short description of their own. */
export const appearanceKindSchema = z.enum([
  "task_list",
  "task_project",
  "goal",
  "habit",
  "ritual",
  "calendar",
  "finance_category",
  "budget_bucket",
  "finance_goal",
  "finance_account",
  "mail_list",
]);
export type AppearanceKind = z.infer<typeof appearanceKindSchema>;

/**
 * Every icon a person can choose, with the words that find it. The same words suggest an icon from
 * a name, so the first match wins: keep narrow meanings above broad ones.
 */
export const appearanceIcons = {
  groceries: ["grocery", "groceries", "supermarket", "food shop"],
  coffee: ["coffee", "cafe", "tea"],
  dining: ["dining", "restaurant", "food", "meal", "meals", "eat", "cook", "cooking", "dinner"],
  running: ["run", "running", "marathon", "race"],
  swimming: ["swim", "swimming", "pool"],
  walking: ["walk", "walking", "steps", "hike"],
  bicycle: ["bike", "bicycle", "cycling"],
  basketball: ["basketball", "sport", "sports", "ball"],
  exercise: ["gym", "workout", "exercise", "fitness", "weights", "strength", "training"],
  meditation: ["meditate", "meditation", "yoga", "calm", "breathe", "pray", "prayer"],
  medicine: ["medicine", "medication", "meds", "pill", "pills", "vitamin", "vitamins", "pharmacy"],
  health: ["health", "doctor", "dentist", "medical", "therapy"],
  water: ["water", "hydrate", "drink"],
  bed: ["sleep", "bed", "rest", "bedtime"],
  pet: ["pet", "pets", "dog", "cat", "vet"],
  plant: ["plant", "plants", "garden", "gardening", "herb", "herbs"],
  tree: ["tree", "nature", "outdoors", "park", "camping"],
  music: ["music", "song", "songs", "guitar", "piano", "album", "concert"],
  headphones: ["podcast", "podcasts", "audio", "listen"],
  game: ["game", "games", "gaming"],
  entertainment: ["entertainment", "movie", "movies", "film", "tv", "show", "shows", "streaming"],
  camera: ["photo", "photos", "photography", "camera", "video"],
  palette: ["art", "design", "paint", "painting", "draw", "drawing", "creative", "decorate"],
  education: ["read", "reading", "book", "books", "study", "school", "class", "course", "learn"],
  code: ["code", "coding", "software", "app", "website", "developer"],
  laptop: ["computer", "laptop", "tech", "electronics"],
  phone: ["phone", "call", "calls"],
  travel: ["travel", "trip", "trips", "flight", "flights", "vacation", "holiday"],
  car: ["car", "gas", "fuel", "drive", "parking", "transport", "transportation", "commute"],
  location: ["place", "places", "location", "address", "map"],
  globe: ["world", "language", "spanish", "french", "international", "online"],
  repair: ["repair", "repairs", "fix", "maintenance", "tools", "renovation", "build"],
  home: ["home", "house", "apartment", "rent", "mortgage", "chores", "household"],
  clothes: ["clothes", "clothing", "laundry", "outfit", "wardrobe"],
  scissors: ["hair", "haircut", "salon", "barber", "craft", "crafts", "sewing"],
  shopping: ["shopping", "shop", "store", "buy", "purchases"],
  gift: ["gift", "gifts", "birthday", "birthdays", "present", "christmas", "donation"],
  umbrella: ["insurance", "emergency", "rainy day", "umbrella"],
  shield: ["security", "protect", "safety", "legal"],
  key: ["key", "keys", "password", "passwords", "access"],
  money: ["savings", "save", "saving", "fund", "nest egg"],
  bank: ["bank", "checking", "credit union", "loan", "debt"],
  wallet: ["wallet", "budget", "spending", "card", "cash", "finance", "finances", "money"],
  dollar: ["income", "pay", "paycheck", "salary", "dollar"],
  receipt: [
    "bill",
    "bills",
    "receipt",
    "receipts",
    "tax",
    "taxes",
    "subscription",
    "subscriptions",
  ],
  briefcase: ["work", "job", "office", "career", "business", "client"],
  people: ["family", "friends", "people", "team", "kids", "social", "church", "community"],
  heart: ["love", "date", "partner", "wedding", "relationship", "wellness", "personal"],
  mail: ["mail", "email", "newsletter", "newsletters", "letters"],
  note: ["note", "notes", "write", "writing", "journal", "essay", "blog", "document"],
  calendar: ["calendar", "event", "events", "schedule", "appointments"],
  clock: ["time", "clock", "later", "routine"],
  sun: ["morning", "day", "summer", "sunrise"],
  moon: ["evening", "night"],
  idea: ["idea", "ideas", "brainstorm", "someday"],
  trophy: ["win", "competition", "award", "champion"],
  flag: ["milestone", "launch", "finish"],
  target: ["goal", "goals", "target", "focus"],
  fire: ["streak", "urgent", "fire"],
  sparkles: ["clean", "cleaning", "fun", "new"],
  star: ["star", "favorite", "favorites", "important"],
  inbox: ["inbox"],
  project: ["project", "projects", "box", "moving"],
  list: ["list", "checklist", "errands", "todo"],
} as const satisfies Record<string, readonly string[]>;
export type AppearanceIcon = keyof typeof appearanceIcons;
export const appearanceIconNames = Object.keys(appearanceIcons) as [
  AppearanceIcon,
  ...AppearanceIcon[],
];
export const appearanceIconSchema = z.enum(appearanceIconNames);

export const appearanceColorSchema = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, "Use a color such as #3b82f6")
  .transform((value) => value.toLowerCase());

/** An absent field stays as it is; null goes back to the standard look. */
export const setAppearanceInputSchema = z
  .strictObject({
    icon: appearanceIconSchema.nullable().optional(),
    color: appearanceColorSchema.nullable().optional(),
    description: z
      .string()
      .trim()
      .max(500)
      .transform((value) => value || null)
      .nullable()
      .optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: "Choose an icon, a color or a description",
  });
export type SetAppearanceInput = z.input<typeof setAppearanceInputSchema>;

/** Icons stay text on the way out, so an older app can read an icon added after it shipped. */
export const appearanceSchema = z.object({
  kind: appearanceKindSchema,
  recordId: idSchema,
  icon: z.string().nullable(),
  color: z.string().nullable(),
  description: z.string().nullable(),
  updatedAt: isoDateTimeSchema,
});
export type Appearance = z.infer<typeof appearanceSchema>;

const words = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The icon a name brings to mind, or null when nothing fits. Whole words only. */
export function suggestAppearanceIcon(name: string): AppearanceIcon | null {
  const text = ` ${words(name)} `;
  if (!text.trim()) return null;
  return (
    appearanceIconNames.find((icon) =>
      appearanceIcons[icon].some((word) => text.includes(` ${word} `)),
    ) ?? null
  );
}

/** Icons whose name or words start with every word typed, in catalog order. */
export function searchAppearanceIcons(query: string): AppearanceIcon[] {
  const typed = words(query).split(" ").filter(Boolean);
  if (!typed.length) return [...appearanceIconNames];
  return appearanceIconNames.filter((icon) =>
    typed.every((part) =>
      [icon, ...appearanceIcons[icon]].some((word) =>
        word.split(" ").some((piece) => piece.startsWith(part)),
      ),
    ),
  );
}
