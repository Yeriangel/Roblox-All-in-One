// Shared trade math used by the background worker (notifier, auto-decline) and the Trade Center page.
// Rolimons item array: [name, acronym, rap, value, default_value, demand, trend, projected, hyped, rare]
(function (root) {
  const DEMAND = ['Terrible', 'Low', 'Normal', 'High', 'Amazing'];
  const TREND = ['Lowering', 'Unstable', 'Stable', 'Raising', 'Fluctuating'];

  // Value of one item: Rolimons value if it has one, else RAP (Rolimons "default value"), else Roblox RAP.
  function itemValue(items, asset) {
    const r = items[asset.assetId];
    if (r) return r[3] > 0 ? r[3] : r[4] > 0 ? r[4] : r[2] || asset.recentAveragePrice || 0;
    return asset.recentAveragePrice || 0;
  }

  // Summarise one side of a trade.
  // Robux you send costs you the full amount; Robux you receive arrives after Roblox's 30% fee.
  function side(items, offer, isMine) {
    const assets = (offer?.userAssets || []).map((a) => {
      const r = items[a.assetId] || [];
      return { ...a, value: itemValue(items, a), rap: a.recentAveragePrice || r[2] || 0, acronym: r[1] || '', demand: r[5] ?? -1, trend: r[6] ?? -1, projected: r[7] === 1, hyped: r[8] === 1, rare: r[9] === 1, valued: r[3] > 0 };
    });
    const robux = offer?.robux || 0;
    const robuxWorth = isMine ? robux : Math.floor(robux * 0.7);
    return {
      user: offer?.user, assets, robux,
      value: assets.reduce((s, a) => s + a.value, 0) + robuxWorth,
      rap: assets.reduce((s, a) => s + a.rap, 0) + robuxWorth,
      projected: assets.some((a) => a.projected)
    };
  }

  // trade = trades.roblox.com/v1/trades/{id} response. Returns give/get sides from myId's point of view.
  function summarize(items, trade, myId) {
    const mine = trade.offers.find((o) => o.user?.id === myId) || trade.offers[0];
    const theirs = trade.offers.find((o) => o !== mine);
    const give = side(items, mine, true), get = side(items, theirs, false);
    const diff = get.value - give.value;
    return { give, get, diff, diffPct: give.value ? (diff / give.value) * 100 : 0, rapDiff: get.rap - give.rap };
  }

  root.RAIO_TRADE = { DEMAND, TREND, itemValue, side, summarize };
})(typeof self !== 'undefined' ? self : this);
