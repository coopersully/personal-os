import { motion } from "../theme";

/** A slide takes a little longer on screen than it is asked to. */
const onScreen = motion.slide + 50;
/** By then the page sliding in covers most of the one it slides over. */
const covers = motion.slide / 3;

/** Where the person is in a workspace's bar, and the slide that takes them there. */
export type Trip = {
  /** The place in the bar the person is at, and the one its page slides in over. */
  place: string | null;
  from: string | null;
  /** The page sliding in now, and when it is done. iOS starts the next slide only then. */
  sliding: string | null;
  until: number;
};

/** Being at a place without having slid there. */
export const startAt = (place: string | null): Trip => ({
  place,
  from: null,
  sliding: place,
  until: 0,
});

export function goTo(place: string | null, { place: last, sliding, until }: Trip, now: number) {
  // A page tapped during a slide comes in over the one that is arriving, not one that was skipped.
  if (now < until) return { place, from: sliding, sliding, until };
  // The page that had to wait is sliding in itself.
  if (sliding !== last && now < until + onScreen)
    return { place, from: last, sliding: last, until: until + onScreen };
  return { place, from: last, sliding: place, until: last === null ? 0 : now + onScreen };
}

/** The moments of one slide: when the new page is under most of the header, and when it has arrived. */
const slideFrom = (start: number) => ({
  start,
  covered: start + covers,
  arrived: start + motion.slide,
  end: start + onScreen,
});

/** The slides of a trip. A page that waits its turn has one of its own after the first. */
export function tripSlides({ place, sliding, until }: Trip) {
  const first = slideFrom(until - onScreen);
  return sliding === place ? [first] : [first, slideFrom(until)];
}
