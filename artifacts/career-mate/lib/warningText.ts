/** Every warning in one chat message, so a second one is never hidden. */
export function warningText(warnings?: string[]): string | null {
  if (!warnings?.length) return null;
  if (warnings.length === 1) return `One thing to check: ${warnings[0]}`;
  return `${warnings.length} things to check:\n\n${warnings.map((w) => `• ${w}`).join('\n\n')}`;
}
