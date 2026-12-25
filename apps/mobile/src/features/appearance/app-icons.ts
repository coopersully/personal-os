import { requireOptionalNativeModule } from "expo";
import catalog from "../../../app-icons/catalog.json";
import black from "../../../assets/app-icons/Black.png";
import blueprint from "../../../assets/app-icons/Blueprint.png";
import calendar from "../../../assets/app-icons/Calendar.png";
import closeUp from "../../../assets/app-icons/CloseUp.png";
import finances from "../../../assets/app-icons/Finances.png";
import fingerprint from "../../../assets/app-icons/Fingerprint.png";
import fourLines from "../../../assets/app-icons/FourLines.png";
import graphite from "../../../assets/app-icons/Graphite.png";
import instrument from "../../../assets/app-icons/Instrument.png";
import keycap from "../../../assets/app-icons/Keycap.png";
import mail from "../../../assets/app-icons/Mail.png";
import moon from "../../../assets/app-icons/Moon.png";
import paper from "../../../assets/app-icons/Paper.png";
import sunrise from "../../../assets/app-icons/Sunrise.png";
import tasks from "../../../assets/app-icons/Tasks.png";
import walnut from "../../../assets/app-icons/Walnut.png";

const pictures: Record<string, number> = {
  Graphite: graphite,
  Paper: paper,
  Black: black,
  Walnut: walnut,
  Blueprint: blueprint,
  CloseUp: closeUp,
  Instrument: instrument,
  Keycap: keycap,
  Fingerprint: fingerprint,
  FourLines: fourLines,
  Sunrise: sunrise,
  Moon: moon,
  Mail: mail,
  Tasks: tasks,
  Calendar: calendar,
  Finances: finances,
};

export type AppIcon = { id: string; label: string; picture: number | undefined };
/** Every icon a person can pick, in the order the picker shows them. */
export const appIcons: readonly AppIcon[] = catalog.map(({ id, label }) => ({
  id,
  label,
  picture: pictures[id],
}));

/** The app's own icon, which iOS names by having no name. */
const primary = "Graphite";
const prefix = "AppIcon-";

type AppIconModule = {
  current(): Promise<string | null>;
  set(name: string | null): Promise<void>;
};
const native = requireOptionalNativeModule<AppIconModule>("AppIcon");

/** False in the browser, on the Mac and in an iPhone build from before the icons were added. */
export const canChangeAppIcon = native !== null;

export async function currentAppIcon(): Promise<string> {
  const name = await native?.current();
  return name?.startsWith(prefix) ? name.slice(prefix.length) : primary;
}

export async function setAppIcon(id: string): Promise<void> {
  if (!native) throw new Error("This build can’t change its icon.");
  await native.set(id === primary ? null : `${prefix}${id}`);
}
