// Themes are just sets of CSS variables. Pick one, then bend it with the hue / radius / density / font / effects controls.
export const THEMES = {
  aurora:  { name: 'Aurora',   dark: true,  bg: '#0a0a1c', bg2: '#12102b', panel: '#171533', panel2: '#201d44', text: '#f1efff', muted: '#9a97c4', accent: '#7c5cff', accent2: '#19d3da', line: '#2d2a57' },
  neon:    { name: 'Neon',     dark: true,  bg: '#05060a', bg2: '#0b0a14', panel: '#10101c', panel2: '#191830', text: '#f6f6ff', muted: '#8f8fb3', accent: '#ff2bd6', accent2: '#2bff88', line: '#2a2147' },
  sunset:  { name: 'Sunset',   dark: true,  bg: '#160a12', bg2: '#22101c', panel: '#2a1424', panel2: '#381a30', text: '#fff1ea', muted: '#c79ba5', accent: '#ff7a59', accent2: '#ffd166', line: '#4a2540' },
  ocean:   { name: 'Ocean',    dark: true,  bg: '#05131c', bg2: '#08202d', panel: '#0c2937', panel2: '#12384a', text: '#e8fbff', muted: '#88b4c4', accent: '#18b6e8', accent2: '#3df5c4', line: '#1a4a5f' },
  forest:  { name: 'Forest',   dark: true,  bg: '#06130b', bg2: '#0b2013', panel: '#102a1a', panel2: '#173824', text: '#ecfff0', muted: '#8cb99a', accent: '#4ade80', accent2: '#d9f99d', line: '#21492f' },
  candy:   { name: 'Candy',    dark: true,  bg: '#190c22', bg2: '#25102f', panel: '#2e1539', panel2: '#3d1c4b', text: '#fff0fb', muted: '#c79ad0', accent: '#ff4d8d', accent2: '#8b5cff', line: '#512560' },
  cyber:   { name: 'Cyber',    dark: true,  bg: '#09090a', bg2: '#121211', panel: '#171716', panel2: '#222220', text: '#fffde0', muted: '#a8a577', accent: '#fcee0a', accent2: '#00f0ff', line: '#3a3a2a' },
  amoled:  { name: 'AMOLED',   dark: true,  bg: '#000000', bg2: '#050507', panel: '#0b0b10', panel2: '#14141c', text: '#f4f4f8', muted: '#85859a', accent: '#00e5ff', accent2: '#7cff6b', line: '#1c1c28' },
  paper:   { name: 'Paper',    dark: false, bg: '#f6f3ee', bg2: '#efe9e0', panel: '#ffffff', panel2: '#f3eee6', text: '#1d1b26', muted: '#6e6a7c', accent: '#5b3df5', accent2: '#e8590c', line: '#ded6c9' },
  rose:    { name: 'Rosé',     dark: false, bg: '#fff3f6', bg2: '#ffe6ee', panel: '#ffffff', panel2: '#fff0f4', text: '#2a1520', muted: '#8a6073', accent: '#e11d6a', accent2: '#7c3aed', line: '#f3cad8' },
  mint:    { name: 'Mint',     dark: false, bg: '#effbf6', bg2: '#dcf5ea', panel: '#ffffff', panel2: '#ecf9f3', text: '#10261d', muted: '#547a68', accent: '#0f9d6b', accent2: '#0ea5e9', line: '#c3e8d8' },
};
export const FONTS = {
  system: { name: 'System', css: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif' },
  rounded: { name: 'Rounded', css: 'ui-rounded, "SF Pro Rounded", "Nunito", "Segoe UI", system-ui, sans-serif' },
  serif: { name: 'Serif', css: 'ui-serif, Georgia, "Times New Roman", serif' },
  mono: { name: 'Mono', css: 'ui-monospace, "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace' },
};

const hsl = (h, s, l) => `hsl(${Math.round(((h % 360) + 360) % 360)} ${s}% ${l}%)`;

export function applyTheme(s = {}) {
  const t = THEMES[s.theme] || THEMES.aurora;
  const root = document.documentElement;
  const set = (k, v) => root.style.setProperty(k, v);
  let accent = t.accent, accent2 = t.accent2;
  if (s.hue != null && s.hue !== '') {
    accent = hsl(+s.hue, 92, t.dark ? 64 : 50);
    accent2 = hsl(+s.hue + 48, 90, t.dark ? 60 : 46);
  }
  set('--bg', t.bg); set('--bg2', t.bg2); set('--panel', t.panel); set('--panel2', t.panel2);
  set('--text', t.text); set('--muted', t.muted); set('--line', t.line);
  set('--accent', accent); set('--accent2', accent2);
  set('--on-accent', t.dark ? '#0b0b14' : '#ffffff');
  set('--good', t.dark ? '#34d399' : '#0f9d6b'); set('--warn', t.dark ? '#fbbf24' : '#c27803'); set('--bad', t.dark ? '#fb7185' : '#d6334f');
  set('--r', (s.radius ?? 16) + 'px');
  set('--font', (FONTS[s.font] || FONTS.system).css);
  root.dataset.density = s.density || 'cozy';
  root.dataset.fx = s.fx === false ? 'off' : 'on';
  root.dataset.mode = t.dark ? 'dark' : 'light';
  root.style.colorScheme = t.dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = t.bg;
}

// Non-secret look-and-feel is remembered in plain localStorage so the unlock screen already matches your theme.
export function rememberLook(s) {
  try { localStorage.setItem('vault.look', JSON.stringify({ theme: s.theme, hue: s.hue, radius: s.radius, font: s.font, fx: s.fx, density: s.density })); } catch (_) { /* ignore */ }
}
export function recallLook() {
  try { return JSON.parse(localStorage.getItem('vault.look') || 'null') || {}; } catch (_) { return {}; }
}
