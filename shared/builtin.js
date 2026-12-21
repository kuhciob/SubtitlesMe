/* SubtitlesMe — enabling Chrome's built-in on-device Translator from extension pages.
 * The first model download needs a user click, so this runs in the popup / dashboard;
 * afterwards the offscreen document (same extension origin) can translate without asking. */
(() => {
  const SM = globalThis.SM;
  const PAIRS = [['en', 'uk'], ['ru', 'uk'], ['ru', 'en'], ['uk', 'en']];

  SM.builtin = {
    PAIRS,
    supported: () => typeof self.Translator !== 'undefined',

    // 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available'
    async status() {
      if (!SM.builtin.supported()) return 'unsupported';
      try {
        const states = await Promise.race([
          Promise.all(PAIRS.map(([s, t]) => Translator.availability({ sourceLanguage: s, targetLanguage: t }))),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
        ]);
        if (states[0] === 'unavailable') return 'unavailable';
        if (states.every((x) => x === 'available' || x === 'unavailable')) return 'available';
        if (states.some((x) => x === 'downloading')) return 'downloading';
        return 'downloadable';
      } catch (e) { return 'unavailable'; }
    },

    // Must be called directly from a click handler (user activation).
    async enable(onProgress) {
      const progress = PAIRS.map(() => 0);
      const report = () => onProgress && onProgress(progress.reduce((a, b) => a + b, 0) / PAIRS.length);
      // start every create() synchronously while the click's activation is still valid
      const jobs = PAIRS.map(([s, t], i) => Translator.create({
        sourceLanguage: s,
        targetLanguage: t,
        monitor(m) { m.addEventListener('downloadprogress', (e) => { progress[i] = e.loaded; report(); }); },
      }).then((tr) => { progress[i] = 1; report(); try { tr.destroy(); } catch (e) { /* ignore */ } return true; }));
      const res = await Promise.allSettled(jobs);
      await SM.send({ type: 'builtinReset' });
      if (res[0].status !== 'fulfilled') throw res[0].reason || new Error('failed');
      return res.filter((r) => r.status === 'fulfilled').length;
    },
  };

  // Renders a small status line + button into `box` (used by popup and dashboard).
  SM.builtin.mountControl = async (box, compact) => {
    const line = document.createElement('span');
    const btn = document.createElement('button');
    btn.textContent = '⬇ Увімкнути офлайн-переклад';
    btn.style.display = 'none';
    box.textContent = '';
    box.append(line, btn);
    const engine = (SM.settings && SM.settings.translateEngine) || 'google';
    const show = (st) => {
      btn.style.display = 'none';
      if (engine === 'google') { line.textContent = 'Переклад: Google'; return; }
      if (st === 'available') line.textContent = '⚡ Переклад: офлайн (вбудований у Chrome)';
      else if (st === 'unsupported') line.textContent = 'Переклад: Google (ця версія Chrome не має офлайн-перекладу)';
      else if (st === 'unavailable') line.textContent = 'Переклад: Google (офлайн-переклад недоступний на цьому пристрої)';
      else if (st === 'downloading') line.textContent = 'Офлайн-переклад завантажується…';
      else { line.textContent = compact ? 'Переклад: Google' : 'Зараз переклад іде через Google. Офлайн-переклад Chrome працює без інтернету й лімітів.'; btn.style.display = ''; }
    };
    show(await SM.builtin.status());
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Завантаження… 0%';
      try {
        await SM.builtin.enable((f) => { btn.textContent = `Завантаження… ${Math.round(f * 100)}%`; });
        show('available');
      } catch (e) {
        btn.disabled = false;
        btn.textContent = '⬇ Спробувати ще раз';
        line.textContent = 'Не вдалося завантажити модель: ' + ((e && e.name) || e);
      }
    });
  };
})();
