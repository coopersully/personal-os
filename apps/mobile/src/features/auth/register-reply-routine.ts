export function routineId(value: string) {
  const text = value.trim();
  const id =
    text.match(
      /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/(trig_[A-Za-z0-9]+)\/fire\/?$/,
    )?.[1] ?? text;
  return /^trig_[A-Za-z0-9]{10,100}$/.test(id) ? id : "";
}
