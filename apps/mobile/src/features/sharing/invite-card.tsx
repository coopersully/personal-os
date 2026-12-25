import type { ProjectInvite } from "@personal-os/domain";
import type { DecisionFace } from "../decisions/decision-card";
import { ThingPicture } from "../decisions/decision-pictures";
import { AvatarStack } from "./avatars";
import { inviteFacts, sharingPrivacyLine } from "./format";

/** An invite as one yes or no: who asks, who is already there, and what joining shares. */
export const inviteFace = (invite: ProjectInvite): DecisionFace => ({
  workspace: "tasks",
  about: `${invite.invitedBy.displayName} invited you`,
  question: `Join ${invite.projectName}?`,
  detail: inviteFacts(invite),
  reason: sharingPrivacyLine,
  picture: (
    <ThingPicture
      leading={<AvatarStack people={invite.members} size={36} max={3} />}
      title={invite.projectName}
      sub={inviteFacts(invite)}
    />
  ),
  yesLabel: "Join",
  noLabel: "Not now",
});
