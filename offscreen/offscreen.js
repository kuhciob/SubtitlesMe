/* SubtitlesMe — offscreen document: runs Chrome's built-in on-device Translator
 * (the API exists only in window contexts, not in the background service worker). */
(() => {
  const translators = new Map();
  // the API can hang on unsupported setups — never let that stall translation
  const withTimeout = (p, ms, name) => Promise.race([p, new Promise((_, rej) => setTimeout(() => { const e = new Error('timeout'); e.name = name || 'TimeoutError'; rej(e); }, ms))]);
  const queue = [];
  let busy = false;

  function getTranslator(sl, tl) {
    const key = sl + '|' + tl;
    if (!translators.has(key)) {
      const p = (async () => {
        const av = await withTimeout(Translator.availability({ sourceLanguage: sl, targetLanguage: tl }), 5000, 'NotSupportedError');
        if (av === 'unavailable') { const e = new Error('unavailable'); e.name = 'NotSupportedError'; throw e; }
        // throws NotAllowedError if the model still has to be downloaded (needs a user click)
        return withTimeout(Translator.create({ sourceLanguage: sl, targetLanguage: tl }), 15000, 'NotSupportedError');
      })();
      p.catch(() => translators.delete(key));
      translators.set(key, p);
    }
    return translators.get(key);
  }

  // Translations run sequentially anyway; keep our own queue so on-screen lines can jump ahead.
  function enqueue(job, priority) {
    if (priority) queue.unshift(job); else queue.push(job);
    pump();
  }
  async function pump() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const j = queue.shift();
      try { j.resolve(await j.run()); } catch (e) { j.resolve(null); }
    }
    busy = false;
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target !== 'offscreen') return false;
    if (msg.type === 'bt-translate') {
      (async () => {
        if (!('Translator' in self)) return { error: 'unsupported', name: 'NotSupportedError' };
        let tr;
        try { tr = await getTranslator(msg.sl, msg.tl); } catch (e) { return { error: String((e && e.message) || e), name: e && e.name }; }
        const out = await Promise.all((msg.texts || []).map((t) => new Promise((resolve) => {
          enqueue({ run: () => withTimeout(tr.translate(t), 12000), resolve }, msg.priority);
        })));
        return { out };
      })().then(sendResponse, (e) => sendResponse({ error: String(e), name: e && e.name }));
      return true;
    }
    if (msg.type === 'bt-reset') { translators.clear(); sendResponse(true); return false; }
    return false;
  });
})();
