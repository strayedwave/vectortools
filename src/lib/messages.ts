import messages from "./messages.json";

export { messages };

/** `{name}` のようなプレースホルダーを置き換える。未指定のキーはそのまま残す。 */
export function formatMessage(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(
    /\{(\w+)\}/g,
    (placeholder, key: string) =>
      Object.hasOwn(values, key) ? String(values[key]) : placeholder,
  );
}
