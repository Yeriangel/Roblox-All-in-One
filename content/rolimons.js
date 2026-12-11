// Rolimons integration: Open on Rolimons button + RAP / Value / Demand / Trend badges.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const DEMAND = { '-1': null, 0: 'Terrible', 1: 'Low', 2: 'Normal', 3: 'High', 4: 'Amazing' };
  const TREND = { '-1': null, 0: 'Lowering', 1: 'Unstable', 2: 'Stable', 3: 'Raising', 4: 'Fluctuating' };

  async function onItem(id) {
    const h1 = await RAIO.waitFor('.item-details-name-row h1, #item-info-container-frontend h1');
    if (!h1 || document.querySelector(`.raio-roli[data-id="${id}"]`)) return;
    document.querySelectorAll('.raio-roli').forEach((n) => n.remove());
    const res = await RAIO.bg({ type: 'rolimons:item', id });
    if (!res.ok || !res.item) return; // not a limited tracked by Rolimons
    const [name, acronym, rap, value, , demand, trend, projected, hyped, rare] = res.item;
    const box = el('div', { class: 'raio-roli', 'data-id': id });
    if (RAIO.on('rolimonsButton')) {
      box.append(el('a', { class: 'raio-btn raio-btn-roli', href: `https://www.rolimons.com/item/${id}`, target: '_blank' }, 'Open on Rolimons'));
    }
    if (RAIO.on('rolimonsValues')) {
      const stat = (k, v, cls = '') => el('span', { class: 'raio-stat ' + cls }, el('small', {}, k), el('b', {}, v));
      box.append(...[
        stat('RAP', RAIO.fmt(rap)),
        stat('Value', value > 0 ? RAIO.fmt(value) : '—'),
        DEMAND[demand] ? stat('Demand', DEMAND[demand]) : null,
        TREND[trend] ? stat('Trend', TREND[trend]) : null,
        acronym ? stat('Acronym', acronym) : null,
        projected === 1 ? el('span', { class: 'raio-tag raio-tag-red' }, '⚠ Projected') : null,
        hyped === 1 ? el('span', { class: 'raio-tag raio-tag-gold' }, 'Hyped') : null,
        rare === 1 ? el('span', { class: 'raio-tag raio-tag-blue' }, 'Rare') : null,
        el('span', { class: 'raio-small raio-muted' }, 'Rolimons · ' + new Date(res.at).toLocaleTimeString())].filter(Boolean));
    }
    if (box.childElementCount) (h1.closest('.item-details-name-row') || h1).after(box);
  }

  async function onProfile(userId) {
    if (!RAIO.on('rolimonsProfile')) return;
    const nameEl = await RAIO.waitFor('#profile-header-title-container-name, .profile-header-title-container, .profile-display-name');
    if (!nameEl || document.querySelector(`.raio-roli-user[data-id="${userId}"]`)) return;
    document.querySelectorAll('.raio-roli-user').forEach((n) => n.remove());
    nameEl.parentElement.append(el('a', { class: 'raio-btn raio-btn-roli raio-roli-user raio-btn-xs', style: 'margin-left:8px', 'data-id': userId, href: `https://www.rolimons.com/player/${userId}`, target: '_blank' }, 'Open on Rolimons'));
  }

  // ---- 🔔 Price alert button on item and bundle pages (alerts are checked by the background every 10 minutes) ----
  async function alertButton(id, kind) {
    const h1 = await RAIO.waitFor('.item-details-name-row h1, #item-info-container-frontend h1');
    if (!h1 || document.querySelector(`.raio-alert-btn[data-id="${id}"]`)) return;
    document.querySelectorAll('.raio-alert-btn').forEach((n) => n.remove());
    const roli = kind === 'asset' ? (await RAIO.bg({ type: 'rolimons:item', id })).item : null;
    const count = async () => (await RAIO.local.get('priceAlerts', [])).filter((a) => String(a.itemId) === String(id)).length;
    const b = el('button', { class: 'raio-btn raio-btn-ghost raio-btn-xs raio-alert-btn', 'data-id': id, type: 'button' });
    const label = async () => { const n = await count(); b.textContent = n ? `🔔 ${n} price alert${n > 1 ? 's' : ''}` : '🔔 Price alert'; };
    b.onclick = () => {
      const metric = el('select', { class: 'raio-input' }, el('option', { value: 'price' }, 'Lowest price'), ...(roli ? [el('option', { value: 'rap' }, 'RAP'), el('option', { value: 'value' }, 'Rolimons value')] : []));
      const op = el('select', { class: 'raio-input' }, el('option', { value: 'below' }, 'goes below'), el('option', { value: 'above' }, 'goes above'));
      const target = el('input', { class: 'raio-input', type: 'number', min: 1, placeholder: 'Robux', style: 'width:120px' });
      const msg = el('div', { class: 'raio-small raio-muted' }, 'You get a desktop notification when this becomes true (checked every 10 minutes). Manage alerts in Trade Center → Price alerts.');
      const save = el('button', { class: 'raio-btn', type: 'submit' }, 'Save alert');
      const form = el('form', { class: 'raio-col' }, el('div', { class: 'raio-row' }, metric, op, target, save), msg);
      if (roli) metric.onchange = () => { target.placeholder = metric.value === 'rap' ? 'now ' + roli[2] : metric.value === 'value' ? 'now ' + (roli[3] > 0 ? roli[3] : '—') : 'Robux'; };
      const m = RAIO.modal('Price alert: ' + h1.textContent.trim().slice(0, 60), form);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const t = Number(target.value);
        if (!(t > 0)) { msg.textContent = 'Type the Robux amount.'; return; }
        const list = await RAIO.local.get('priceAlerts', []);
        if (list.length >= 100) { msg.textContent = 'You already have 100 alerts.'; return; }
        list.push({ id: crypto.randomUUID(), itemId: Number(id), kind, name: (roli?.[0] || h1.textContent.trim()).slice(0, 80), metric: metric.value, op: op.value, target: t, armed: true, addedAt: Date.now() });
        await RAIO.local.set('priceAlerts', list);
        m.remove(); label(); RAIO.toast('Price alert saved.');
      };
      target.focus();
    };
    await label();
    (h1.closest('.item-details-name-row') || h1).after(el('div', { class: 'raio-row', style: 'margin:4px 0' }, b));
  }

  RAIO.onRoute((loc) => {
    const al = /^\/(catalog|bundles|marketplace\/asset)\/(\d+)/.exec(loc.pathname);
    if (al && RAIO.on('priceAlerts')) alertButton(al[2], al[1] === 'bundles' ? 'bundle' : 'asset');
    let m = /^\/catalog\/(\d+)/.exec(loc.pathname);
    if (m && (RAIO.on('rolimonsButton') || RAIO.on('rolimonsValues'))) return onItem(m[1]);
    m = /^\/users\/(\d+)\/profile/.exec(loc.pathname);
    if (m) return onProfile(m[1]);
  });
})();
