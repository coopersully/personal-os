import { TodaySkyProvider } from "../features/briefing/sky-context";
import Today from "../features/briefing/today";

/** The web bookmark and iOS workspace tab use the same Today feature. */
export default function TodayRoute() {
  return (
    <TodaySkyProvider enabled>
      <Today />
    </TodaySkyProvider>
  );
}
