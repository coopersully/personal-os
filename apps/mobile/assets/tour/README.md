# Tour screen captures

The 24 PNGs in this folder are paired captures of the real React Native workspace screens rendered
through Expo Web. Their source UI revision is `ef9ef7736239a8191b45a3b3713f22cab7710e4f`.
Capture each surface at a 393 × 852 logical viewport with a 2× device scale, in both light and dark
appearance, and save the sample scenario's pre-agent and post-agent state as `before` and `after`.
Keep the same picnic scenario across the six surfaces so the agent's work can be followed end to end:

| File prefix | Expo route | Screen surface | Example action shown after |
| --- | --- | --- | --- |
| `chat` | `/agent-chat` | Agent Chat | Summarize Maya's picnic request |
| `tasks` | `/tasks` | Tasks | Add the picnic blanket pickup |
| `calendar` | `/calendar` | Calendar | Place a grocery run before the picnic |
| `mail` | `/mail` | Mail | Prepare a reply for review |
| `finances` | `/finances` | Finances | Flag the Corner Market purchase for review |
| `today` | `/today` | Today | Bring the picnic schedule and prep tasks together |

The filenames form the complete six-surface × two-theme × two-state matrix. The workspace-tour test
checks every file's PNG signature and 786 × 1704 pixel dimensions (393 × 852 at 2×). Re-run that
focused test after refreshing captures. `welcome-orb.png` is generated separately from the orb and
eyes in `apps/web/public/icon.svg` by `node scripts/generate-app-mark.mjs`.
