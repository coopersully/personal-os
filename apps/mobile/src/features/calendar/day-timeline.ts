/** The least time an event is drawn for, so that its name fits. */
export const leastEventMinutes = 30;

/** "9", "Noon", "1": the hour beside a line of the day. */
export const hourWord = (hour: number) =>
  hour === 12 ? "Noon" : hour % 24 === 0 ? "12" : `${hour % 12}`;

/** "3:00" for a minute of the day. */
export const minuteWord = (minute: number) =>
  `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2, "0")}`;
