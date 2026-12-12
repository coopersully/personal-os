import calendarDarkAfter from "../../../assets/tour/calendar-dark-after.png";
import calendarDarkBefore from "../../../assets/tour/calendar-dark-before.png";
import calendarLightAfter from "../../../assets/tour/calendar-light-after.png";
import calendarLightBefore from "../../../assets/tour/calendar-light-before.png";
import chatDarkAfter from "../../../assets/tour/chat-dark-after.png";
import chatDarkBefore from "../../../assets/tour/chat-dark-before.png";
import chatLightAfter from "../../../assets/tour/chat-light-after.png";
import chatLightBefore from "../../../assets/tour/chat-light-before.png";
import financesDarkAfter from "../../../assets/tour/finances-dark-after.png";
import financesDarkBefore from "../../../assets/tour/finances-dark-before.png";
import financesLightAfter from "../../../assets/tour/finances-light-after.png";
import financesLightBefore from "../../../assets/tour/finances-light-before.png";
import mailDarkAfter from "../../../assets/tour/mail-dark-after.png";
import mailDarkBefore from "../../../assets/tour/mail-dark-before.png";
import mailLightAfter from "../../../assets/tour/mail-light-after.png";
import mailLightBefore from "../../../assets/tour/mail-light-before.png";
import tasksDarkAfter from "../../../assets/tour/tasks-dark-after.png";
import tasksDarkBefore from "../../../assets/tour/tasks-dark-before.png";
import tasksLightAfter from "../../../assets/tour/tasks-light-after.png";
import tasksLightBefore from "../../../assets/tour/tasks-light-before.png";
import todayDarkAfter from "../../../assets/tour/today-dark-after.png";
import todayDarkBefore from "../../../assets/tour/today-dark-before.png";
import todayLightAfter from "../../../assets/tour/today-light-after.png";
import todayLightBefore from "../../../assets/tour/today-light-before.png";
export const tourScreens = [
  {
    visibleHeight: 385,
    description: "My agent replies to the picnic request with a summary of Maya’s email.",
    light: [chatLightBefore, chatLightAfter],
    dark: [chatDarkBefore, chatDarkAfter],
  },
  {
    visibleHeight: 410,
    description: "Picnic prep gains a second task, Pick up the picnic blanket.",
    light: [tasksLightBefore, tasksLightAfter],
    dark: [tasksDarkBefore, tasksDarkAfter],
  },
  {
    visibleHeight: 500,
    description: "Saturday’s agenda adds a grocery run before the noon picnic.",
    light: [calendarLightBefore, calendarLightAfter],
    dark: [calendarDarkBefore, calendarDarkAfter],
  },
  {
    visibleHeight: 635,
    description: "Maya’s inbox thread opens into a draft reply for you to review.",
    light: [mailLightBefore, mailLightAfter],
    dark: [mailDarkBefore, mailDarkAfter],
  },
  {
    visibleHeight: 685,
    description: "Finance review backlog shows a flagged $18 Corner Market purchase.",
    light: [financesLightBefore, financesLightAfter],
    dark: [financesDarkBefore, financesDarkAfter],
  },
  {
    visibleHeight: 655,
    description: "Today brings the picnic schedule and prep tasks into one dashboard.",
    light: [todayLightBefore, todayLightAfter],
    dark: [todayDarkBefore, todayDarkAfter],
  },
] as const;
