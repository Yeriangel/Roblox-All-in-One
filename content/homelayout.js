// Customize the layout of the Home and Charts pages: drag sections into any order, hide them, collapse to
// one row, shuffle, carousel or grid layout, and tile styles. Saved per page in this browser.
// Works with CSS only (order, display, flex-wrap), so Roblox's own page code is never moved around.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const btn = (label, onclick, cls = 'raio-btn-ghost raio-btn-xs') => el('button', { class: 'raio-btn ' + cls, type: 'button', onclick }, label);
  const PAGES = { '/home': 'home', '/charts': 'charts', '/discover': 'charts' };
  const pageKey = () => PAGES[location.pathname.replace(/\/$/, '').toLowerCase()] || null;
  const DEF = { hide: false, collapse: false, shuffle: false, layout: 'default', tile: 'default', players: 'default', rating: 'default' };

  let cfg = null; // { order: [title], sorts: { title: {...} } }
  const load = async () => ((await RAIO.local.get('homeLayout', {}))[pageKey()] || { order: [], sorts: {} });
  const save = async () => { const all = await RAIO.local.get('homeLayout', {}); all[pageKey()] = cfg; await RAIO.local.set('homeLayout', all); };

  // ---- find the page's sections ----
  const cleanTitle = (t) => t.replace(/\(\d[\d,.]*\)/g, '').replace(/[→›>]+\s*$/, '').replace(/\s+/g, ' ').trim();
  function sections() {
    const root = document.querySelector('#HomeContainer, .home-container, .games-page-container, main, #content') || document.body;
    const heads = [...root.querySelectorAll('h2, h3')].filter((h) => !h.closest('.raio-hl-modal, .raio-panel, .raio-modal') && cleanTitle(h.textContent).length > 1);
    if (heads.length < 2) return null;
    // The container is the element whose children hold the most headers (one each)
    const score = new Map();
    for (const h of heads) for (let n = h.parentElement; n && n !== document.body; n = n.parentElement) score.set(n, (score.get(n) || 0) + 1);
    let container = null, best = 0;
    for (const [n] of score) {
      const kids = [...n.children].filter((c) => heads.some((h) => c.contains(h)));
      const single = kids.filter((c) => heads.filter((h) => c.contains(h)).length === 1).length;
      if (single >= 2 && single > best) { best = single; container = n; }
    }
    if (!container) return null;
    const seen = {};
    const list = [...container.children].map((c) => {
      const h = heads.find((x) => c.contains(x));
      if (!h || heads.filter((x) => c.contains(x)).length !== 1) return null;
      let title = cleanTitle(h.textContent);
      seen[title] = (seen[title] || 0) + 1;
      if (seen[title] > 1) title += ` (#${seen[title]})`;
      return { node: c, title };
    }).filter(Boolean);
    return { container, list };
  }
  // The row of tiles inside a section: the element with the most tile-like children
  function tileList(sec) {
    return [...sec.querySelectorAll('ul, ol, div')].filter((n) => n.children.length >= 2 && n.querySelector('a[href*="/games/"], a[href*="/users/"], a[href*="/catalog/"]'))
      .sort((a, b) => b.children.length - a.children.length)[0] || null;
  }

  // ---- apply settings with CSS ----
  const shuffleSeed = new WeakMap();
  function apply() {
    if (!cfg || !RAIO.on('homeLayout')) return;
    const s = sections();
    if (!s) return;
    s.container.classList.add('raio-hl-container');
    const pos = (t, i) => { const k = cfg.order.indexOf(t); return k >= 0 ? k : 1000 + i; };
    s.list.forEach(({ node, title }, i) => {
      const o = { ...DEF, ...(cfg.sorts[title] || {}) };
      node.style.order = String(pos(title, i));
      node.classList.toggle('raio-hl-hidden', o.hide);
      node.classList.toggle('raio-hl-noplayers', o.players === 'hidden' || o.tile === 'nometa');
      node.classList.toggle('raio-hl-norating', o.rating === 'hidden' || o.tile === 'nometa');
      node.classList.toggle('raio-hl-noname', o.tile === 'nometa');
      node.classList.toggle('raio-hl-small', o.tile === 'small');
      node.classList.toggle('raio-hl-large', o.tile === 'large');
      const list = tileList(node);
      if (!list) return;
      list.classList.toggle('raio-hl-carousel', o.layout === 'carousel' || (o.collapse && o.layout !== 'grid'));
      list.classList.toggle('raio-hl-grid', o.layout === 'grid' && !o.collapse);
      list.classList.toggle('raio-hl-onerow', o.collapse);
      node.classList.toggle('raio-hl-gridsec', o.layout === 'grid' && !o.collapse);
      if (o.shuffle) {
        [...list.children].forEach((c) => { if (!shuffleSeed.has(c)) shuffleSeed.set(c, Math.floor(Math.random() * 10000)); c.style.order = String(shuffleSeed.get(c)); });
      } else [...list.children].forEach((c) => { if (shuffleSeed.has(c)) c.style.order = ''; });
    });
    addButton(s);
  }
  let timer;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(apply, 300); };

  function addButton(s) {
    if (document.querySelector('.raio-hl-open')) return;
    const b = el('div', { class: 'raio-hl-open' }, btn('⚙ Customize layout', () => editor()));
    s.container.prepend(b);
  }

  // ---- editor ----
  function editor() {
    document.querySelector('.raio-hl-modal')?.remove();
    const s = sections();
    if (!s) return RAIO.toast('No sections found on this page yet. Scroll down a little and try again.');
    // Current order: saved order first, then anything new in page order
    let titles = [...s.list].sort((a, b) => Number(a.node.style.order || 0) - Number(b.node.style.order || 0)).map((x) => x.title);
    const listEl = el('div', { class: 'raio-hl-list' });
    const side = el('div', { class: 'raio-hl-side' }, el('div', { class: 'raio-small raio-muted' }, 'Click ✎ on a section to change how it looks.'));
    const commit = async () => { cfg.order = titles.slice(); await save(); apply(); };
    let dragFrom = null, editing = null;

    const opt = (title) => (cfg.sorts[title] ||= { ...DEF });
    function drawSide(title) {
      editing = title;
      const o = opt(title);
      const check = (k, label) => el('label', {}, el('input', { type: 'checkbox', checked: !!o[k], onchange: async (e) => { o[k] = e.target.checked; await commit(); drawList(); } }), ' ' + label);
      const select = (k, label, choices) => el('label', { class: 'raio-hl-field' }, el('span', {}, label),
        el('select', { class: 'raio-input', onchange: async (e) => { o[k] = e.target.value; await commit(); } }, ...choices.map(([v, t]) => el('option', { value: v, selected: o[k] === v }, t))));
      side.replaceChildren(
        el('b', {}, title),
        el('div', { class: 'raio-hl-group' }, el('small', {}, 'Content'), check('hide', 'Hide'), check('collapse', 'Collapse to one row'), check('shuffle', 'Shuffle')),
        el('div', { class: 'raio-hl-group' }, el('small', {}, 'Styling'),
          select('layout', 'Layout', [['default', 'Set by Roblox'], ['carousel', 'Carousel (one scrolling row)'], ['grid', 'Grid (show all)']]),
          select('tile', 'Tiles', [['default', 'Set by Roblox'], ['nometa', 'Pictures only'], ['small', 'Small'], ['large', 'Large']]),
          select('players', 'Player count', [['default', 'Set by Roblox'], ['hidden', 'Hidden']]),
          select('rating', 'Rating', [['default', 'Set by Roblox'], ['hidden', 'Hidden']])),
        btn('Reset this section', async () => { delete cfg.sorts[title]; await commit(); drawSide(title); drawList(); }));
    }
    function drawList() {
      listEl.replaceChildren(...titles.map((t, i) => {
        const o = { ...DEF, ...(cfg.sorts[t] || {}) };
        const row = el('div', { class: 'raio-hl-row' + (o.hide ? ' off' : '') + (editing === t ? ' on' : ''), draggable: 'true' },
          el('span', { class: 'raio-hl-grip', title: 'Drag to move' }, '⠿'),
          el('input', { type: 'checkbox', checked: !o.hide, title: 'Show this section', onchange: async (e) => { opt(t).hide = !e.target.checked; await commit(); drawList(); if (editing === t) drawSide(t); } }),
          el('span', { class: 'raio-hl-name' }, t),
          btn('↑', async () => { if (!i) return; [titles[i - 1], titles[i]] = [titles[i], titles[i - 1]]; await commit(); drawList(); }),
          btn('↓', async () => { if (i === titles.length - 1) return; [titles[i + 1], titles[i]] = [titles[i], titles[i + 1]]; await commit(); drawList(); }),
          btn('✎', () => { drawSide(t); drawList(); }));
        row.addEventListener('dragstart', (e) => { dragFrom = i; e.dataTransfer.effectAllowed = 'move'; row.classList.add('drag'); });
        row.addEventListener('dragend', () => row.classList.remove('drag'));
        row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('over'); });
        row.addEventListener('dragleave', () => row.classList.remove('over'));
        row.addEventListener('drop', async (e) => {
          e.preventDefault(); row.classList.remove('over');
          if (dragFrom == null || dragFrom === i) return;
          const [moved] = titles.splice(dragFrom, 1); titles.splice(i, 0, moved); dragFrom = null;
          await commit(); drawList();
        });
        return row;
      }));
    }
    drawList();
    const m = RAIO.modal('Customize layout', el('div', { class: 'raio-hl' },
      el('div', { class: 'raio-hl-main' },
        el('div', { class: 'raio-small raio-muted' }, 'Drag sections (or use ↑ ↓) to reorder. Untick to hide. Changes show on the page right away and are saved in this browser.'),
        listEl,
        el('div', { class: 'raio-row' }, btn('Reset everything', async () => {
          if (!confirm('Reset the layout of this page to Roblox\'s default?')) return;
          cfg = { order: [], sorts: {} }; await save();
          document.querySelectorAll('.raio-hl-container > *').forEach((n) => { n.style.order = ''; });
          document.querySelectorAll('[class*="raio-hl-"]').forEach((n) => { if (!n.closest('.raio-modal') && !n.classList.contains('raio-hl-open')) n.className = n.className.replace(/\braio-hl-(?!container|open)\S+/g, '').trim(); });
          m.remove(); apply();
        }))),
      side));
    m.classList.add('raio-hl-modal');
    m.querySelector('.raio-modal-box').classList.add('raio-hl-box');
  }

  // ---- start ----
  let obs = null;
  RAIO.onRoute(async () => {
    obs?.disconnect(); obs = null;
    document.querySelector('.raio-hl-open')?.remove();
    if (!pageKey() || !RAIO.on('homeLayout')) return;
    cfg = await load();
    apply();
    obs = new MutationObserver((muts) => { if (muts.some((m) => ![...m.addedNodes].every((n) => n.nodeType === 1 && n.closest?.('.raio-modal, .raio-hl-open')))) schedule(); });
    obs.observe(document.body, { childList: true, subtree: true });
  });
  RAIO.homeLayout = { editor, apply };
})();
