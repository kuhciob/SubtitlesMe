/* SubtitlesMe — stats helpers shared by popup and dashboard (requires content/util.js). */
(() => {
  const SM = globalThis.SM;
  const DAY = 86400000;
  const dkey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  SM.dayKey = dkey;

  SM.loadAll = async () => {
    const r = await chrome.storage.local.get(['words', 'phrases', 'history', 'stats', 'settings', 'profile']);
    return {
      words: r.words || {}, phrases: r.phrases || {}, history: r.history || {},
      stats: r.stats || { daily: {} }, settings: { ...SM.DEFAULTS, ...(r.settings || {}) },
      profile: { name: '', level: 'B1', goalWords: 15, goalMinutes: 20, ...(r.profile || {}) },
    };
  };

  SM.isDue = (it, now = Date.now()) => it.status !== 'known' && (!it.srs || (it.srs.due || 0) <= now);

  SM.computeStats = (data) => {
    const words = Object.values(data.words);
    const now = Date.now();
    const daily = (data.stats && data.stats.daily) || {};
    const t = daily[dkey(new Date())] || {};
    let streak = 0;
    for (let i = 0; i < 3650; i++) {
      const d = daily[dkey(new Date(now - i * DAY))];
      const active = d && ((d.watch || 0) >= 60 || (d.reviews || 0) > 0 || (d.added || 0) > 0);
      if (active) streak++;
      else if (i > 0) break;
    }
    return {
      total: words.length,
      known: words.filter((w) => w.status === 'known').length,
      learning: words.filter((w) => w.status === 'learning').length,
      fresh: words.filter((w) => w.status === 'new').length,
      due: words.filter((w) => SM.isDue(w, now)).length,
      phrases: Object.keys(data.phrases).length,
      streak,
      todayMinutes: Math.round((t.watch || 0) / 60),
      todayAdded: t.added || 0,
      todayReviews: t.reviews || 0,
      todayCorrect: t.correct || 0,
      totalMinutes: Math.round(Object.values(daily).reduce((a, d) => a + (d.watch || 0), 0) / 60),
      videos: Object.keys(data.history).length,
    };
  };
})();
