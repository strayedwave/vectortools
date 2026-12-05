# Project instructions

- Communicate with the user in polite Japanese.
- Assume Windows / PowerShell and prefer existing project tooling.
- Keep changes within the requested scope and verify them with the cheapest
  reliable check.

## UI design rules

- Avoid repeated decorative borders around controls, groups, and panels.
- Prefer solid fills, spacing, and readable foreground/background contrast to
  distinguish elements.
- Keep necessary focus and error indicators visible; do not rely on color alone
  for state.
- Use existing component styles, sizes, and radius tokens consistently.
- Keep UI font weights at 400 unless the user explicitly requests otherwise.
- When adding decorative gradients, select them from https://grabient.com/ and
  record the chosen palette URL.
- Preserve the explicitly requested white-to-transparent scroll hint, with
  pointer-events: none.
