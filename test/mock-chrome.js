/* Dev harness only: a fake chrome.* API so content scripts run on a plain page without the extension. */
(() => {
  const store = {};
  const listeners = [];
  const words = {};
  const fakeTr = (t, sl, tl) => {
    if (tl === 'en') return '[EN] ' + t;
    return '[UA] ' + t;
  };
  const handlers = {
    translate: ({ texts, sl, tl }) => texts.map((t) => ({ text: fakeTr(t, sl, tl), detected: /[а-я]/i.test(t) ? 'ru' : 'en' })),
    detect: ({ text }) => ({ lang: /[а-я]/i.test(text) ? 'ru' : 'en' }),
    lookup: ({ word }) => ({ word, translation: 'переклад(' + word + ')', alts: [{ pos: 'дієслово', terms: ['а', 'б'] }], phonetic: '/test/', defs: [{ pos: 'verb', def: 'a test definition' }] }),
    saveWord: ({ entry }) => {
      words[entry.lemma] = { id: entry.lemma, lemma: entry.lemma, word: entry.word, status: 'new' };
      const old = { ...store.words };
      store.words = { ...words };
      listeners.forEach((f) => f({ words: { oldValue: old, newValue: store.words } }, 'local'));
      window.__savedEntries = (window.__savedEntries || []).concat([entry]);
      return words[entry.lemma];
    },
    savePhrase: ({ entry }) => { window.__savedPhrases = (window.__savedPhrases || []).concat([entry]); return { id: 'p1' }; },
    review: ({ id, grade }) => { const w = store.words[id]; if (w) { w.srs = { ...w.srs, due: Date.now() + 86400000 * (grade + 1) }; w.status = 'learning'; chrome.storage.local.set({ words: { ...store.words } }); } return w; },
    update: ({ id, kind = 'words', patch }) => { const it = store[kind][id]; Object.assign(it, patch); chrome.storage.local.set({ [kind]: { ...store[kind] } }); return it; },
    delete: ({ id, kind = 'words' }) => { const o = { ...store[kind] }; delete o[id]; chrome.storage.local.set({ [kind]: o }); return true; },
    trackWatch: () => true,
    wordSaved: () => true,
    openDashboard: () => true,
  };
  window.chrome = {
    runtime: {
      id: 'mock',
      lastError: null,
      sendMessage(msg, cb) {
        const h = handlers[msg.type];
        const r = h ? h(msg) : null;
        setTimeout(() => cb && cb(r), 30);
      },
      onMessage: { addListener() {} },
    },
    storage: {
      local: {
        async get(keys) { const out = {}; [].concat(keys).forEach((k) => { if (store[k] !== undefined) out[k] = store[k]; }); return out; },
        async set(obj) {
          const ch = {};
          for (const [k, v] of Object.entries(obj)) { ch[k] = { oldValue: store[k], newValue: v }; store[k] = v; }
          listeners.forEach((f) => f(ch, 'local'));
        },
      },
      onChanged: { addListener(f) { listeners.push(f); } },
    },
  };
})();
