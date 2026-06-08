# SynthMon — UI Design System

This document is the single source of truth for the visual design of the SynthMon dashboard. All values are extracted directly from `client/src/index.css` and `tailwind.config.ts`.

---

## 1. Design Philosophy

- **Dark-first enterprise tool** — dark mode is the default experience; light mode is a clean neutral alternative
- **Warm neutrals over cold grays** — backgrounds and surfaces use brown/warm undertones (`hsl(20, 14%, …)`) instead of blue-gray
- **One brand accent** — a single warm red-orange primary (`#E8562A` in dark mode) used for interactive elements, active states, and highlights
- **Flat and minimal** — no drop shadows by default; elevation expressed through subtle background-level changes
- **Radix + Tailwind** — all components are unstyled Radix UI primitives styled with Tailwind utility classes

---

## 2. Color System

Colors are defined as CSS HSL variables and referenced via Tailwind's `hsl(var(--token))` pattern, allowing full alpha-channel control with the `/<alpha>` syntax.

### 2.1 Brand / Primary Color

| Token | Light Mode HSL | Dark Mode HSL | Hex (Dark) | Usage |
|-------|---------------|--------------|------------|-------|
| `--primary` | `342 85% 53%` | `9 75% 61%` | `#E8562A` | Buttons, active nav, rings, links |
| `--primary-foreground` | `0 0% 100%` | `0 0% 100%` | `#FFFFFF` | Text on primary background |
| `--sidebar-primary` | `9 75% 61%` | `9 75% 61%` | `#E8562A` | Sidebar active item, sidebar icons |

> The brand color shifts in light mode to a pink-red (`#E63B87`) and unifies to a warm orange-red (`#E8562A`) in dark mode.

---

### 2.2 Surface Colors

| Token | Light Mode | Dark Mode | Role |
|-------|-----------|----------|------|
| `--background` | `0 0% 94%` · `#F0F0F0` | `20 14% 4%` · `#0C0A09` | Page canvas |
| `--card` | `0 0% 99%` · `#FCFCFC` | `20 14% 8%` · `#151210` | Card surfaces |
| `--card-border` | `0 0% 96%` · `#F5F5F5` | `20 14% 12%` · `#1E1916` | Card borders |
| `--sidebar` | `45 25% 97%` · `#FAF8F3` | `20 14% 8%` · `#151210` | Sidebar background |
| `--popover` | `45 25% 97%` · `#FAF8F3` | `20 14% 4%` · `#0C0A09` | Dropdown/popover surface |
| `--muted` | `0 0% 89%` · `#E3E3E3` | `20 14% 15%` · `#252018` | Skeleton, muted backgrounds |
| `--accent` | `0 0% 100%` · `#FFFFFF` | `25 45% 20%` · `#4A2C0F` | Hover accent backgrounds |

---

### 2.3 Text Colors

| Token | Light Mode | Dark Mode | Role |
|-------|-----------|----------|------|
| `--foreground` | `0 0% 10%` · `#1A1A1A` | `45 25% 91%` · `#EDE8DC` | Primary body text |
| `--card-foreground` | `0 0% 0%` · `#000000` | `45 25% 85%` · `#E0D9C9` | Text inside cards |
| `--muted-foreground` | `0 0% 13%` · `#212121` | `45 15% 46%` · `#837B67` | Secondary/hint text |
| `--sidebar-foreground` | `20 14% 17%` · `#2B2520` | `45 25% 85%` · `#E0D9C9` | Sidebar nav text |
| `--accent-foreground` | `0 0% 10%` · `#1A1A1A` | `45 25% 85%` · `#E0D9C9` | Text on accent backgrounds |

---

### 2.4 Semantic / Status Colors

| Token | Value | Hex | Usage |
|-------|-------|-----|-------|
| `--destructive` (dark) | `356 91% 54%` | `#EF4444` | Errors, delete actions |
| `status.online` | `rgb(34 197 94)` | `#22C55E` | Worker/monitor online badge |
| `status.away` | `rgb(245 158 11)` | `#F59E0B` | Delayed / warning state |
| `status.busy` | `rgb(239 68 68)` | `#EF4444` | Worker busy / error |
| `status.offline` | `rgb(156 163 175)` | `#9CA3AF` | Worker offline / inactive |

Additional semantic colors used in-component via Tailwind utilities:

| Tailwind class | Color | Usage |
|----------------|-------|-------|
| `text-emerald-500` / `bg-emerald-500` | `#22C55E` | Online, success, passing |
| `text-amber-500` / `bg-amber-500` | `#F59E0B` | Busy, warning, delayed |
| `text-red-500` / `bg-red-500` | `#EF4444` | Offline, error, failed |
| `text-blue-500` | `#3B82F6` | Regions count, informational |

---

### 2.5 Chart Colors

| Token | HSL | Hex | Role |
|-------|-----|-----|------|
| `--chart-1` | `204 88% 53%` | `#29ABE2` | Primary series (blue) |
| `--chart-2` | `160 100% 36%` | `#00B87A` | Secondary series (teal) |
| `--chart-3` | `42 93% 56%` | `#FBBA25` | Tertiary series (amber) |
| `--chart-4` | `147 79% 42%` | `#2DB96C` | Quaternary series (green) |
| `--chart-5` | `341 75% 51%` | `#D93B6E` | Quinary series (pink) |

---

### 2.6 Border & Input Colors

| Token | Light | Dark | Usage |
|-------|-------|------|-------|
| `--border` | `0 0% 91%` · `#E8E8E8` | `20 14% 15%` · `#252018` | Dividers, component borders |
| `--sidebar-border` | `45 15% 80%` · `#CECCBD` | `20 14% 15%` · `#252018` | Sidebar separators |
| `--input` | `0 0% 71%` · `#B5B5B5` | `20 14% 18%` · `#2E2820` | Input field borders |
| `--ring` | `0 0% 42%` · `#6B6B6B` | `9 75% 61%` · `#E8562A` | Focus ring (primary in dark) |

---

## 3. Typography

### 3.1 Font Families

| Role | Family | Variable | Usage |
|------|--------|----------|-------|
| **Sans** | `Poppins` | `--font-sans` | All body text, headings, UI labels |
| **Serif** | `Poppins` | `--font-serif` | (mapped same as sans) |
| **Mono** | `Menlo, monospace` | `--font-mono` | Code, IDs, timestamps, selectors, values |

> Poppins is loaded from Google Fonts. It is a geometric sans-serif with rounded letterforms — giving the UI a modern, approachable feel while remaining legible at small sizes.

---

### 3.2 Type Scale (Tailwind defaults)

| Class | Size | Weight | Usage |
|-------|------|--------|-------|
| `text-2xl font-bold` | 24px / 700 | Page titles (`<h1>`) |
| `text-xl font-semibold` | 20px / 600 | Section headings |
| `text-base font-semibold` | 16px / 600 | Card titles, sidebar app name |
| `text-sm font-medium` | 14px / 500 | Labels, badge text, nav items |
| `text-xs` | 12px / 400 | Secondary labels, hints, meta |
| `text-[11px]` | 11px / 400 | Compact data rows, chart labels |
| `text-[10px]` | 10px / 400 | Region IDs, timestamps (font-mono) |
| `text-[9px] font-bold tracking-widest` | 9px / 700 | Status ONLINE / OFFLINE chips |

---

### 3.3 Letter Spacing

| Token | Value | Applied to |
|-------|-------|-----------|
| `--tracking-normal` | `0em` | Body text |
| `tracking-tight` | `-0.025em` | Card titles |
| `tracking-wide` | `+0.025em` | Section labels |
| `tracking-widest` | `+0.1em` | Status ONLINE / OFFLINE text chips |
| `uppercase tracking-widest` | +0.1em | Section dividers ("AMERICAS", "EUROPE") |

---

## 4. Shape & Spacing

### 4.1 Border Radius

| Token | Value | Tailwind | Usage |
|-------|-------|---------|-------|
| `--radius` | `0.8rem` | — | Base radius variable |
| `rounded-xl` | `0.75rem` | Cards, map container, region panels |
| `rounded-lg` | `0.5625rem` (9px) | Buttons, badge pills, stat card icons |
| `rounded-md` | `0.375rem` (6px) | Inputs, small chips |
| `rounded-sm` | `0.1875rem` (3px) | Tiny badges |
| `rounded-full` | `9999px` | Status dots, progress bars, avatars |

---

### 4.2 Spacing System

Base unit: `--spacing: 0.25rem` (4px). All spacing uses Tailwind's 4px grid.

| Tailwind class | Value | Common usage |
|----------------|-------|--------------|
| `p-2` | 8px | Icon button padding |
| `p-3` | 12px | Compact card padding |
| `p-4` | 16px | Standard card padding |
| `p-6` | 24px | Card header/footer |
| `gap-2` | 8px | Tight icon+label gap |
| `gap-3` | 12px | Nav item gap |
| `gap-4` | 16px | Stat card grid gap |
| `gap-6` | 24px | Section gap |
| `space-y-6` | 24px | Page section vertical rhythm |

---

## 5. Elevation System

Elevation is expressed via subtle **background lightness changes**, not drop shadows. The system uses custom CSS utility classes defined in `index.css`.

| CSS Class | Effect | Mode | Usage |
|-----------|--------|------|-------|
| `.hover-elevate` | `background += --elevate-1` | Both | Hover on buttons, list rows |
| `.active-elevate` | `background += --elevate-1` | Both | Active state |
| `.hover-elevate-2` | `background += --elevate-2` | Both | Stronger hover |
| `.active-elevate-2` | `background += --elevate-2` | Both | Strong active state |
| `.toggle-elevate` | Background elevated when `.toggle-elevated` present | Both | Sidebar toggle states |

| Variable | Light | Dark |
|----------|-------|------|
| `--elevate-1` | `rgba(0,0,0, 0.03)` | `rgba(255,255,255, 0.04)` |
| `--elevate-2` | `rgba(0,0,0, 0.08)` | `rgba(255,255,255, 0.09)` |

> Drop shadows (`--shadow-*`) exist in the token system but are set to `0 opacity` — the app deliberately avoids traditional box-shadows.

---

## 6. Component Styles

### 6.1 Button Variants

| Variant | Background | Text | Border | Usage |
|---------|-----------|------|--------|-------|
| `default` | `bg-primary` (`#E8562A`) | `text-primary-foreground` (white) | `border-primary/20` | Primary CTA |
| `destructive` | `bg-destructive` (`#EF4444`) | white | `border-destructive/20` | Delete, danger |
| `outline` | transparent | `text-foreground` | `var(--button-outline)` (10% black/white) | Secondary action |
| `secondary` | `bg-secondary` | `text-secondary-foreground` | `border-secondary/20` | Tertiary action |
| `ghost` | transparent | `text-foreground` | transparent | Icon buttons, nav items |

**Sizes:**
- `sm` — `min-h-8 px-3 text-xs rounded-md` — toolbar actions
- `default` — `min-h-9 px-4 py-2` — standard
- `lg` — `min-h-10 px-8` — hero CTAs
- `icon` — `h-9 w-9` — square icon-only buttons

---

### 6.2 Card

```
rounded-xl border bg-card border-card-border text-card-foreground shadow-sm
```

- Border: `hsl(var(--card-border))` — 1px, slightly darker than card surface
- Background: `hsl(var(--card))` — slightly lighter than page background
- No box shadow in standard use; `shadow-sm` / `shadow-md` added contextually on hover

**Card anatomy:**
```
CardHeader (p-6)
  CardTitle    — text-2xl font-semibold leading-none tracking-tight
  CardDescription — text-sm text-muted-foreground
CardContent (p-6 pt-0)
CardFooter  (p-6 pt-0, flex items-center)
```

---

### 6.3 Badge Variants

| Variant | Style | Usage |
|---------|-------|-------|
| `default` | `bg-primary text-primary-foreground` | Count badges, active state |
| `secondary` | `bg-secondary text-secondary-foreground` | Neutral tags (Browser, API) |
| `destructive` | `bg-destructive text-destructive-foreground` | Error count |
| `outline` | transparent + `var(--badge-outline)` border | Region IDs, inactive labels |

Base: `whitespace-nowrap inline-flex rounded-md px-2.5 py-0.5 text-xs font-semibold`

---

### 6.4 Status Indicators

Used on workers, monitors, and batch executions:

```
● Online   — w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse
● Busy     — w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse
● Offline  — w-1.5 h-1.5 rounded-full bg-red-500 (no pulse)
```

Combined with text labels for accessible context:
```jsx
<span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
<span className="text-xs text-emerald-600 dark:text-emerald-400">Online</span>
```

---

### 6.5 Progress / Load Bars

```
h-1 w-full rounded-full bg-muted overflow-hidden
  └── h-full rounded-full transition-all bg-emerald-500 | bg-amber-500 | bg-red-500
```

Color thresholds:
- `load < 50%` → `bg-emerald-500` (green)
- `50% ≤ load < 80%` → `bg-amber-500` (amber)
- `load ≥ 80%` → `bg-red-500` (red)

---

### 6.6 Map Markers (Worker Management)

| Status | Shape | Color | Behavior |
|--------|-------|-------|----------|
| Healthy / Online | Circle `r=5` | `#3b9ede` (Azure blue) | Grows to `r=6` + pulse ring on hover |
| Offline | Triangle `▲` | `#EF4444` (red) | Highlight ring on hover |

World map base: Natural Earth projection. Country fills use `hsl(var(--muted))` — adapts to light/dark theme. Country borders use `hsl(var(--background))`.

---

## 7. Sidebar

**Structure:**
```
Sidebar Header
  ├── App icon (Activity, rounded-lg bg-primary/10 text-primary)
  ├── "Watch Tower" — text-base font-semibold
  └── Subtitle — text-xs text-muted-foreground

Navigation Groups
  ├── DASHBOARD
  │     Overview, Analytics
  ├── MONITORING
  │     Synthetic Monitors, API Monitors, Batch Monitors, SQL Job Monitors, Watcher Devices
  └── SETTINGS
        Platform Settings, Worker Management, Credentials, Extension

Quick Actions
  ├── + New Synthetic Monitor  (primary colored)
  └── + New Batch Monitor

Footer
  └── Version string
```

**Active nav item style:**
```
text-primary font-medium          ← active text in brand color
bg-sidebar-accent rounded-md      ← warm amber/brown tint background
```

**Inactive nav item style:**
```
text-sidebar-foreground hover:text-foreground
hover:bg-sidebar-accent/50
```

**Section labels:**
```
text-xs font-semibold uppercase tracking-wider text-muted-foreground/60
```

---

## 8. Dark Mode Implementation

Dark mode is toggled via the `.dark` class on `<html>`. Tailwind's `darkMode: ["class"]` config enables this.

Every color token has a light and dark value. Components use `hsl(var(--token))` — they automatically respond to mode changes with no per-component conditionals needed.

Example toggle in `tailwind.config.ts`:
```ts
darkMode: ["class"]
```

The sidebar, map, modals, and all surfaces use only `bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground` — never hardcoded hex values.

---

## 9. Animation

| Animation | Class | Duration | Easing | Usage |
|-----------|-------|----------|--------|-------|
| Accordion open | `accordion-down` | `0.2s` | `ease-out` | Sidebar groups, accordions |
| Accordion close | `accordion-up` | `0.2s` | `ease-out` | Sidebar groups, accordions |
| Pulse (online dot) | `animate-pulse` | `2s` | built-in | Status dots for online/busy workers |
| Spin (loading) | `animate-spin` | `1s` | `linear` | `Loader2` icon in buttons |
| Transition colors | `transition-colors` | `150ms` | default | Nav items, card hovers |
| Transition shadow | `transition-shadow` | `150ms` | default | Worker detail cards on hover |
| Load bar fill | `transition-all duration-500` | `500ms` | default | Progress bar width changes |

---

## 10. Iconography

All icons come from **Lucide React** (`lucide-react`). Standard sizes:

| Context | Size | Class |
|---------|------|-------|
| Page header icon | 20px | `h-5 w-5` |
| Nav item icon | 16px | `h-4 w-4` |
| Button icon | 14px | `h-3.5 w-3.5` |
| Badge / inline | 12px | `h-3 w-3` |
| Empty state illustration | 48px | `h-12 w-12 text-muted-foreground/30` |

Icon containers:
```jsx
// Accent icon container (page headers)
<div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
  <Globe className="h-5 w-5 text-primary" />
</div>

// Stat card icon
<div className="rounded-lg p-2 bg-muted text-primary">
  <Server className="h-4 w-4" />
</div>
```

---

## 11. Quick Reference — Token Cheatsheet

```
BACKGROUNDS          LIGHT           DARK
─────────────────────────────────────────────
Page                 #F0F0F0         #0C0A09
Card                 #FCFCFC         #151210
Sidebar              #FAF8F3         #151210
Muted                #E3E3E3         #252018
Accent hover         #FFFFFF         #4A2C0F

TEXT
─────────────────────────────────────────────
Primary text         #1A1A1A         #EDE8DC
Secondary text       #212121         #837B67
Sidebar text         #2B2520         #E0D9C9

BRAND
─────────────────────────────────────────────
Primary (light)      #E63B87 (pink-red)
Primary (dark)       #E8562A (orange-red)
Focus ring (dark)    #E8562A

SEMANTIC
─────────────────────────────────────────────
Online / Success     #22C55E
Warning / Busy       #F59E0B
Error / Offline      #EF4444
Info                 #3B82F6
Map healthy          #3B9EDE
```
