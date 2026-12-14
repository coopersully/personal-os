import { View } from "react-native";
import { WorkspaceAddButton } from "../components/workspace-add-button";
import { TodaySkyProvider } from "../features/briefing/sky-context";
import Today from "../features/briefing/today";

/** The web bookmark and iOS workspace tab use the same Today feature. */
export default function TodayRoute() {
  return (
    <TodaySkyProvider enabled>
      <View style={{ flex: 1 }}>
        <Today />
        <WorkspaceAddButton />
      </View>
    </TodaySkyProvider>
  );
}
