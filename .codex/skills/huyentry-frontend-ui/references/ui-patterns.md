# Huyentry UI Patterns

## Layout

- App pages use `page-shell`.
- Page titles use `page-header` with an `eyebrow`, H1, and short supporting text.
- Use full-width content bands and tables. Use cards for individual panels, repeated items, forms, and modals.
- Keep sidebar navigation grouped by Monitor, Projects, and System.

## Controls

- Use segmented controls for time ranges and modes.
- Use icon buttons for compact actions like clear, logout, bulk select, copy, and regenerate.
- Use selects for filters and inputs for search.
- Use badges for statuses, platforms, roles, and "Soon" labels.

## Data Surfaces

- Issues should prioritize title, culprit, status, event count, affected users, and last seen.
- Issue detail should prioritize title, status actions, stack trace, breadcrumbs, tags/context, recent events, and AI analysis.
- Dashboard should prioritize unresolved, resolved, escalating, total events, volume, status split, top issues, environment split, and recent issues.

## Palette

- Backgrounds: neutral dark, not purple-dominant.
- Primary action: blue.
- Secondary accent: teal.
- Success: green.
- Warning: amber.
- Error: rose/red.
- Muted text must remain readable on dark surfaces.

## Accessibility

- Preserve visible focus rings.
- Do not encode status only by color; pair labels with badges or text.
- Keep buttons at stable min dimensions.
- Avoid text that can overflow buttons or compact cells without truncation.
