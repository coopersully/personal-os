import type { ManagedMailCandidate } from "./mail-managed.js";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
/** Compose the reviewed English reply from wall-clock fields without shifting the person's day or time. */
export function managedReplyText(candidate: ManagedMailCandidate) {
  return candidate.segments
    .map((segment) => {
      if (segment.kind === "date" && /^\d{4}-\d\d-\d\d$/.test(segment.value)) {
        const date = new Date(segment.value + "T00:00:00Z");
        if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === segment.value)
          return dateFormat.format(date);
      }
      if (segment.kind === "time" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(segment.value)) {
        const hour = Number(segment.value.slice(0, 2));
        return `${hour % 12 || 12}:${segment.value.slice(3)} ${hour >= 12 ? "PM" : "AM"}`;
      }
      return segment.value;
    })
    .join("");
}
