import type { JSX, PropsWithChildren } from "react";
export declare function SecondaryItem(
  props: PropsWithChildren<{ attention?: boolean; onPress?: () => void }>,
): JSX.Element;
export declare function Collapsible(props: PropsWithChildren<{ expanded: boolean }>): JSX.Element;
export declare function AgentNote(props: { title: string; text: string }): JSX.Element;

export type CardsMenuProps = PropsWithChildren<{
  rows: {
    label: string;
    status: string;
    options: { value: string; label: string; disabled: boolean }[];
    choose: (value: string) => void;
  }[];
  hour: number;
  timezone: string;
  weekly: boolean;
  disabled: boolean;
  setHour: (hour: number) => void;
  setWeekly: (value: boolean) => void;
}>;
export declare function CardsMenu(props: CardsMenuProps): JSX.Element;

export declare function CardOptions(
  props: PropsWithChildren<{ title: string; description?: string; close: () => void }>,
): JSX.Element;

export type CardActionsProps = {
  disclosure?: boolean;
  label: string;
  actions: {
    id: string;
    label: string;
    icon: "clock" | "chevron";
    disabled?: boolean;
    onPress: () => void;
  }[];
};
export declare function CardActionsDropdown(props: CardActionsProps): JSX.Element;

export type SpendingSegmentProps = { label: string; amount: number; color: string };
export declare function SpendingSegment(props: SpendingSegmentProps): JSX.Element;
