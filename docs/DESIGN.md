# Design principles

Theme, colours and backdrops are settled (Sunday dusk). This file covers type and structure: how a page
introduces itself, how sections are labelled, how small facts are shown. Rules live in
`apps/web/src/app/globals.css`; components in `apps/web/src/components/ui.tsx`.

## Page header
Every page opens with `PageHeader`:
- **Eyebrow** (optional): small uppercase context, such as a date, a category or a week. Never the title restated.
- **Title** (h1): short and plain. "Portfolio", "Learn", "What if", not a sentence.
- **Lede**: one or two sentences saying what the page is for, in secondary text.
- **Aside** (optional): a badge or action on the right, e.g. the quiz streak.

Don't put sizes on `h1`/`h2`/`h3`; the global rules set them.

In the hotel look (`NEXT_PUBLIC_SUNDAY_SHELL=hotel`) pages set their own `data-page` on `<main>` and
`src/hotel/visual/finish.css` dresses them: Portfolio is a statement with its own heading, Today and News
share a dated masthead (`hotel/paper.tsx`), Learn and Quiz share notebook tabs. No streaks there.

## Sections
- `SectionHeader` gives an h2 with an optional quiet action on the right ("See all", "More stories") and an
  optional one-line sub.
- Inside a card (`.panel`, `.tile`) titles are `h3` and smaller.

## Small text
- `.eyebrow`: uppercase context above a title. One per block at most.
- `.label`: what a number is ("Total value"). Sentence case, never uppercase.
- `Meta` / `.meta`: facts with an icon (clock for time, pin for place, news for counts). Times read as
  "2h ago", not timestamps.
- `ChangeChip`: a gain or loss as a tinted pill. Colour plus sign, never colour alone.

## Content
- Big number first, label above it, change chip beside it.
- Cards hold one idea. Lists of many go in one panel with rows.
- Plain words. No buy/sell advice or predictions (see CLAUDE.md).
