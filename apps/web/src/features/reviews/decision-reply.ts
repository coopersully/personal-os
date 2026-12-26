export type ChatDecision = {
  id: string;
  title: string;
  primary: string;
  secondary: string;
  binary: boolean;
  run: (side: "primary" | "secondary") => boolean;
};
