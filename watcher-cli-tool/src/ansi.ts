// Inline ANSI helpers — no chalk dependency

const NO_COLOR = process.env.NO_COLOR !== undefined || !process.stdout.isTTY;

function c(code: string, s: string): string {
  return NO_COLOR ? s : `\x1b[${code}m${s}\x1b[0m`;
}

export const ansi = {
  bold:    (s: string) => c("1",  s),
  dim:     (s: string) => c("2",  s),
  green:   (s: string) => c("32", s),
  yellow:  (s: string) => c("33", s),
  red:     (s: string) => c("31", s),
  cyan:    (s: string) => c("36", s),
  magenta: (s: string) => c("35", s),
  blue:    (s: string) => c("34", s),
  white:   (s: string) => c("37", s),

  // Semantic shortcuts
  ok:   (s: string) => c("32", `✓ ${s}`),
  warn: (s: string) => c("33", `⚠ ${s}`),
  err:  (s: string) => c("31", `✗ ${s}`),
  info: (s: string) => c("36", `ℹ ${s}`),
};
