import { Text } from "react-native";

/** Render the agent's supported formatting as native text. Record references own navigation. */
export function agentMessageText(text: string) {
  const content = text.replace(/^([ \t]*)[-*][ \t]+(?=\S)/gm, "$1• ");
  const spans = [];
  let cursor = 0;
  for (const match of content.matchAll(/\*\*([^*\r\n]+)\*\*/g)) {
    const start = match.index;
    spans.push(content.slice(cursor, start));
    spans.push(
      <Text key={start} style={{ fontWeight: "700" }}>
        {match[1]}
      </Text>,
    );
    cursor = start + match[0].length;
  }
  spans.push(content.slice(cursor));
  return spans;
}
