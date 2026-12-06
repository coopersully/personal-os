import lists from "../../../../../design-assets/campaign/task-lists.json";

export const storyIds = ["premiere", "ride", "books"] as const;
export type StoryId = (typeof storyIds)[number];
export const taskLists = lists;
export type Beat = { suggestion: string; question: string; answer: string };
type LedgerRow = [string, string, string];
export type LandingStory = {
  photo: string;
  alt: string;
  tasks: Beat;
  mail: Beat & { subject: string; message: string };
  calendar: Beat & { events: [LedgerRow, LedgerRow]; days: [string, string] };
  finances: Beat & { rows: LedgerRow[] };
  decision: {
    title: string;
    summary: string;
    reason: string;
    to: string;
    replies: { label: string; body: string }[];
  };
};
export const stories: Record<StoryId, LandingStory> = {
  premiere: {
    photo: "pottery",
    alt: "A potter shapes a vessel on the wheel.",
    tasks: {
      suggestion: "Deliver the final cut before the projection check.",
      question: "What comes next?",
      answer: "The projection check, Thursday at six.",
    },
    mail: {
      suggestion: "Doors open at six. Want to forward Dad the details?",
      question: "Where’s his seat?",
      answer: "Front row. Maya reserved it.",
      subject: "Maya · Friday’s screening",
      message: "We’ll open the cinema at six. Your dad’s seat is reserved in the front row.",
    },
    calendar: {
      suggestion: "Your shift ends at five. You have an hour before doors open.",
      question: "Where are we meeting?",
      answer: "At the cinema doors at six.",
      days: ["Thu 22", "Fri 23"],
      events: [
        ["Projection check", "6–7 pm", "Cinema · Thursday"],
        ["Meet Dad at the doors", "6 pm", "Cinema · Friday"],
      ],
    },
    finances: {
      suggestion: "The crew and venue are paid. There’s $3,200 left from the grant.",
      question: "What did the venue cost?",
      answer: "$600. The crew payment was $1,200.",
      rows: [
        ["Film grant", "+$5,000", "Income · Production grant"],
        ["Crew payment", "−$1,200", "Production · Settled expense"],
        ["Venue rental", "−$600", "Venue · Settled expense"],
      ],
    },
    decision: {
      title: "A second screening?",
      summary: "Maya would like to show the film again.",
      reason: "You know which evenings you can get away from work.",
      to: "Maya at the cinema",
      replies: [
        {
          label: "Ask for dates",
          body: "Dad will be thrilled. Which evenings did you have in mind?",
        },
        {
          label: "Decline",
          body: "Thanks for asking. Friday is the only night I can make this month.",
        },
      ],
    },
  },
  ride: {
    photo: "bicycle",
    alt: "A bicycle rests against a sunlit wall.",
    tasks: {
      suggestion: "Patch the front tire tonight. The spare tube is already on your list.",
      question: "What else should I pack?",
      answer: "The spare tube and the route cards.",
    },
    mail: {
      suggestion: "Jo sent a six-mile loop. Want to ask where it starts?",
      question: "How far is the ride?",
      answer: "Six miles, with a breakfast stop halfway.",
      subject: "Jo · A first group ride",
      message:
        "The short loop is six miles, mostly along the river. We stop halfway for breakfast.",
    },
    calendar: {
      suggestion: "Your Friday shift ends at three. The ride starts Saturday at nine.",
      question: "When do we meet Kit?",
      answer: "The ride starts at nine at the river gate.",
      days: ["Fri 23", "Sat 24"],
      events: [
        ["Bakery shift", "6 am–3 pm", "Bakery · Friday"],
        ["River ride with Kit", "9–11 am", "River gate · Saturday"],
      ],
    },
    finances: {
      suggestion: "After the tubes and helmets, $24 of the ride budget is left for breakfast.",
      question: "How much was the gear?",
      answer: "$56 for the tubes and helmets.",
      rows: [
        ["Ride budget", "+$80", "Set aside · Saturday"],
        ["Tubes", "−$12", "Bike shop · Paid"],
        ["Helmets", "−$44", "Bike shop · Paid"],
      ],
    },
    decision: {
      title: "Count you both in?",
      summary: "Jo is holding two places on the short loop.",
      reason: "Jo needs the head count before Saturday.",
      to: "Jo",
      replies: [
        {
          label: "Count us in",
          body: "Two for the short loop, please. Kit and I will see you at the river gate.",
        },
        {
          label: "Ask about pace",
          body: "It’s Kit’s first group ride. Is there someone riding at the back?",
        },
      ],
    },
  },
  books: {
    photo: "reading",
    alt: "Tea and an open book beside a window.",
    tasks: {
      suggestion: "Collect the folding tables before you bring the crates.",
      question: "What comes after the tables?",
      answer: "Bring the book crates to the library.",
    },
    mail: {
      suggestion: "Lou offered a van. Shall I send the pickup address?",
      question: "What does Lou need?",
      answer: "A pickup address for Sunday morning.",
      subject: "Lou · I can bring the van",
      message: "I can take the book crates on Sunday. Where should I pick them up?",
    },
    calendar: {
      suggestion: "Mum’s appointment is Saturday. The library room is yours on Sunday.",
      question: "When does the swap start?",
      answer: "Sunday at one, in the library.",
      days: ["Sat 24", "Sun 25"],
      events: [
        ["Take Mum to her appointment", "10–11 am", "Clinic · Saturday"],
        ["Book swap with Mum", "1–4 pm", "Library · Sunday"],
      ],
    },
    finances: {
      suggestion: "The donations cover the room and signs. There’s $38 left for tea.",
      question: "What did the room cost?",
      answer: "$50. The signs were another $12.",
      rows: [
        ["Neighbors’ donations", "+$100", "Income · Book swap"],
        ["Library room", "−$50", "Room hire · Paid"],
        ["Printed signs", "−$12", "Print shop · Paid"],
      ],
    },
    decision: {
      title: "Send Lou the pickup details?",
      summary: "Lou can collect the crates on Sunday morning.",
      reason: "Choose the meeting place that works for you and Mum.",
      to: "Lou",
      replies: [
        {
          label: "Meet at home",
          body: "Thanks, Lou. Come by Mum’s at eleven and we’ll have the crates ready.",
        },
        {
          label: "Meet at the library",
          body: "Could you meet us at the library entrance at noon instead?",
        },
      ],
    },
  },
};
