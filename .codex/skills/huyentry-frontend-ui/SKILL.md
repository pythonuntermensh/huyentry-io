---
name: huyentry-frontend-ui
description: "Use when designing or modifying Huyentry Nuxt 3/Vue/Tailwind UI: dashboards, issue lists, issue detail, projects, alerts, settings, login, responsive behavior, ECharts styling, shared CSS tokens, or operational-console interaction patterns."
---

# Huyentry Frontend UI

## Workflow

1. Inspect `packages/web/assets/css/main.css`, `packages/web/tailwind.config.ts`, and the target page before editing.
2. Reuse shared classes such as `page-shell`, `page-header`, `card`, `stat-card`, `toolbar`, `segmented`, `btn-*`, `input`, `badge-*`, and `data-table`.
3. Build dense operational screens optimized for repeated triage: fast scanning, clear hierarchy, stable table widths, compact controls, and visible status.
4. Use `@nuxt/icon` Phosphor icons for buttons, navigation, and tool affordances.
5. For charts, keep ECharts colors synchronized with Tailwind tokens and verify empty/loading states.
6. Run `bun run --cwd packages/web build` or a narrower typecheck when possible.

## Design Direction

- Make the product feel like an incident operations console.
- Prefer restrained, high-contrast panels over decorative cards.
- Keep border radius at 8px or less unless an existing component requires otherwise.
- Avoid nested cards, marketing hero sections, decorative blobs, and one-hue palettes.
- Keep mobile usable by allowing horizontal scroll for dense tables and stable sizing for controls.

## References

Read `references/ui-patterns.md` before larger UI changes, visual redesigns, or new app screens.
