import { View } from "react-native";
import { FormBody } from "../../components/forms/form-rows";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { AgentWorkItems } from "./agent-reviews";
import { PageBar } from "./phone-page";

/** Work agents prepared that waits for the person. */
export function AgentReviewsScreen() {
  const t = useTheme();
  const { state, session } = useAuth();
  if (!state.user) return null;
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <FormBody>
        <PageBar title="Waiting for your yes" />
        <AgentWorkItems key={`${state.user.id}:${session.epoch()}`} />
      </FormBody>
    </View>
  );
}
