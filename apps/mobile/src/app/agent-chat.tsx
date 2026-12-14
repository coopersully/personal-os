import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ManagerConversation } from "../features/manager/conversation";
import { useTheme } from "../theme";

export default function AgentChatScreen() {
  const theme = useTheme();
  const container = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0);
  return (
    <SafeAreaView
      edges={["bottom", "left", "right"]}
      style={{ flex: 1, backgroundColor: theme.canvas }}
    >
      <View
        ref={container}
        collapsable={false}
        style={{ flex: 1 }}
        onLayout={() => container.current?.measureInWindow((_x, y) => setTop(y))}
      >
        <ManagerConversation keyboardVerticalOffset={top} />
      </View>
    </SafeAreaView>
  );
}
