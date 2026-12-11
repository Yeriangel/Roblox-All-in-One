// Theme engine: background color or image with dimming, accent color, font, corner rounding, glass blur.
// Presets fill in the colors; "Custom" uses your own picks. Everything is plain CSS injected into the page.
(function () {
  const RAIO = window.RAIO;
  const PRESETS = {
    midnight: { bg: '#0b0e17', accent: '#6c8cff', surface: 'rgba(22,26,40,.82)' },
    ocean: { bg: '#04202e', accent: '#00c2d1', surface: 'rgba(6,44,60,.80)' },
    sakura: { bg: '#2a1520', accent: '#ff7eb6', surface: 'rgba(56,28,42,.80)' },
    forest: { bg: '#0f1d14', accent: '#3ddc84', surface: 'rgba(22,42,30,.80)' },
    sunset: { bg: '#24120c', accent: '#ff8a3d', surface: 'rgba(52,28,18,.80)' },
    mono: { bg: '#111111', accent: '#e0e0e0', surface: 'rgba(30,30,30,.85)' }
  };
  const FONTS = { default: '', builder: '"Builder Sans", system-ui, sans-serif', inter: 'Inter, "Segoe UI", system-ui, sans-serif', rounded: '"Nunito", "Varela Round", "Segoe UI", system-ui, sans-serif', mono: '"JetBrains Mono", Consolas, monospace', comic: '"Comic Sans MS", "Comic Neue", cursive' };

  function css(s) {
    const p = PRESETS[s.themePreset] || { bg: s.themeBg, accent: s.themeAccent, surface: 'rgba(22,24,29,.82)' };
    const img = /^https:\/\/\S+$/i.test(String(s.themeBgImage || '').trim()) ? String(s.themeBgImage).trim() : '';
    const dim = Math.max(0, Math.min(90, Number(s.themeDim) || 0)) / 100;
    const blur = Math.max(0, Math.min(30, Number(s.themeBlur) || 0));
    const radius = Math.max(0, Math.min(30, Number(s.themeRadius) || 0));
    const font = FONTS[s.themeFont] || '';
    return `
      html body { background: ${img ? `linear-gradient(rgba(0,0,0,${dim}), rgba(0,0,0,${dim})), url("${img.replace(/"/g, '%22')}") center / cover fixed` : p.bg} !important; }
      #container-main, #container-main > .content, .content, #content, .home-container, .rbx-body, main.container-main { background: transparent !important; }
      .rbx-header, #header, .navbar-fixed-top { background: ${p.surface} !important; ${blur ? `backdrop-filter: blur(${blur}px);` : ''} }
      .section-content, .game-card-container .game-card-thumb-container, .item-card-container, .profile-platform-container, .container-list, #left-navigation-container, .left-col-list { ${blur ? `backdrop-filter: blur(${blur}px);` : ''} }
      .section-content, .profile-header-overlay, .user-profile-header { background-color: ${p.surface} !important; }
      .btn-primary-md, .btn-primary-lg, .btn-primary-sm, .btn-growth-md, .btn-growth-lg, .bg-action-emphasis, .raio-btn:not(.raio-btn-ghost) { background-color: ${p.accent} !important; border-color: ${p.accent} !important; }
      a.text-link, .text-link, .raio-logo, .rbx-tab.active .rbx-tab-heading, .text-name { color: ${p.accent} !important; }
      .rbx-tab.active .rbx-tab-heading { box-shadow: inset 0 -3px 0 ${p.accent} !important; }
      ${font ? `html body, body button, body input, body textarea, body select { font-family: ${font} !important; }` : ''}
      ${radius ? `.btn-primary-md, .btn-secondary-md, .btn-control-md, .section-content, .game-card-container, .item-card-container, .thumbnail-2d-container, .foundation-web-button, .input-field { border-radius: ${radius}px !important; }` : ''}
    `;
  }

  // Dark backgrounds need Roblox's own dark mode, otherwise its light-mode text is unreadable.
  const isDark = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return true;
    const n = parseInt(m[1], 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 140;
  };
  let forced = false, bodyObs, original = null;
  const MODE = ['dark-theme', 'light-theme', 'color-mode-dark', 'color-mode-light'];
  function forceMode(dark) {
    const b = document.body; if (!b) return;
    if (!forced) original = MODE.filter((c) => b.classList.contains(c));
    const set = () => {
      const want = dark ? ['dark-theme', 'color-mode-dark'] : ['light-theme', 'color-mode-light'];
      const drop = dark ? ['light-theme', 'color-mode-light'] : ['dark-theme', 'color-mode-dark'];
      if (drop.some((c) => b.classList.contains(c)) || want.some((c) => !b.classList.contains(c))) { b.classList.remove(...drop); b.classList.add(...want); }
    };
    set();
    bodyObs?.disconnect();
    bodyObs = new MutationObserver(set); bodyObs.observe(b, { attributes: true, attributeFilter: ['class'] });
    forced = true;
  }
  function releaseMode() {
    if (!forced) return;
    bodyObs?.disconnect(); forced = false;
    if (original && document.body) { document.body.classList.remove(...MODE); document.body.classList.add(...original); }
  }

  function apply() {
    let tag = document.getElementById('raio-theme');
    if (!RAIO.on('themeEngine') || RAIO.settings.themePreset === 'off') { tag?.remove(); releaseMode(); return; }
    const bg = (PRESETS[RAIO.settings.themePreset] || { bg: RAIO.settings.themeBg }).bg;
    const wantDark = isDark(bg) || !!String(RAIO.settings.themeBgImage || '').trim();
    if (document.body) forceMode(wantDark); else document.addEventListener('DOMContentLoaded', () => forceMode(wantDark), { once: true });
    if (!tag) { tag = document.createElement('style'); tag.id = 'raio-theme'; (document.head || document.documentElement).append(tag); }
    tag.textContent = css(RAIO.settings);
  }
  RAIO.ready.then(apply);
  RAIO.onSettings(apply);
  RAIO.THEME_PRESETS = PRESETS;
})();
