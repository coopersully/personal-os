import { type CloudAccount, cloudName } from "@personal-os/domain";
import { useId } from "react";
import { ClipPath, Defs, G, Path, Rect, Text as SvgText } from "react-native-svg";
import { cloudRoomLine, cloudShare, cloudTone } from "./cloud-look";
import { shorten, storageFill } from "./computers-look";

/** A cloud in a 104 by 66 box, its flat side at the bottom. */
const outline = "M24 64H78A18 18 0 0 0 81 28.3A26 26 0 0 0 32 20.5A22 22 0 0 0 24 64Z";
const box = { width: 104, height: 66, base: 64, top: 2 };

/** One account as a cloud on `base`, filled from the bottom. Signed out, it is dots. */
export function CloudShape({
  account,
  today,
  x,
  base,
  scale,
}: {
  account: CloudAccount;
  today: string;
  x: number;
  base: number;
  scale: number;
}) {
  const id = useId().replace(/:/g, "");
  const tone = cloudTone(account, today);
  const filled = (box.base - box.top) * cloudShare(account);
  return (
    <G
      transform={`translate(${x - (box.width / 2) * scale} ${base - box.base * scale}) scale(${scale})`}
    >
      {tone === "fog" ? (
        <Path
          d={outline}
          fill="none"
          stroke="#b9bcc8"
          strokeWidth={2.5 / scale}
          strokeDasharray={`${1 / scale} ${7 / scale}`}
          strokeLinecap="round"
        />
      ) : (
        <>
          <Defs>
            <ClipPath id={id}>
              <Path d={outline} />
            </ClipPath>
          </Defs>
          <Path d={outline} fill="#ffffff" fillOpacity={0.13} />
          <Rect
            clipPath={`url(#${id})`}
            x={0}
            y={box.base - filled}
            width={box.width}
            height={filled + 2}
            fill={storageFill[tone]}
          />
          <Path d={outline} fill="none" stroke="#e9e9ee" strokeWidth={2.5 / scale} />
        </>
      )}
    </G>
  );
}

/** Where each cloud floats, and how big. The sky holds four. */
export function cloudPlaces(count: number, width: number, largest: number) {
  const shown = Math.min(count, 4);
  const room = width / Math.max(shown, 1);
  return {
    shown,
    room,
    scale: Math.min(largest, (room - 16) / box.width),
    letters: Math.max(6, Math.floor(room / 8)),
  };
}

/** Every account side by side, each with its name and its room under it. */
export function CloudSky({
  accounts,
  today,
  width,
  base,
  largest,
}: {
  accounts: readonly CloudAccount[];
  today: string;
  width: number;
  /** Where the lower clouds rest. Every other one floats a little higher. */
  base: number;
  largest: number;
}) {
  const places = cloudPlaces(accounts.length, width, largest);
  return (
    <G>
      {accounts.slice(0, places.shown).map((account, index) => {
        const x = places.room * (index + 0.5);
        const rest = base - (index % 2 ? 16 : 0);
        return (
          <G key={account.id}>
            <CloudShape account={account} today={today} x={x} base={rest} scale={places.scale} />
            <SvgText
              x={x}
              y={rest + 23}
              fill="#ffffff"
              fontSize={14}
              fontWeight="600"
              textAnchor="middle"
            >
              {shorten(cloudName(account, accounts), places.letters)}
            </SvgText>
            <SvgText x={x} y={rest + 41} fill="#ffffff" fontSize={13} textAnchor="middle">
              {cloudRoomLine(account)}
            </SvgText>
          </G>
        );
      })}
    </G>
  );
}
