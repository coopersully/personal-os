import { type FinanceMonth, financeMonthMoney } from "@personal-os/domain";
import { G, Rect, Text as SvgText } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { type MonthBar, monthBars, paycheckBlocks, valueBars, worthSteps } from "./months-shapes";

export const monthsArtHeight = 232;
export const paychecksArtHeight = 226;
export const categoryArtHeight = 220;
export const worthArtHeight = 272;

/** Went out, was kept, went out beyond what came in, and what the markets did. */
export const monthTone = { out: "#66c391", kept: "#ffd98a", over: "#f2a950", markets: "#8fdbe6" };
const white = "#ffffff";
const night = "#0c3626";
const ground = "#1d5f73";
const unknownMark = "?";

/** The month under its bar, on a white pill when it is the one picked. */
function MonthLabel({
  x,
  width,
  y,
  label,
  picked = false,
  size = 13,
}: {
  x: number;
  width: number;
  y: number;
  label: string;
  picked?: boolean;
  size?: number;
}) {
  const middle = x + width / 2;
  return (
    <>
      {picked && <Rect x={middle - 22} y={y - 17} width={44} height={24} rx={12} fill={white} />}
      <SvgText
        x={middle}
        y={y}
        textAnchor="middle"
        fontSize={size}
        fontWeight="600"
        fill={picked ? night : white}
      >
        {label}
      </SvgText>
    </>
  );
}

/** A month nohmi can't draw: its place, and a question mark instead of a made-up bar. */
function Unknown({ x, width, base, top }: { x: number; width: number; base: number; top: number }) {
  return (
    <>
      <Rect
        x={x + 1}
        y={top}
        width={width - 2}
        height={base - top}
        rx={6}
        fill="none"
        stroke={white}
        strokeWidth={1.8}
        strokeDasharray="3 5"
      />
      <SvgText
        x={x + width / 2}
        y={(base + top) / 2 + 6}
        textAnchor="middle"
        fontSize={18}
        fontWeight="700"
        fill={white}
      >
        {unknownMark}
      </SvgText>
    </>
  );
}

/** A bar's outline above what has happened: where it is expected to end up. */
function Coming({ x, width, top, base }: { x: number; width: number; top: number; base: number }) {
  if (base - top < 6) return null;
  return (
    <Rect
      x={x + 1}
      y={top + 1}
      width={width - 2}
      height={base - top - 3}
      rx={6}
      fill="none"
      stroke={white}
      strokeWidth={1.6}
      strokeDasharray="3 5"
      opacity={0.75}
    />
  );
}

function Bar({ bar, grown }: { bar: MonthBar; grown: number }) {
  const { x, width, base, inTop, outTop, over } = bar;
  // The smaller amount stands at the bottom. What is above it was kept, or was too much.
  const low = Math.max(inTop, outTop);
  const high = Math.min(inTop, outTop);
  const tall = (value: number) => (base - value) * grown;
  const bottom = tall(low);
  const above = tall(high) - bottom - 2;
  return (
    <>
      {bottom > 0 && (
        <Rect
          x={x}
          y={base - bottom}
          width={width}
          height={bottom}
          rx={Math.min(6, bottom / 2)}
          fill={monthTone.out}
        />
      )}
      {above > 0 && (
        <Rect
          x={x}
          y={base - bottom - 2 - above}
          width={width}
          height={above}
          rx={Math.min(6, above / 2)}
          fill={over ? monthTone.over : monthTone.kept}
        />
      )}
    </>
  );
}

/** What came in each month, and how much of it went out again. */
export function MonthBarsPicture({
  months,
  picked = null,
  height = monthsArtHeight,
  loading = false,
  width = 390,
  wide = false,
}: {
  months: readonly FinanceMonth[];
  picked?: string | null;
  height?: number;
  /** The banks are still sending the past, so its months are only places for now. */
  loading?: boolean;
  width?: number;
  /** Room for each month's own number above it. */
  wide?: boolean;
}) {
  const progress = useDrawing("finance months");
  const bars = wide
    ? monthBars(months, height, { width, inset: 24, gap: 22 }, 58)
    : monthBars(months, height, { width });
  const words = step(progress, 0.6, 1);
  return (
    <G>
      {bars.map((bar, index) => {
        const item = months[index];
        const pending = loading && item?.state !== "current";
        const kept = item?.totals?.keptCents ?? 0;
        const keptWords = `${financeMonthMoney(kept)}${item?.state === "current" ? " so far" : ""}`;
        const top = Math.min(bar.inTop, bar.outTop, bar.expectedTop ?? bar.base);
        return (
          <G key={bar.month}>
            <G opacity={picked && picked !== bar.month ? 0.38 : 1}>
              {pending ? (
                <Rect
                  x={bar.x}
                  y={bar.base - 88}
                  width={bar.width}
                  height={88}
                  rx={6}
                  fill={white}
                  opacity={0.14}
                />
              ) : bar.unknown ? (
                <Unknown x={bar.x} width={bar.width} base={bar.base} top={bar.base - 102} />
              ) : (
                <>
                  {bar.expectedTop !== null && (
                    <G opacity={words}>
                      <Coming
                        x={bar.x}
                        width={bar.width}
                        top={bar.expectedTop}
                        base={Math.min(bar.inTop, bar.outTop)}
                      />
                    </G>
                  )}
                  <Bar bar={bar} grown={step(progress, index * 0.06, 0.6 + index * 0.06)} />
                </>
              )}
              {wide && !pending && !bar.unknown && (
                <SvgText
                  x={bar.x + bar.width / 2}
                  y={top - 9}
                  opacity={words}
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight="600"
                  fill={kept < 0 ? monthTone.kept : white}
                >
                  {keptWords}
                </SvgText>
              )}
            </G>
            <MonthLabel
              x={bar.x}
              width={bar.width}
              y={bar.base + 22}
              label={bar.label}
              picked={picked === bar.month}
              size={wide ? 15 : 13}
            />
          </G>
        );
      })}
    </G>
  );
}

/** One block for every paycheck, so a month with three explains itself. */
export function PaychecksPicture({
  months,
  height = paychecksArtHeight,
}: {
  months: readonly FinanceMonth[];
  height?: number;
}) {
  const progress = useDrawing("finance paychecks");
  return (
    <G>
      {paycheckBlocks(months, height).map((column, index) => {
        const drop = (1 - step(progress, index * 0.06, 0.6 + index * 0.06)) * -40;
        return (
          <G key={column.month}>
            <G opacity={step(progress, index * 0.06, 0.4 + index * 0.06)}>
              {column.unknown ? (
                <Unknown
                  x={column.x}
                  width={column.width}
                  base={column.base}
                  top={column.base - 86}
                />
              ) : (
                column.blocks.map((block) => (
                  <Rect
                    key={block.y}
                    x={column.x + (block.expected ? 1 : 0)}
                    y={block.y + drop}
                    width={column.width - (block.expected ? 2 : 0)}
                    height={block.height}
                    rx={Math.min(8, block.height / 2)}
                    {...(block.expected
                      ? {
                          fill: "none",
                          stroke: monthTone.kept,
                          strokeWidth: 1.8,
                          strokeDasharray: "3 5",
                        }
                      : { fill: monthTone.kept })}
                  />
                ))
              )}
            </G>
            <MonthLabel
              x={column.x}
              width={column.width}
              y={column.base + 22}
              label={column.label}
            />
          </G>
        );
      })}
    </G>
  );
}

/** One category side by side, each month with its own number. */
export function CategoryPicture({
  id,
  months,
  values,
  height = categoryArtHeight,
}: {
  id: string;
  months: readonly { month: string }[];
  values: readonly (number | null)[];
  height?: number;
}) {
  const progress = useDrawing(`finance category ${id}`);
  const words = step(progress, 0.6, 1);
  return (
    <G>
      {valueBars(months, values, height).map((bar, index) => {
        const tall = (bar.base - bar.top) * step(progress, index * 0.06, 0.6 + index * 0.06);
        const inside = bar.base - bar.top >= 28;
        const text = financeMonthMoney(bar.value ?? 0);
        return (
          <G key={bar.month}>
            {bar.value === null ? (
              <Unknown x={bar.x} width={bar.width} base={bar.base} top={bar.base - 86} />
            ) : (
              <>
                {tall > 0 && (
                  <Rect
                    x={bar.x}
                    y={bar.base - tall}
                    width={bar.width}
                    height={tall}
                    rx={Math.min(6, tall / 2)}
                    fill={monthTone.out}
                    // The last one is this month, which isn't finished.
                    opacity={index === months.length - 1 ? 0.6 : 1}
                  />
                )}
                <SvgText
                  x={bar.x + bar.width / 2}
                  y={inside ? bar.top + 18 : bar.top - 7}
                  opacity={words}
                  textAnchor="middle"
                  fontSize={text.length > 5 ? 11 : 12.5}
                  fontWeight="600"
                  fill={inside ? night : white}
                >
                  {text}
                </SvgText>
              </>
            )}
            <MonthLabel x={bar.x} width={bar.width} y={bar.base + 22} label={bar.label} />
          </G>
        );
      })}
    </G>
  );
}

/** One step a month: what was kept, and what the markets did on top of it. */
export function WorthPicture({
  months,
  height = worthArtHeight,
}: {
  months: readonly FinanceMonth[];
  height?: number;
}) {
  const progress = useDrawing("finance net worth steps");
  const words = step(progress, 0.6, 1);
  return (
    <G>
      {worthSteps(months, height).map((part, index) => {
        const grown = step(progress, index * 0.06, 0.6 + index * 0.06);
        const kept = part.kept * grown;
        const markets = part.markets * grown;
        return (
          <G key={part.month}>
            <Rect
              x={part.x}
              y={part.start}
              width={part.width + 0.5}
              height={height - part.start}
              fill={ground}
            />
            {kept > 1.5 && (
              <Rect
                x={part.x + 1}
                y={part.start - kept}
                width={part.width - 2}
                height={kept - 1.5}
                fill={monthTone.kept}
              />
            )}
            {markets > 1.5 && (
              <Rect
                x={part.x + 1}
                y={part.start - kept - markets}
                width={part.width - 2}
                height={markets - 1.5}
                fill={monthTone.markets}
              />
            )}
            <SvgText
              x={part.x + part.width / 2}
              y={part.start - part.kept - part.markets - 9}
              opacity={words}
              textAnchor="middle"
              fontSize={12}
              fontWeight="600"
              fill={white}
            >
              {financeMonthMoney(part.change, true)}
            </SvgText>
            <MonthLabel x={part.x} width={part.width} y={height - 38} label={part.label} />
          </G>
        );
      })}
    </G>
  );
}
