# Sendpool design rules

## For Sendpool

These rules win wherever the reference below disagrees. The reference describes a marketing site; Sendpool is a dashboard with a sidebar. The dashboard follows them in [styles.css](packages/dashboard/src/styles.css), which has every value as a variable.

### The five rules

1. **Text is 14px or 12px.** 14px (`text-sm`) is the default. 12px (`text-xs`) is for labels, table cells, badges and times. Nothing is smaller. Only titles and headline numbers are larger.
2. **Inter for everything you read, a serif for titles.** The serif is Season Mix where a site has a licence for it, and Hedvig Letters Serif everywhere else. Titles are page, section, card and dialog titles. Numbers, buttons, labels and table headers are Inter.
3. **Icons are Solar, Bold Duotone.** Take them from [icons-d2](https://icons.d2studio.dev/icons?style=bold-duotone). They are filled, so they have no stroke. The few small marks that need a line use the same set's Linear style with a 1.2 stroke. See Icons below.
4. **Two weights: regular (400) and medium (500).** Medium is for titles, buttons, the current page and the one value that matters in a row. Never 600 or 700; use a brighter colour instead.
5. **Colours come from Tailwind's palette.** Use the names below. No one-off colours such as `text-[#8cab87]`. The only exceptions are the three badge and switch colours under Controls and rows. All greys are `neutral`. Text is `green-100` at four strengths, not a grey.

### Text sizes

| Use | Font | Size / line | Weight | Class |
|---|---|---|---|---|
| Page title | Serif | 24 / 32px | 500 | `text-2xl` |
| Dialog or empty-page title | Serif | 18 / 28px | 500 | `text-lg` |
| Section or card title | Serif | 16 / 24px | 500 | `text-base` |
| Headline number | Inter, `tabular-nums` | 24 / 32px | 500 | `text-2xl` |
| Body, navigation, buttons, inputs | Inter | 14 / 20px | 400 or 500 | `text-sm` |
| Labels, table cells, badges, times | Inter | 12 / 16px | 400 or 500 | `text-xs` |
| Ids, addresses to copy, code | JetBrains Mono | 12 / 16px | 400 | `text-xs font-mono` |

- Letter spacing is -0.01em on titles, -0.014em at 14px and 0 at 12px. The -0.025em further down is too tight to read in long lists.
- Inter keeps its normal "a". The `cv11` further down is not used.
- `tabular-nums` is only for figures and times. Everywhere else it makes hyphens and slashes wide.
- Hedvig Letters Serif has one weight, so titles in it are regular. `font-synthesis: none` stops the browser from faking a bold.

### Colours

| Use | Tailwind colour |
|---|---|
| Page, sidebar, cards, dialogs | `neutral-900` |
| Hover, selected row, menus | `neutral-800` |
| Dividers and card borders | `neutral-800` |
| Borders of buttons, inputs, dialogs | `neutral-700` |
| Code and secrets to copy | `neutral-950` |
| Titles, main values | `green-100` |
| Body and secondary text | `green-100` at 80% |
| Labels, times, table headers | `green-100` at 60% |
| Underlines and decoration only | `green-100` at 35% |
| The one main action, focus ring | `lime-400`, with `neutral-950` text on it |

- Everything stands on one surface, `neutral-900`, and 1px lines split it. Cards have a border and no fill of their own.
- 60% is the dimmest strength for text people need to read: 6.5:1. 35% is 3.0:1, below the 4.5:1 minimum.

### Controls and rows

| Part | Size | Corners | Colour |
|---|---|---|---|
| Button | 32px high, 12px side padding | 10px | See Components below |
| Input | 32px high, 12px side padding | 8px | `neutral-900` fill, `neutral-700` border |
| Data row | 40px high | None, divider below | Sends, events, suppressions, webhook calls |
| Service row | 44px high | None, divider below | One connected email service per row |
| Badge | 20px high, 6px side padding | 6px | `#CAFACE` fill, `#15B042` text |
| Switch, on | 24 × 14px, 10px thumb, 2px gap | Full | `#0077E6` track, `green-100` thumb |
| Switch, off | Same | Full | `neutral-500` track, `green-100` thumb |

- Every button has 10px corners, including the lime main action.
- On a phone, buttons, inputs and menu rows are 40px high so a finger can hit them.
- Badge text is 12px medium on one line. Amber and red badges are under Health.
- `#15B042` on `#CAFACE` is only 2.5:1, so nothing but the state's one word goes in a green badge.
- The switch is the only blue in Sendpool. Blue means "on" and nothing else.
- The switch is small, so its clickable area is at least 24px high and includes its label.

### Icons

Bold Duotone is the default. Use Linear only for the marks in the second table: filled, they turn into odd shapes at 16px.

| Style | Size | Drawing |
|---|---|---|
| Bold Duotone | 20px beside 14px text, 16px beside 12px text | Filled, second layer at 50% opacity |
| Linear | 16px or 20px | `stroke-width: 1.2`, round caps and joins, no fill |

| Bold Duotone icon | Use |
|---|---|
| `widget` | Overview |
| `server-2` | Services |
| `letter` | Sends, one email |
| `routing-2` | Routes |
| `forbidden-circle` | Suppressions, blocked |
| `bolt` | Webhooks |
| `plane-2` | Send an email |
| `test-tube` | Test a service |
| `danger-triangle` | Near a limit, failing |
| `check-circle` | Working, delivered |
| `refresh` | Retry, reload |
| `power` | Turn on or off |
| `tuning-2` | Settings, filters |
| `trash-bin-trash` | Delete |
| `copy` | Copy |
| `download-minimalistic` | Download |
| `code` | Code, API |
| `book-2` | Docs |
| `dollar-minimalistic` | Price |
| `bell` | Alerts |
| `user-rounded` | Account |

| Linear icon | Use |
|---|---|
| `alt-arrow-down`, `alt-arrow-left` | Open a list, go back |
| `check` | Chosen item in a list |
| `close` | Close, remove |
| `add` | Add |
| `hamburger-menu` | Open the menu |
| `menu-dots` | More actions |

- Icons take the colour of their text (`currentColor`). Never give the two layers different colours.
- One exception: an icon that shows a state (`check-circle`, `close-circle`, `danger-triangle`) is solid in the state's colour, with its sign cut out. At half strength the state is hard to see.
- The second layer is half as strong, so an icon that carries meaning is `green-100` at 60% or brighter.
- Use one icon for one meaning everywhere. An icon without a word next to it needs an `aria-label` on its button.
- Service logos are not icons. They keep their own artwork.
- Copy the few SVGs Sendpool needs into the dashboard's `Icon` component. The full package is not needed.
- Solar is by [480 Design](https://www.figma.com/community/file/1166831539721848736) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Sendpool credits it, links the licence and says the stroke was changed, in the README and in `icons.ts`.

### Health

Amber and red only ever say how a service or an email is doing. Each state is a badge.

| State | Fill | Text |
|---|---|---|
| Working, delivered | `#CAFACE` | `#15B042` |
| Near its limit, last try failed, delayed | `amber-100` | `amber-700` |
| Resting, at its limit, bounced, not sent | `red-100` | `red-700` |
| Off, accepted but not confirmed, unsubscribed | `neutral-800` | `green-100` at 80% |

- The badge always says the state in a word. Colour alone is not enough.
- Resting is red because the service failed and gets no emails until it is over. In grey it would look like one that somebody turned off.
- Outside a badge, such as in a chart or an icon, use `green-400`, `amber-400` and `red-400`.
- Lime means "do this". It never means "healthy".

### Charts

- Emails per day is one stacked bar per day: first try `green-400`, rescued `amber-400`, not delivered `red-400`. Each email counts once.
- Trouble stands on the axis, so its size can be compared from day to day.
- Layers have a 2px gap, the legend is always there, and every day shows its numbers on hover or tap. Green and amber are hard to tell apart for some colour-blind people, so none of these may go.
- Text next to a chart is never in the colour of a layer.

### Layout

- Keep the one sidebar. The top bar, centred hero and section bands below are for a marketing page.
- Page padding is 24px and card padding is 16px. The 32px padding and 80px gaps below are for a marketing page.
- Lists are rows with a divider, not a stack of cards. They run from edge to edge under the page title.
- Cards have 8px corners. Dialogs have 12px.
- The page title is in a 56px bar with the page's actions on the right. Filters are in a 48px bar below it.
- What a service or an email is made of is in a 304px column on the right, called Details.
- From 1280px on, an open email keeps the list beside it.
- Below 1024px the sidebar slides in from a menu button. Below 768px a table row becomes a block.
- The dotted clouds are only for sign-in and for a Sendpool without services.

### Fonts and licences

- Inter is free and can ship with Sendpool.
- Season Mix is a paid font from [Displaay](https://displaay.net/typeface/season). Its [licence](https://displaay.net/help/licenses) does not allow passing the files on, so never commit them or put them in the Docker image. A site with its own licence can load it, and it is used by itself.
- Hedvig Letters Serif is what everyone else sees. It is close to Season Mix and free under the [SIL Open Font License](packages/dashboard/src/fonts/OFL-HedvigLettersSerif.txt).

### Leave out

Do not copy Modal's logo, its 3D cube, its illustrations or its customer logos.

---

# Modal — Style Reference

The reference Sendpool's look comes from, with its fonts and sizes changed to the rules above. It still names `olive` greys and a `black` page. The dashboard uses the colours above instead.

> Phosphor terminal in a darkened server room — the vivid green is the only light source.

**Theme:** dark

Source measurements are normalized; roles and recommendations are interpreted. Font summary lists are independent, not paired by position. HTML examples are reconstructions, not source components.

Modal operates as a phosphorescent terminal in a darkened server room: near-black canvas, phosphor-pale green type, and a single vivid lime accent that behaves like an LED status indicator. The design language is developer-native — monospaced code windows with traffic-light dots, isometric 3D icons rendered in the brand green, and generous negative space that lets one element per section glow. Typography is split between Season Mix for titles and Inter for everything else, both set slightly tight. Color is rationed: most screens are achromatic, and the vivid lime green appears only on primary actions, the logo, 3D illustrations, and emphasis moments. Components are flat and borderless, relying on hairline green-tinted borders and backdrop blur rather than shadows for depth.

## Tokens — Colors

| Tailwind colour | Role |
|---|---|
| `black` | Page canvas, deepest background layer |
| `olive-950` | Inner panels of code windows, text on `lime-400` |
| `olive-900` | Primary button fill, card surfaces, base UI surface |
| `olive-800` | Elevated surfaces, nav background, dividers |
| `olive-700` | Borders of buttons, inputs and code windows |
| `olive-500` | Disabled text and decoration only |
| `olive-400` | Body copy, eyebrow labels, inline links, footer text |
| `olive-300` | Lead paragraphs, secondary text on dark |
| `olive-200` | Light section canvas on a marketing page |
| `green-100` | Headings, icons, button text |
| `lime-400` | Brand accent: the one main action, focus ring |
| `green-400` | Health in charts and icons: working |
| `amber-400` | Health in charts and icons: near a limit or retrying |
| `red-400` | Health in charts and icons: failing |
| `#CAFACE`, `#15B042` | Green badge: fill, text |
| `amber-100`, `amber-700` | Amber badge: fill, text |
| `red-100`, `red-700` | Red badge: fill, text |
| `#0077E6` | Switch that is on |

## Tokens — Typography

### Season Mix — titles

- **Fallback:** Inter
- **Weights:** 400, 500
- **Sizes:** 16, 18, 24 in the dashboard; 36 and 60 on a marketing page
- **Letter spacing:** -0.01em
- **Role:** Page, section, card and dialog titles. Nothing else.

### Inter — everything else

- **Weights:** 400, 500
- **Sizes:** 12, 14; 24 for headline numbers
- **Letter spacing:** -0.025em at 14px (`tracking-tight`), 0 at 12px, 0.05em for uppercase 12px labels (`tracking-wider`)
- **OpenType features:** `"cv11"`
- **Role:** Navigation, buttons, body copy, labels, tables, numbers. Medium (500) for interactive elements, regular (400) for paragraphs.

### Type Scale

| Role | Family | Weight | Size | Line Height | Class |
|------|--------|--------|------|-------------|-------|
| caption | Inter | 400, 500 | 12px | 16px | `text-xs` |
| body | Inter | 400, 500 | 14px | 20px | `text-sm` |
| card title | Season Mix | 500 | 16px | 24px | `text-base` |
| section title | Season Mix | 500 | 18px | 28px | `text-lg` |
| page title | Season Mix | 500 | 24px | 32px | `text-2xl` |
| marketing heading | Season Mix | 500 | 36px | 40px | `text-4xl` |
| marketing hero | Season Mix | 500 | 60px | 60px | `text-6xl` |

## Tokens — Icons

- **Set:** Solar, from [icons-d2](https://icons.d2studio.dev/icons?style=bold-duotone)
- **Default style:** Bold Duotone, filled, second layer at 50% opacity
- **Small marks:** Linear, 1.2 stroke, round caps and joins
- **Grid:** 24 × 24
- **Colour:** `currentColor`
- **Sizes:** 16px, 20px

## Tokens — Spacing & Shapes

**Base unit:** 4px

**Density:** comfortable

### Spacing Scale

| Name | Value | Token |
|------|-------|-------|
| 4 | 4px | `--spacing-4` |
| 8 | 8px | `--spacing-8` |
| 12 | 12px | `--spacing-12` |
| 16 | 16px | `--spacing-16` |
| 20 | 20px | `--spacing-20` |
| 24 | 24px | `--spacing-24` |
| 28 | 28px | `--spacing-28` |
| 32 | 32px | `--spacing-32` |
| 36 | 36px | `--spacing-36` |
| 40 | 40px | `--spacing-40` |
| 48 | 48px | `--spacing-48` |
| 56 | 56px | `--spacing-56` |
| 64 | 64px | `--spacing-64` |
| 96 | 96px | `--spacing-96` |
| 128 | 128px | `--spacing-128` |
| 160 | 160px | `--spacing-160` |

### Border Radius

| Element | Value |
|---------|-------|
| cards | 8px |
| icons | 0px |
| badges | 6px |
| switches | 9999px |
| inputs | 8px |
| buttons | 10px |

### Shadows

| Name | Value | Token |
|------|-------|-------|
| md | `rgba(0, 0, 0, 0.1) 0px 10px 15px -3px, rgba(0, 0, 0, 0.1)...` | `--shadow-md` |

### Layout

- **Page max-width:** 1280px
- **Section gap:** 80px
- **Card padding:** 32px
- **Element gap:** 20px

## Components

### Primary Filled Button
**Role:** Default CTA across the application

Background `olive-900`, `green-100` text, 1px `olive-700` border, 10px radius, 32px high with 12px side padding. Text is Inter 14px weight 500, letter spacing -0.025em. The dark fill with a quiet border creates an 'engraved into the dark' appearance — the button is present but doesn't shout, letting the page's single lime accent do the emphasis work.

### Ghost Outline Button
**Role:** Secondary action paired with the primary button

Transparent background, 1px `olive-700` border, `green-100` text, 10px radius, 32px high with 12px side padding. Inter 14px weight 500. Used in CTA pairs like 'Get Started' + 'Contact Us' where the filled button takes the lead. The border marks the button without filling space.

### Accent Button
**Role:** Hero CTA and high-conversion single-action moments

10px radius, background `lime-400`, text in `olive-950`, 32px high with 12px side padding. Inter 14px weight 500. This is the only component that uses the vivid green as a fill — treat it as rationed: one per viewport maximum.

### Outlined Ghost Link
**Role:** Inline action affordance for navigation, 'Learn More' style links

Transparent background, 1px border in `olive-700` at reduced opacity, 10px radius, 32px high with 12px side padding. Text in `olive-400`. Inter 14px weight 500. The green-tinted hairline border makes links discoverable without competing with buttons.

### Navigation Bar
**Role:** Top-level site navigation

Background `olive-800` with 10px backdrop blur, 1px bottom border in `olive-700`. Full-width, fixed/sticky. Logo (green 3D mark + 'Modal' wordmark in `green-100`) on left, nav links (Inter 14px weight 500, `green-100`) centered, Login + Sign Up on right. The Sign Up is the Accent Button variant. Height approximately 64px with 24px horizontal padding.

### Hero Section
**Role:** Above-the-fold brand statement and primary conversion

Full-bleed `black` canvas with centered text stack. Headline Season Mix 60px weight 500, line height 60px, with the first two words in `lime-400` and the rest in `green-100` — the lime phrase acts as a status LED. Subhead in Inter 14px weight 400, `olive-300`, max-width ~640px centered. Two CTAs side by side: Accent Button + Ghost Outline. Below the text sits a 3D glowing cube (the signature visual) with a radial halo (`lime-400` at 85% fading to transparent). The cube uses the marketing gradient (`lime-400` → `green-500` → `green-600`) and casts a green bloom onto the void.

### Code Window Card
**Role:** Display SDK code snippets, benchmark results, terminal mockups

Rounded panel (~12–16px radius) with dark interior (`olive-900` or `olive-800`) and 1px hairline border in `olive-700`. Top bar shows three traffic-light dots (`olive-700` circles). Content uses monospace font (JetBrains Mono), syntax-highlighted with `green-300` for keywords, `green-100` for strings, `olive-400` for comments. Optional title bar text right-aligned in `olive-400`. No shadow — depth comes from the border hairline.

### Workload Card
**Role:** Product capability cards (Inference, Training, Sandboxes)

Dark surface (`olive-900`), 8px radius, no border or optional 1px `olive-700`. Top half is a 3D isometric icon on a colored ground: green wireframe cube (Inference), solid green stairs (Training), stacked green layers (Sandboxes). Title in Season Mix 24px weight 500, `green-100`. Description in Inter 14px weight 400, `olive-400`. 32px padding. Cards sit in a 3-column grid with 20–24px gap.

### Eyebrow Label
**Role:** Category or section identifier above headings

Inter 12px weight 500, uppercase, letter spacing 0.05em, color `olive-400`. Acts as a section's tag/chip — small, widely tracked, muted green. Always sits 8–12px above the heading it qualifies.

### Customer Logo Strip
**Role:** Social proof — logos of companies using the platform

Two-row grid of customer logos rendered in `olive-400`, a quiet green-grey that lets logos recede into the dark canvas. Logos are at uniform height (~20–24px) with consistent 40–60px horizontal spacing. No borders, no backgrounds. The muted treatment signals 'proof without ego'.

### Section Divider
**Role:** Visual separator between content bands

1px horizontal line in `olive-800` spanning the content max-width. Used sparingly between light and dark section transitions. No decorative weight — purely functional.

### Badge
**Role:** Health of a service or email, categories, filters

20px high, 6px radius, 6px side padding. Inter 12px weight 500. Green is `#CAFACE` fill with `#15B042` text; the other states are listed under Health. Categories and filters use `olive-800` fill with `green-100` text when chosen, and `olive-400` text with an `olive-700` border when not. Badges are never lime.

### Switch
**Role:** Turning a service or setting on and off

24 × 14px track, fully rounded, with a 10px round thumb and a 2px gap. On: `#0077E6` track, thumb on the right. Off: `olive-500` track, thumb on the left. The thumb is `green-100`. Use a real checkbox with `role="switch"` so keyboards and screen readers can use it.

### Table Row
**Role:** Lists of sends, events and services

40px high for data, 44px for services. 1px `olive-800` divider below, `olive-800` background on hover. Text is Inter 12px or 14px, centred vertically. No card around each row.

## Do's and Don'ts

### Do
- Use `lime-400` as a fill on at most one element per screen: the main action. Never tile it across a surface.
- Set Inter's font-feature-settings to 'cv11' globally.
- Default body text to `olive-400`. It has 9.0:1 contrast on `black` and 7.3:1 on `olive-900`. Do not go dimmer for text people need to read.
- Set titles in Season Mix, medium weight, with -0.01em letter spacing.
- Use 10px radius for buttons, 8px for cards and inputs, and 6px for badges. Do not introduce other radius values.
- Communicate depth through surface value shifts (`black` → `olive-900` → `olive-800`) and 1px `olive-700` hairlines. Reach for shadows only on the nav bar.
- Use 16px padding on dashboard cards, and 32px on a marketing page.

### Don't
- Do not use the vivid lime (`lime-400`) as a text color on body copy — it is for fills, the logo, and the hero phrase only.
- Do not apply drop shadows to cards, buttons, or content blocks. The system uses one shadow (nav bar) and that is the ceiling.
- Do not introduce purple or any other accent. Amber and red are for health only, and blue is for the switch only.
- Do not use `green-100` for body paragraphs — it is reserved for headings, icons, and button text. Body copy uses `olive-400`, or `olive-300` for lead text.
- Do not set titles in Inter by choice. Season Mix is for titles; Inter handles everything else and is the fallback.
- Do not use fully rounded corners (9999px) on cards or panels. Full rounding is for switches and round dots only.
- Do not use `white` or one-off colours. Use the Tailwind colours listed above and the three badge and switch colours.

## Surfaces

| Level | Name | Value | Purpose |
|-------|------|-------|---------|
| 0 | Void | `black` | Deepest page canvas, hero background, full-bleed dark sections |
| 1 | Ground | `olive-900` | Primary UI surface, filled button background, standard card surface on dark |
| 2 | Carbon | `olive-800` | Elevated surface for nav bar, code window interiors, selected states |
| 3 | Light | `olive-200` | Light section canvas (alternate surface), soft card tint |
| 4 | Accent | `lime-400` | Highest-emphasis accent surface — the one main action |

## Elevation

- **Navigation Bar:** `rgba(0, 0, 0, 0.1) 0px 10px 15px -3px, rgba(0, 0, 0, 0.1) 0px 4px 6px -4px`

## Imagery

Modal's visual language is split between two modes: 3D glowing product renderings and dark code-window mockups. The hero centers on a single 3D cube rendered with the marketing gradient (lime-to-emerald), sitting in a radial gradient halo that blooms green light onto the void canvas — this is the brand's signature visual. Workload cards feature isometric 3D icons (wireframe cube, solid stairs, stacked layers) rendered in the same lime green, sitting on dark grounds. Code and benchmark displays are presented as terminal-window cards with traffic-light dots, monospaced syntax highlighting in the phosphor palette, and a muted green border — they feel like screenshots of a real CLI. Customer logos appear as desaturated green-gray marks on a single low-contrast row, signaling credibility without visual competition. The overall density is low — most pages are text-dominant with imagery appearing as singular focal objects rather than grids of photos. There is no photography; the entire visual system is rendered, geometric, and emissive.

## Layout

Modal uses a full-bleed dark layout with max-width 1280px content containment. The hero is centered-stack: headline (with the first phrase in lime), subhead, dual CTAs, and a single 3D object as the visual anchor — no split layouts, no sidebar. Content sections follow a consistent rhythm: eyebrow label (uppercase, `olive-400`) → Season Mix heading → muted body copy, then either a 2-column feature layout (text + code/visual card) or a 3-column card grid. Section gaps are generous at 80px. The page alternates between deep void (`black`) and slightly lighter ground (`olive-900`) bands, with one light section (`olive-200`) appearing mid-page as a visual breath. Navigation is a single fixed top bar with backdrop blur — no sidebar, no mega-menu. Footer is compact, dark, with link columns in muted green. The density is comfortable: each section gets room to breathe, and no more than 3 columns are ever used for card grids.

## Agent Prompt Guide

primary action: `olive-900` (filled action)
Create a Primary Action Button: `olive-900` background, `green-100` text, 1px `olive-700` border, 10px radius, 32px high, 12px side padding, Inter 14px weight 500.

## Quick Color Reference
- background: `black`
- surface: `olive-900`
- elevated surface: `olive-800`
- text primary: `green-100`
- text body: `olive-400`
- border: `olive-700`
- accent: `lime-400` (at most one per screen)

## 3-5 Example Component Prompts

**1. Hero Section**: Full-bleed `black` canvas, centered stack. Headline at 60px Season Mix weight 500, line height 60px, letter spacing -0.01em — first two words in `lime-400`, remainder in `green-100`. Subhead at 14px Inter weight 400, `olive-300`, max-width 640px, centered. Two buttons side by side with 12px gap: lime accent button (`lime-400` bg, `olive-950` text, 10px radius, 32px high, 12px side padding, Inter 14px weight 500) followed by ghost outline button (1px `olive-700` border, transparent background, 10px radius). Below, a centered 3D lime cube with radial green glow.

**2. Code Window Card**: 16px radius panel, `olive-900` background, 1px solid `olive-700` border. Top bar: 12px height, 8px 16px padding, three 8px traffic-light dots (left-aligned). Content area: 24px padding, monospace text (JetBrains Mono) at 12px, line height 16px. Keywords in `green-300`, strings in `green-100`, comments in `olive-400`. Optional right-aligned title in `olive-400` at 12px Inter weight 500.

**3. Workload Card**: 8px radius, `olive-900` background, 32px padding. Top: 3D isometric icon (wireframe cube or solid stairs) in `lime-400`, 120px square. Title: Season Mix 24px weight 500, `green-100`, 16px top margin. Description: Inter 14px weight 400, `olive-400`, 8px top margin. No border, no shadow.

**4. Navigation Bar**: Fixed top, full-width, `olive-800` background, 10px backdrop blur, 1px bottom border `olive-700`. Height 64px, horizontal padding 24px. Left: logo (lime 3D mark + the product name in Season Mix 18px weight 500, `green-100`). Center: nav links (Inter 14px weight 500, `green-100`, 32px gap). Right: 'Login' text link (`olive-400`) + 'Sign Up' lime button (`lime-400` bg, `olive-950` text, 10px radius, 32px high, 12px side padding).

**5. Section with Eyebrow + Heading + 3-Column Grid**: Full-width `black` band, 80px vertical padding, max-width 1280px centered. Eyebrow: Inter 12px weight 500, uppercase, 0.05em tracking, `olive-400`. Heading: Season Mix 36px weight 500, line height 40px, -0.01em tracking, `green-100`, 12px below eyebrow. Below: 3-column grid with 20px gap, each cell is a Workload Card as specified above.

## Motion & Transition Philosophy

Modal's motion is expressive but restrained in vocabulary. Primary transition duration is 300ms with ease-out for UI state changes (color, background, border, fill, stroke — all transition together for a unified feel). The timing function cubic-bezier(0.34, 1.56, 0.64, 1) is used sparingly for 'spring' moments on the 3D cube and key illustrations. Long-duration ambient animations (80s) drive the continuous rotation of the hero cube. The system avoids bouncy or playful easings on UI chrome — springs are for the brand visuals, not the buttons. All color transitions should include the full set: color, background-color, border-color, fill, stroke, and text-decoration-color transitioning simultaneously over 300ms ease-out to maintain a single coherent feel.

## The Phosphor Metaphor

Modal's design speaks the visual language of a CRT terminal: a black void canvas, pale-green phosphor type (slightly warm, not pure green-0), and a single status LED (the vivid lime) that signals active state. This is not a coincidence — the platform is for developers, and the aesthetic pays homage to terminal culture without being kitschy. When in doubt about any design decision, ask: 'Would this look right on a high-end oscilloscope display?' The answer should be yes. This rules out: neon effects, glow filters on text, scanline textures, monospace-as-decoration, and any visual that reads as 'hacker movie' rather than 'professional infrastructure tool.'

## Similar Brands

- **Replicate** — Same dark canvas with a single vivid green accent, developer-first code-window imagery, and a rationed-use approach to chromatic color
- **Together AI** — Dark-mode AI infrastructure with a lime/emerald accent, similar generous spacing, and a custom geometric display face for headings
- **Railway** — Dark-by-default dev tool with a single bright accent color, flat surfaces, and hairline borders instead of shadows for depth
- **Vercel** — Dark mode marketing site with generous whitespace, centered hero stacks, and 2-column feature sections with code/visual cards
- **Anyscale** — Developer-focused AI infrastructure with a green-on-dark phosphor aesthetic and 3D illustration accents

## Quick Start

### With Tailwind

Most of this is already in Tailwind 4. Only the fonts, the button corners and three colours need adding.

```css
@import "tailwindcss";

@theme {
  --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-title: "Season Mix", "Hedvig Letters Serif", "Inter", serif;
  --font-mono: "JetBrains Mono", ui-monospace, Menlo, monospace;

  --radius-button: 10px;
  --color-badge: #caface;
  --color-badge-text: #15b042;
  --color-switch: #0077e6;
}
```

### Without Tailwind

The same colours as plain CSS, copied from Tailwind 4.3.5.

```css
:root {
  --color-neutral-950: oklch(14.5% 0 0);
  --color-neutral-900: oklch(20.5% 0 0);
  --color-neutral-800: oklch(26.9% 0 0);
  --color-neutral-700: oklch(37.1% 0 0);
  --color-neutral-500: oklch(55.6% 0 0);
  --color-green-100: oklch(96.2% 0.044 156.743);
  --color-text: oklch(96.2% 0.044 156.743 / 80%);
  --color-label: oklch(96.2% 0.044 156.743 / 60%);
  --color-lime-400: oklch(84.1% 0.238 128.85);
  --color-green-400: oklch(79.2% 0.209 151.711);
  --color-amber-400: oklch(82.8% 0.189 84.429);
  --color-red-400: oklch(70.4% 0.191 22.216);
  --color-amber-100: oklch(96.2% 0.059 95.617);
  --color-amber-700: oklch(55.5% 0.163 48.998);
  --color-red-100: oklch(93.6% 0.032 17.717);
  --color-red-700: oklch(50.5% 0.213 27.518);

  --font-sans: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-title: "Season Mix", "Hedvig Letters Serif", "Inter", serif;
  --font-mono: "JetBrains Mono", ui-monospace, Menlo, monospace;

  --text-xs: 12px;
  --text-sm: 14px;
  --text-base: 16px;
  --text-lg: 18px;
  --text-2xl: 24px;

  --font-weight-normal: 400;
  --font-weight-medium: 500;

  --radius-md: 6px;
  --radius-button: 10px;
  --radius-lg: 8px;

  --color-badge: #caface;
  --color-badge-text: #15b042;
  --color-switch: #0077e6;
}

.button {
  height: 32px;
  padding: 0 12px;
  border-radius: 10px;
  font: 500 14px / 20px var(--font-sans);
}

.row {
  height: 40px;
  border-bottom: 1px solid var(--color-neutral-800);
}
.row.service {
  height: 44px;
}

.badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--color-badge);
  color: var(--color-badge-text);
  font: 500 12px / 16px var(--font-sans);
}

.switch {
  appearance: none;
  width: 24px;
  height: 14px;
  margin: 0;
  padding: 2px;
  border-radius: 9999px;
  background: var(--color-neutral-500);
  transition: background-color 150ms ease-out;
}
.switch::before {
  content: "";
  display: block;
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  background: var(--color-green-100);
  transition: transform 150ms ease-out;
}
.switch:checked {
  background: var(--color-switch);
}
.switch:checked::before {
  transform: translateX(10px);
}

/* Bold Duotone, the default. The SVG sets the second layer to 50% itself. */
.icon {
  width: 20px;
  height: 20px;
  fill: currentColor;
}

/* Linear, for small marks only. */
.icon-line {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
```
