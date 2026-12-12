import { type AgentAccount, agentPortraitPose } from "@personal-os/domain";
import { Image } from "react-native";
import acknowledge from "../../assets/agents/portrait-acknowledge.png";
import celebrate from "../../assets/agents/portrait-celebrate.png";
import consider from "../../assets/agents/portrait-consider.png";
import fold from "../../assets/agents/portrait-fold.png";
import greet from "../../assets/agents/portrait-greet.png";
import lean from "../../assets/agents/portrait-lean.png";
import listen from "../../assets/agents/portrait-listen.png";
import present from "../../assets/agents/portrait-present.png";
import ready from "../../assets/agents/portrait-ready.png";
import { useTheme } from "../theme";

// Metro needs literal asset paths. These are copies of the web masters in apps/web/public/brand/agents.
const pictures = {
  listen,
  greet,
  consider,
  present,
  lean,
  fold,
  acknowledge,
  celebrate,
  ready,
};
export function agentPortraitSource(account: AgentAccount): number {
  return pictures[agentPortraitPose(account)];
}
export function AgentPortrait({ account, size = 32 }: { account: AgentAccount; size?: number }) {
  const t = useTheme();
  return (
    <Image
      accessible={false}
      source={agentPortraitSource(account)}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.canvas }}
    />
  );
}
