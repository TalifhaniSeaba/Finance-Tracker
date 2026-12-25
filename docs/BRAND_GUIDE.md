# FINATS Brand Guide

**Brand:** FINATS  
**Product description:** Personal finance clarity and planning  
**Guide version:** 1.0  
**Baseline:** 25 December 2026

## 1. Brand names

- **FINATS** is the user-facing product wordmark and is written in uppercase.
- **Finance Tracker** is the repository and documentation system name.
- Use “FINATS” in UI headings, help text, and product-facing references. Use “Finance Tracker” in technical documents and repository descriptions.

## 2. Brand idea and voice

The product voice is calm, clear, practical, and encouraging. Existing interface language centers on seeing money clearly, understanding spending, planning budgets, and tracking goals.

- Use short, plain-language labels and explain finance terms in context.
- Prefer “review”, “plan”, “track”, and “understand” over claims of guaranteed outcomes.
- Describe AI output as an insight or estimate. Do not present it as guaranteed financial advice.
- Do not imply that FINATS initiates payments or moves money between accounts.
- Use sentence case for interface headings and controls, except the FINATS wordmark.

## 3. Logo and mark

The current mark is a three-bar symbol beside the FINATS wordmark. The bars have rounded ends, share a baseline, and rise from shortest to tallest. Their colors use the accent, primary, and accent-strong tokens.

- Keep the wordmark and three-bar mark together in the standard lockup.
- Keep proportions and bar order intact; do not add outlines, shadows, or extra bars.
- Use the small mark only where the full mark is too large, such as the dashboard preview.
- On dark backgrounds, use the existing light wordmark treatment and retain the three-bar color order.
- The mark is currently built with CSS spans in the application rather than a separate image asset.

## 4. Color system

Use the CSS custom properties in `frontend/src/app/globals.css`. The theme can be set to light, dark, or system. Values below are the current light and dark theme tokens.

| Role | Light | Dark | Use |
|---|---|---|---|
| Background | `#f7f7ef` | `#071614` | Main application canvas |
| Surface | `#ffffff` | `#0d211d` | Cards, panels, and dialogs |
| Muted surface | `#edf3f6` | `#14362d` | Inputs, secondary panels, selected controls |
| Main text | `#173042` | `#edf8f3` | Headings and primary body text |
| Muted text | `#5f7180` | `#a8c8bc` | Supporting copy and metadata |
| Primary | `#385d76` | `#285f4e` | Primary actions and strong brand elements |
| Primary hover | `#2e4f65` | `#347761` | Hover state for primary actions |
| Accent | `#78a8cb` | `#3f8f78` | Highlights and secondary emphasis |
| Strong accent | `#92cff0` | `#a8dfc9` | Emphasis on primary/dark surfaces |
| Border | `#d5e0e7` | `#285044` | Card and input boundaries |
| Success | `#2f8f6b` | `#5fcfa5` | Positive or complete state |
| Warning | `#c18a4a` | `#e0b06a` | Caution or approaching limit |
| Danger | `#c44d58` | `#ef7d88` | Destructive action or error |

Keep status meaning consistent. Pair status colors with labels such as “On track”, “At risk”, or “Over budget”; color alone is not sufficient.

## 5. Typography

- **Body:** `SF Pro Text`, `SF Pro`, `SF Compact`, `Roboto`, Arial, sans-serif.
- **Display/headings:** `SF Pro Display`, `SF Pro`, `SF Compact`, `Roboto Flex`, Roboto, Arial, sans-serif.
- Use the display stack for prominent headings and the body stack for interface text, labels, and data.
- The implementation uses fluid heading sizes and tighter heading letter spacing. Keep dense numerical views readable and use tabular figures when available.

## 6. Layout and components

- Use a quiet, open layout with clear page hierarchy, generous section spacing, and rounded surfaces.
- Use the left navigation shell for signed-in finance areas and keep the active section identifiable.
- Primary actions use the primary token; secondary actions use outlined or quiet treatments; destructive actions use the danger token.
- Keep field labels visible, pair validation with the relevant field, and expose success/error feedback near the action.
- Charts use the theme palette and include labels or legends that explain what each series represents.
- Preserve responsive layouts and the compact navigation behavior on smaller screens.

## 7. Financial data presentation

- Format default account and budget currency as South African rand (`ZAR`) using `en-ZA` locale conventions.
- Clearly distinguish income, expense, net movement, plan, and actual spending.
- Use dates in a familiar local display format and include a clear period label.
- Do not suggest that projected budget values are final transaction data.
- Savings contributions marked manual must remain visually distinguishable from bank-verified records.

## 8. Accessibility and motion

- Maintain readable text contrast across both themes.
- Preserve keyboard focus indicators and accessible labels for icon-only controls.
- Use semantic headings, form labels, dialog names, and chart descriptions.
- Honor `prefers-reduced-motion` for transitions and animated components.

## 9. Examples of approved product language

- “Your money, in focus.”
- “Review your spending by category.”
- “Forecast based on your recent pace.”
- “Manual contribution” and “Bank-verified contribution.”

Avoid promises such as guaranteed savings, automatic money transfers, or certain financial outcomes.
