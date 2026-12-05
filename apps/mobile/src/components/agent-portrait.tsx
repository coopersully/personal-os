import { type AgentAccount, agentPortraitPose } from "@personal-os/domain";
import { Image } from "react-native";
import acknowledge from "../../../web/public/brand/agents/portrait-acknowledge.png";
import celebrate from "../../../web/public/brand/agents/portrait-celebrate.png";
import consider from "../../../web/public/brand/agents/portrait-consider.png";
import fold from "../../../web/public/brand/agents/portrait-fold.png";
import greet from "../../../web/public/brand/agents/portrait-greet.png";
import lean from "../../../web/public/brand/agents/portrait-lean.png";
import listen from "../../../web/public/brand/agents/portrait-listen.png";
import present from "../../../web/public/brand/agents/portrait-present.png";
import ready from "../../../web/public/brand/agents/portrait-ready.png";
import { useTheme } from "../theme";

// Metro needs literal asset paths. Both renderers package these same nine masters.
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
