import { requireOptionalNativeModule } from "expo";
import catalog from "../../../app-icons/catalog.json";
import black from "../../../assets/app-icons/Black.png";
import blueprint from "../../../assets/app-icons/Blueprint.png";
import calendar from "../../../assets/app-icons/Calendar.png";
import closeUp from "../../../assets/app-icons/CloseUp.png";
import evening from "../../../assets/app-icons/Evening.png";
import finances from "../../../assets/app-icons/Finances.png";
import fourLines from "../../../assets/app-icons/FourLines.png";
import graphite from "../../../assets/app-icons/Graphite.png";
import instrument from "../../../assets/app-icons/Instrument.png";
import mail from "../../../assets/app-icons/Mail.png";
import morning from "../../../assets/app-icons/Morning.png";
import night from "../../../assets/app-icons/Night.png";
import paper from "../../../assets/app-icons/Paper.png";
import ribbon from "../../../assets/app-icons/Ribbon.png";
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
  Ribbon: ribbon,
  FourLines: fourLines,
  Morning: morning,
  Evening: evening,
  Night: night,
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
