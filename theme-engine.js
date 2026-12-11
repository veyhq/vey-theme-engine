/**
 * Vey Theme Engine — Shared Runtime (vey-web + vey WASM/WebView)
 * Enforces DESIGN-RULES.md constraints, injects CSS variables & layout/effect
 * attributes, and persists/exports JSON themes compatible with the Rust player.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'vey_theme_engine_v1';

  const RULES = {
    radiusCard: [0, 28],
    radiusControl: [0, 20],
    sidebarWidth: [200, 360],
    contentMaxWidth: [520, 1440],
    blurPx: [0, 40],
    glowStrength: [0, 1],
    glassOpacity: [0.55, 1],
    motionScale: [0, 1.5],
    grainOpacity: [0, 0.08],
  };

  const DENSITY_SCALE = { compact: 0.85, comfortable: 1.0, spacious: 1.15 };

  function clamp(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function hexToRgb(hex) {
    if (typeof hex !== 'string') return null;
    const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  function luminance(rgb) {
    const [r, g, b] = rgb.map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrastRatio(hexA, hexB) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    if (!a || !b) return 21;
    const l1 = Math.max(luminance(a), luminance(b));
    const l2 = Math.min(luminance(a), luminance(b));
    return (l1 + 0.05) / (l2 + 0.05);
  }

  /**
   * Validates and clamps a theme object against DESIGN-RULES.md.
   * Returns { theme, warnings }.
   */
  function validateAndNormalize(raw, fallback) {
    const base = fallback || raw;
    const warnings = [];
    const t = JSON.parse(JSON.stringify(base));
    if (raw && typeof raw === 'object') {
      if (typeof raw.id === 'string') t.id = raw.id;
      if (typeof raw.name === 'string') t.name = raw.name;
      if (raw.mode === 'light' || raw.mode === 'dark') t.mode = raw.mode;
      if (raw.colors && typeof raw.colors === 'object') Object.assign(t.colors, raw.colors);
      if (raw.layout && typeof raw.layout === 'object') Object.assign(t.layout, raw.layout);
      if (raw.radius && typeof raw.radius === 'object') Object.assign(t.radius, raw.radius);
      if (raw.effects && typeof raw.effects === 'object') Object.assign(t.effects, raw.effects);
    }

    // Clamp numeric ranges per DESIGN-RULES.md
    t.radius.card = clamp(t.radius.card, RULES.radiusCard[0], RULES.radiusCard[1], 22);
    t.radius.control = clamp(t.radius.control, RULES.radiusControl[0], RULES.radiusControl[1], 12);
    t.layout.sidebarWidth = clamp(t.layout.sidebarWidth, RULES.sidebarWidth[0], RULES.sidebarWidth[1], 240);
    t.layout.contentMaxWidth = clamp(t.layout.contentMaxWidth, RULES.contentMaxWidth[0], RULES.contentMaxWidth[1], 1160);
    if (!['left', 'right', 'hidden'].includes(t.layout.sidebarPosition)) t.layout.sidebarPosition = 'left';
    if (!['bottom', 'top', 'floating'].includes(t.layout.playerBarPosition)) t.layout.playerBarPosition = 'bottom';
    if (!['compact', 'comfortable', 'spacious'].includes(t.layout.density)) t.layout.density = 'comfortable';
    if (!['cover', 'ambient', 'minimal'].includes(t.layout.artStyle)) t.layout.artStyle = 'ambient';

    t.effects.blurPx = clamp(t.effects.blurPx, RULES.blurPx[0], RULES.blurPx[1], 18);
    t.effects.glowStrength = clamp(t.effects.glowStrength, RULES.glowStrength[0], RULES.glowStrength[1], 0.36);
    t.effects.glassOpacity = clamp(t.effects.glassOpacity, RULES.glassOpacity[0], RULES.glassOpacity[1], 0.94);
    t.effects.motionScale = clamp(t.effects.motionScale, RULES.motionScale[0], RULES.motionScale[1], 1.0);
    t.effects.grainOpacity = clamp(t.effects.grainOpacity, RULES.grainOpacity[0], RULES.grainOpacity[1], 0.01);
    t.effects.ambientBackdrop = Boolean(t.effects.ambientBackdrop);

    // Check WCAG AA contrast rules
    const textContrast = contrastRatio(t.colors.text, t.colors.surface);
    if (textContrast < 4.5) {
      warnings.push(`Text contrast (${textContrast.toFixed(2)}:1) is below 4.5:1; auto-corrected.`);
      t.colors.text = t.mode === 'light' ? '#12131a' : '#f5f5f5';
    }
    const accentContrast = contrastRatio(t.colors.accentText, t.colors.accent);
    if (accentContrast < 4.5) {
      const accentRgb = hexToRgb(t.colors.accent);
      t.colors.accentText = accentRgb && luminance(accentRgb) > 0.22 ? '#000000' : '#ffffff';
      warnings.push('Accent button text auto-adjusted for 4.5:1 contrast.');
    }

    return { theme: t, warnings };
  }

  /**
   * Injects validated theme tokens, layout rules, and effect variables into documentElement.
   */
  function applyTheme(rawTheme, fallback) {
    const { theme, warnings } = validateAndNormalize(rawTheme, fallback);
    const root = document.documentElement;
    const s = root.style;

    root.dataset.veyMode = theme.mode;
    root.dataset.veyDensity = theme.layout.density;
    root.dataset.veySidebar = theme.layout.sidebarPosition;
    root.dataset.veyPlayerBar = theme.layout.playerBarPosition;
    root.dataset.veyArtStyle = theme.layout.artStyle;
    root.dataset.veyAmbient = theme.effects.ambientBackdrop ? '1' : '0';

    const c = theme.colors;
    s.setProperty('--bg', c.bg);
    s.setProperty('--surface', c.surface);
    s.setProperty('--surface-2', c.surfaceElevated);
    s.setProperty('--surface-3', c.surfaceOverlay || c.surfaceElevated);
    s.setProperty(
      '--primary-container',
      c.primaryContainer || `color-mix(in srgb, ${c.accent} 18%, ${c.surfaceElevated})`
    );
    s.setProperty('--text', c.text);
    s.setProperty('--muted', c.muted);
    s.setProperty('--accent', c.accent);
    s.setProperty('--accent-hover', c.accentHover || c.accent);
    s.setProperty('--accent-text', c.accentText);
    s.setProperty('--border', c.border);
    s.setProperty('--danger', c.danger);
    s.setProperty('--ok', c.success);

    s.setProperty('--radius', theme.radius.card + 'px');
    s.setProperty('--radius-control', theme.radius.control + 'px');
    s.setProperty('--sidebar-width', theme.layout.sidebarWidth + 'px');
    s.setProperty('--content-max-width', theme.layout.contentMaxWidth + 'px');
    s.setProperty('--density-scale', String(DENSITY_SCALE[theme.layout.density] || 1));

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motion = reducedMotion ? 0 : theme.effects.motionScale;
    const blur = reducedMotion ? 0 : theme.effects.blurPx;

    s.setProperty('--effect-blur', blur + 'px');
    s.setProperty('--effect-glow', String(theme.effects.glowStrength));
    s.setProperty('--effect-glass-opacity', String(theme.effects.glassOpacity));
    s.setProperty('--effect-motion', String(motion));
    s.setProperty('--effect-grain', String(theme.effects.grainOpacity));

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
    } catch (_) {}

    window.dispatchEvent(new CustomEvent('vey:theme-changed', { detail: { theme, warnings } }));
    return { theme, warnings };
  }

  function loadSavedTheme(defaultTheme) {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return validateAndNormalize(JSON.parse(saved), defaultTheme).theme;
    } catch (_) {}
    return defaultTheme;
  }

  global.VeyThemeEngine = {
    RULES,
    validateAndNormalize,
    applyTheme,
    loadSavedTheme,
    exportJson(theme) {
      return JSON.stringify(theme, null, 2);
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
