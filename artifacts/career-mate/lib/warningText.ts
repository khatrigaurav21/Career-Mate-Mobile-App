/** Every warning in one chat message, so a second one is never hidden. */
export function warningText(warnings?: string[]): string | null {
  if (!warnings?.length) return null;
  if (warnings.length === 1) return `One thing to check: ${warnings[0]}`;
  return `${warnings.length} things to check:\n\n${warnings.map((w) => `• ${w}`).join('\n\n')}`;
}

const WORDING = /^(?:Check this line, it mentions (?!unconfirmed role)|Add supporting evidence for )/;

/**
 * Reworded lines are what a tailored CV is for, so they are counted and opened
 * on a tap. Figures, qualifications and employers are always shown.
 */
export function splitWarnings(warnings: string[]): { facts: string[]; wording: string[] } {
  return { facts: warnings.filter((w) => !WORDING.test(w)), wording: warnings.filter((w) => WORDING.test(w)) };
}
