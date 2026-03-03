// ── Prism v2 Design System ─────────────────────────────────────
// Inspired by Claude Cowork's zen workspace aesthetic:
// - Breathable spacing over borders
// - Subtle engineering grid foundation
// - Typographic elegance (serif for AI, sans for UI)
// - Warm, muted tones (never cold/clinical)
// - Fluid pane architecture (no top nav bars)
//
// This file defines the design tokens used across both the
// Electron desktop app and the web dashboard.

// ── Color Palette ─────────────────────────────────────────────

export const colors = {
  // Backgrounds — warm, never cold
  bg: {
    primary: '#FDFCFA',        // warm off-white (main canvas)
    secondary: '#F7F5F2',      // slightly warmer (sidebar, panels)
    tertiary: '#F0EDE8',       // card/section background
    elevated: '#FFFFFF',       // elevated surfaces (modals, popovers)
    dark: '#1A1916',           // dark mode primary
    darkSecondary: '#242220',  // dark mode panels
    darkTertiary: '#2E2B28',   // dark mode cards
    darkElevated: '#363330',   // dark mode elevated
  },

  // Text — warm grays, never pure black/white
  text: {
    primary: '#2D2A26',        // almost-black warm
    secondary: '#6B6560',      // muted warm gray
    tertiary: '#9C958E',       // light warm gray (timestamps, hints)
    inverse: '#F5F3F0',        // light text on dark bg
    accent: '#C4704B',         // terracotta — primary action color
    link: '#8B6B4A',           // warm brown links
  },

  // Accents — warm, muted, organic
  accent: {
    primary: '#C4704B',        // terracotta (CTAs, active states)
    primaryHover: '#B5613D',   // darker terracotta
    primaryMuted: '#C4704B1A', // terracotta at 10% opacity
    secondary: '#D4A574',      // warm gold (secondary highlights)
    secondaryMuted: '#D4A5741A',
    success: '#6B8F71',        // sage green
    successMuted: '#6B8F711A',
    warning: '#C4944B',        // warm amber
    warningMuted: '#C4944B1A',
    error: '#B85C5C',          // muted rose-red
    errorMuted: '#B85C5C1A',
    info: '#7B8FA1',           // warm blue-gray
    infoMuted: '#7B8FA11A',
  },

  // Agent identity colors (for constellation, observation log, etc.)
  agents: {
    chat: '#C4704B',           // terracotta — the primary agent
    listener: '#7B8FA1',       // calm blue-gray
    memory: '#8B6B9A',         // muted purple — the brain
    summary: '#6B8F71',        // sage green
    task: '#C4944B',           // warm amber
    vision: '#5B8A8A',         // teal
  },

  // Borders — extremely subtle
  border: {
    subtle: '#E8E4DF',         // barely-there divider
    default: '#D9D4CE',        // standard border
    strong: '#C4BFB8',         // emphasized border
    darkSubtle: '#363330',     // dark mode
    darkDefault: '#4A4641',    // dark mode
  },

  // Grid — engineering paper foundation
  grid: {
    line: '#E8E4DF40',         // 25% opacity warm gray
    lineDark: '#4A464120',     // dark mode grid
  },
} as const;

// ── Typography ────────────────────────────────────────────────

export const typography = {
  // Font families
  fonts: {
    ui: "'Inter', 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    ai: "'Spectral', 'Georgia', 'Cambria', 'Times New Roman', serif",   // AI messages — editorial elegance
    mono: "'JetBrains Mono', 'Fira Code', 'SF Mono', 'Consolas', monospace",
  },

  // Scale — generous, readable
  sizes: {
    xs: '0.75rem',     // 12px — timestamps, metadata
    sm: '0.8125rem',   // 13px — secondary labels
    base: '0.9375rem', // 15px — body text (slightly larger than typical)
    md: '1rem',        // 16px — emphasized body
    lg: '1.125rem',    // 18px — section headers
    xl: '1.375rem',    // 22px — page titles
    '2xl': '1.75rem',  // 28px — hero text
    '3xl': '2.25rem',  // 36px — splash/welcome text
  },

  // Line heights — generous for readability
  lineHeights: {
    tight: '1.3',
    normal: '1.6',     // body text
    relaxed: '1.75',   // AI messages — extra breathing room
  },

  // Weights
  weights: {
    normal: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
} as const;

// ── Spacing ───────────────────────────────────────────────────
// Generous — "breathable spacing over borders"

export const spacing = {
  '0': '0',
  '1': '0.25rem',     // 4px
  '2': '0.5rem',      // 8px
  '3': '0.75rem',     // 12px
  '4': '1rem',        // 16px
  '5': '1.25rem',     // 20px
  '6': '1.5rem',      // 24px
  '8': '2rem',        // 32px
  '10': '2.5rem',     // 40px
  '12': '3rem',       // 48px
  '16': '4rem',       // 64px
  '20': '5rem',       // 80px
  '24': '6rem',       // 96px
} as const;

// ── Shadows ───────────────────────────────────────────────────
// Dual-layer: warm ambient + subtle directional

export const shadows = {
  sm: '0 1px 2px rgba(45, 42, 38, 0.04), 0 1px 3px rgba(45, 42, 38, 0.06)',
  md: '0 2px 4px rgba(45, 42, 38, 0.04), 0 4px 12px rgba(45, 42, 38, 0.06)',
  lg: '0 4px 8px rgba(45, 42, 38, 0.04), 0 8px 24px rgba(45, 42, 38, 0.08)',
  xl: '0 8px 16px rgba(45, 42, 38, 0.06), 0 16px 48px rgba(45, 42, 38, 0.10)',
  // Dark mode — slightly stronger
  darkSm: '0 1px 2px rgba(0, 0, 0, 0.15), 0 1px 3px rgba(0, 0, 0, 0.20)',
  darkMd: '0 2px 4px rgba(0, 0, 0, 0.15), 0 4px 12px rgba(0, 0, 0, 0.20)',
  darkLg: '0 4px 8px rgba(0, 0, 0, 0.15), 0 8px 24px rgba(0, 0, 0, 0.25)',
} as const;

// ── Radii ─────────────────────────────────────────────────────

export const radii = {
  sm: '6px',
  md: '10px',
  lg: '14px',
  xl: '20px',
  full: '9999px',
} as const;

// ── Animation ─────────────────────────────────────────────────
// Subtle, purposeful — never flashy

export const animation = {
  duration: {
    fast: '120ms',
    normal: '200ms',
    slow: '350ms',
    glacial: '600ms',  // page transitions, constellation
  },
  easing: {
    default: 'cubic-bezier(0.2, 0, 0, 1)',
    bounce: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    smooth: 'cubic-bezier(0.4, 0, 0.2, 1)',
  },
} as const;

// ── Layout ────────────────────────────────────────────────────
// Fluid 3-pane — no top nav bars

export const layout = {
  sidebar: {
    width: '240px',
    collapsedWidth: '56px',
  },
  chatPanel: {
    minWidth: '340px',
    maxWidth: '480px',
  },
  contentMaxWidth: '960px',
  dashboardMaxWidth: '1400px',
  widgetPill: {
    width: '340px',
    height: '48px',
    expandedHeight: '520px',
  },
} as const;

// ── Design Principles (for reference in component development) ──
//
// 1. BREATHABLE SPACING OVER BORDERS
//    - No heavy lines or confining boxes
//    - Structure defined by generous whitespace
//    - If you need a divider, use a 1px line at 25% opacity max
//
// 2. ENGINEERING GRID FOUNDATION
//    - Faint graph paper background at ~5% opacity
//    - Provides invisible alignment and rigor
//    - Never distracting, always grounding
//
// 3. TYPOGRAPHIC ELEGANCE
//    - Serif font (Spectral) for AI messages
//    - Sans-serif (Inter) for UI chrome
//    - Monospace (JetBrains Mono) for code/data
//    - Generous line-height on AI text (1.75)
//
// 4. WARM, MUTED TONES
//    - Terracotta primary accent (#C4704B)
//    - Warm gray text, never pure black
//    - Beige/tan card backgrounds
//    - Sage green for success, muted rose for errors
//    - NO cold blues, NO neon, NO harsh contrasts
//
// 5. FLUID PANE ARCHITECTURE
//    - 3-pane layout: sidebar | content | chat
//    - No top navigation bars — sidebar handles routing
//    - Content area is the zen canvas
//    - Chat panel slides in/out, never replaces content
//
// 6. DARK MODE: LIQUID GLASS
//    - Widget mode uses Electron acrylic material
//    - Dark mode uses warm blacks (#1A1916), never cold
//    - Glass-on-glass effect for message bubbles
//    - Soft glow effects on active elements
//    - Champagne/amber tint in refractions
