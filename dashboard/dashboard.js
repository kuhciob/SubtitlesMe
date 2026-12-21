/* SubtitlesMe — personal dashboard (особистий кабінет) */
(async () => {
  const SM = globalThis.SM;
  await SM.ready;

  /* ---------- tiny DOM helper ---------- */
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, sv); else e.style[sk] = sv; } }
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e && k !== 'list') e[k] = v;
      else e.setAttribute(k, v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  }
  const view = document.getElementById('view');
  const send = (msg) => SM.send(msg);
  const toast = (m) => { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); };
  const fmtDate = (ts) => ts ? new Date(ts).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const fmtDur = (s) => { s = Math.round(s || 0); const hh = Math.floor(s / 3600), mm = Math.round((s % 3600) / 60); return hh ? `${hh} год ${mm} хв` : `${mm} хв`; };
  const STATUS = { new: 'Нове', learning: 'Вчу', known: 'Знаю' };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const speak = (text, audio) => SM.speak(text, 'en-US', audio);
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function highlight(text, word) {
    const out = h('span');
    if (!word) { out.textContent = text; return out; }
    const forms = SM.wordForms(word).filter((f) => f.length > 1).sort((a, b) => b.length - a.length).map(escRe);
    const re = new RegExp('\\b(' + [escRe(word), ...forms].join('|') + ')\\w*', 'gi');
    let last = 0;
    for (const m of text.matchAll(re)) {
      out.append(text.slice(last, m.index), h('mark', {}, m[0]));
      last = m.index + m[0].length;
    }
    out.append(text.slice(last));
    return out;
  }

  let data = await SM.loadAll();
  let current = '';
  const state = { q: '', status: 'all', sort: 'recent', pq: '' };

  async function reload(rerender = true) {
    data = await SM.loadAll();
    updateNav();
    if (rerender && !trainer.active) render();
  }
  let reloadT;
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    clearTimeout(reloadT);
    reloadT = setTimeout(() => reload(!(document.activeElement && document.activeElement.isContentEditable)), 250);
  });

  function updateNav() {
    const st = SM.computeStats(data);
    document.getElementById('navWords').textContent = st.total || '';
    document.getElementById('navPhrases').textContent = st.phrases || '';
    document.getElementById('navDue').textContent = st.due || '';
    document.getElementById('sideFoot').textContent = `🔥 Серія: ${st.streak} дн. · Сьогодні: ${st.todayMinutes} хв`;
  }

  /* ======================= Overview ======================= */
  function vOverview() {
    const st = SM.computeStats(data);
    const p = data.profile;
    const goalW = Math.min(100, Math.round(((st.todayAdded + st.todayReviews) / Math.max(1, p.goalWords)) * 100));
    const goalM = Math.min(100, Math.round((st.todayMinutes / Math.max(1, p.goalMinutes)) * 100));

    // 30 days chart
    const days = [];
    for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000); const k = SM.dayKey(d); days.push({ d, k, v: data.stats.daily[k] || {} }); }
    const maxM = Math.max(5, ...days.map((x) => (x.v.watch || 0) / 60));
    const maxW = Math.max(3, ...days.map((x) => (x.v.added || 0) + (x.v.reviews || 0)));
    const chart = h('div', { class: 'chart' }, days.map((x) => {
      const m = (x.v.watch || 0) / 60, w = (x.v.added || 0) + (x.v.reviews || 0);
      return h('div', { class: 'b', 'data-t': `${x.d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })}: ${Math.round(m)} хв, ${x.v.added || 0} нових, ${x.v.reviews || 0} повторень`, style: { flexDirection: 'row', alignItems: 'flex-end', height: '100%' } },
        h('i', { style: { flex: '1', height: Math.max(m ? 3 : 0, (m / maxM) * 100) + '%' } }),
        h('i', { class: 'w', style: { flex: '1', height: Math.max(w ? 3 : 0, (w / maxW) * 100) + '%' } }));
    }));

    const recent = Object.values(data.words).sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);

    return h('div', {},
      h('h1', {}, `Привіт${p.name ? ', ' + p.name : ''}! 👋`),
      h('p', { class: 'sub' }, st.due ? `Сьогодні на повторення чекає ${st.due} слів. Кілька хвилин — і вони закріпляться.` : 'Усі слова повторено. Дивіться відео з субтитрами й додавайте нові слова.'),
      h('div', { class: 'grid g4' },
        h('div', { class: 'card stat accent' }, h('b', {}, st.due), h('span', {}, 'на повторення сьогодні'), h('div', { style: { marginTop: '10px' } }, h('button', { class: 'primary', onclick: () => go('train') }, '🧠 Тренуватись'))),
        h('div', { class: 'card stat' }, h('b', {}, st.total), h('span', {}, `слів у словнику · ${st.fresh} нових · ${st.learning} вчу`)),
        h('div', { class: 'card stat' }, h('b', {}, st.known), h('span', {}, 'вивчених слів')),
        h('div', { class: 'card stat' }, h('b', {}, '🔥 ' + st.streak), h('span', {}, 'днів поспіль')),
        h('div', { class: 'card stat' }, h('b', {}, fmtDur(st.totalMinutes * 60)), h('span', {}, `перегляду · ${st.videos} відео`)),
        h('div', { class: 'card stat' }, h('b', {}, st.phrases), h('span', {}, 'збережених фраз')),
      ),
      h('h2', {}, 'Ціль на сьогодні'),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card row' }, h('div', { class: 'ring', style: { '--p': goalW } }, h('span', {}, goalW + '%')),
          h('div', {}, h('b', {}, 'Слова'), h('div', { class: 'muted small' }, `${st.todayAdded} нових + ${st.todayReviews} повторень із ${p.goalWords}`))),
        h('div', { class: 'card row' }, h('div', { class: 'ring', style: { '--p': goalM } }, h('span', {}, goalM + '%')),
          h('div', {}, h('b', {}, 'Перегляд'), h('div', { class: 'muted small' }, `${st.todayMinutes} із ${p.goalMinutes} хв відео з субтитрами`))),
      ),
      h('h2', {}, 'Активність за 30 днів'),
      h('div', { class: 'card' }, chart, h('div', { class: 'legend' }, h('span', {}, h('i', { style: { background: 'var(--accent)' } }), 'хвилини перегляду'), h('span', {}, h('i', { style: { background: 'var(--accent2)' } }), 'нові слова + повторення'))),
      h('div', { class: 'grid g2', style: { marginTop: '14px' } },
        h('div', { class: 'card' },
          h('h2', { style: { marginTop: 0 } }, 'Профіль'),
          h('div', { class: 'form', style: { gridTemplateColumns: '150px 1fr' } },
            h('label', {}, "Ім'я"), h('input', { type: 'text', value: p.name, placeholder: 'Як до вас звертатись', onchange: (e) => saveProfile({ name: e.target.value.trim() }) }),
            h('label', {}, 'Рівень англійської'), h('select', { onchange: (e) => saveProfile({ level: e.target.value }) }, ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => h('option', { value: l, selected: p.level === l }, l))),
            h('label', {}, 'Ціль: слів/день'), h('input', { type: 'number', min: 1, max: 500, value: p.goalWords, onchange: (e) => saveProfile({ goalWords: +e.target.value || 15 }) }),
            h('label', {}, 'Ціль: хвилин/день'), h('input', { type: 'number', min: 1, max: 600, value: p.goalMinutes, onchange: (e) => saveProfile({ goalMinutes: +e.target.value || 20 }) }),
          )),
        h('div', { class: 'card' },
          h('h2', { style: { marginTop: 0 } }, 'Останні слова'),
          recent.length ? h('div', {}, recent.map((w) => h('div', { class: 'row', style: { padding: '5px 0', borderBottom: '1px solid var(--line)' } },
            h('b', {}, w.word), h('span', { class: 'muted' }, '— ' + (w.translation || '')), h('span', { class: 'spacer' }), h('span', { class: 'chip st-' + w.status }, STATUS[w.status]))))
            : h('div', { class: 'muted' }, 'Ще немає слів. Наведіть мишку на слово в субтитрах і натисніть «Додати в словник».'),
          h('div', { style: { marginTop: '10px' } }, h('button', { onclick: () => go('dictionary') }, 'Відкрити словник →'))),
      ),
    );
  }

  async function saveProfile(patch) {
    const r = await chrome.storage.local.get('profile');
    await chrome.storage.local.set({ profile: { ...(r.profile || {}), ...patch } });
    toast('Збережено');
  }

  /* ======================= Dictionary ======================= */
  function vDictionary() {
    const listEl = h('div', { class: 'words' });
    const addInput = h('input', { type: 'text', placeholder: 'Додати слово вручну…', style: { width: '220px' } });
    const doAdd = async () => {
      const w = addInput.value.trim();
      if (!w) return;
      addInput.disabled = true;
      const r = await send({ type: 'addManual', word: w });
      addInput.disabled = false;
      addInput.value = '';
      toast(r && !r.error ? `Додано: ${w}` : 'Не вдалося додати');
    };
    addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });

    const draw = () => {
      let words = Object.values(data.words);
      const q = state.q.toLowerCase();
      if (q) words = words.filter((w) => w.word.toLowerCase().includes(q) || (w.translation || '').toLowerCase().includes(q) || (w.contexts || []).some((c) => c.text.toLowerCase().includes(q)));
      if (state.status === 'due') words = words.filter((w) => SM.isDue(w));
      else if (state.status !== 'all') words = words.filter((w) => w.status === state.status);
      const sorters = {
        recent: (a, b) => b.createdAt - a.createdAt,
        az: (a, b) => a.word.localeCompare(b.word),
        due: (a, b) => ((a.srs && a.srs.due) || 0) - ((b.srs && b.srs.due) || 0),
        hard: (a, b) => ((b.srs && b.srs.lapses) || 0) - ((a.srs && a.srs.lapses) || 0),
      };
      words.sort(sorters[state.sort]);
      listEl.textContent = '';
      if (!words.length) {
        listEl.append(h('div', { class: 'empty' }, Object.keys(data.words).length ? 'Нічого не знайдено.' : 'Словник порожній. Під час перегляду наведіть мишку на англійське слово в субтитрах і натисніть «★ Додати в словник». Також можна виділити слово на будь-якій сторінці → правий клік → «SubtitlesMe: додати».'));
        return;
      }
      const frag = document.createDocumentFragment();
      for (const w of words.slice(0, 500)) frag.append(wordRow(w));
      listEl.append(frag);
      if (words.length > 500) listEl.append(h('div', { class: 'muted small' }, `Показано 500 з ${words.length}. Уточніть пошук.`));
    };

    const el = h('div', {},
      h('h1', {}, 'Словник'),
      h('p', { class: 'sub' }, 'Слова з контекстом із відео. Клікніть на переклад, щоб відредагувати.'),
      h('div', { class: 'row', style: { marginBottom: '14px' } },
        h('input', { type: 'search', placeholder: '🔍 Пошук слова, перекладу, контексту', value: state.q, style: { width: '300px' }, oninput: (e) => { state.q = e.target.value; draw(); } }),
        h('select', { onchange: (e) => { state.status = e.target.value; draw(); } },
          [['all', 'Усі'], ['due', 'На повтор'], ['new', 'Нові'], ['learning', 'Вчу'], ['known', 'Знаю']].map(([v, t]) => h('option', { value: v, selected: state.status === v }, t))),
        h('select', { onchange: (e) => { state.sort = e.target.value; draw(); } },
          [['recent', 'Спочатку нові'], ['az', 'А–Я'], ['due', 'За датою повтору'], ['hard', 'Найважчі']].map(([v, t]) => h('option', { value: v, selected: state.sort === v }, t))),
        h('span', { class: 'spacer' }),
        addInput, h('button', { onclick: doAdd }, '+ Додати'),
        h('button', { onclick: () => exportCsv('words') }, '⬇ CSV'),
        h('button', { onclick: () => exportAnki() }, '⬇ Anki'),
      ),
      listEl,
    );
    draw();
    return el;
  }

  function wordRow(w) {
    const ctx = (w.contexts || [])[0];
    const tr = h('span', { class: 'tr', contentEditable: 'true', spellcheck: false, title: 'Клікніть, щоб редагувати' }, w.translation || '—');
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tr.blur(); } });
    tr.addEventListener('blur', () => { const v = tr.textContent.trim(); if (v !== (w.translation || '')) send({ type: 'update', id: w.id, patch: { translation: v } }).then(() => toast('Переклад оновлено')); });
    const due = w.srs && w.srs.due ? (w.srs.due <= Date.now() ? 'сьогодні' : fmtDate(w.srs.due)) : '';
    return h('div', { class: 'word' },
      h('div', {},
        h('div', { class: 'row', style: { gap: '6px' } }, h('span', { class: 'w' }, w.word), h('button', { class: 'icon', title: 'Вимова', onclick: () => speak(w.word, w.audio) }, '🔊')),
        h('div', { class: 'ph' }, w.phonetic || ''),
        h('div', { class: 'small muted', style: { marginTop: '6px' } }, `Додано ${fmtDate(w.createdAt)}`, due && w.status !== 'known' ? h('div', {}, `Повтор: ${due}`) : null),
      ),
      h('div', {},
        tr,
        (w.alts || []).length ? h('div', { class: 'alts' }, w.alts.slice(0, 3).map((a) => h('div', {}, h('span', { class: 'muted' }, a.pos + ': '), a.terms.slice(0, 5).join(', ')))) : null,
        (w.defs || [])[0] ? h('div', { class: 'alts muted', style: { marginTop: '4px' } }, '📘 ' + w.defs[0].def) : null,
        ctx ? h('div', { class: 'ctx' },
          highlight(ctx.text, w.word),
          ctx.trans ? h('div', { class: 'ct' }, ctx.trans) : null,
          ctx.url ? h('div', { class: 'small' }, h('a', { href: ctx.url, target: '_blank', rel: 'noopener' }, '▶ ' + (ctx.title || ctx.url).slice(0, 70) + (ctx.time ? ' · ' + SM.fmtTime(ctx.time) : ''))) : null,
          (w.contexts || []).length > 1 ? h('div', { class: 'small muted' }, `+ ще ${w.contexts.length - 1} контекст(и)`) : null,
        ) : null,
      ),
      h('div', { class: 'acts' },
        h('select', { onchange: (e) => send({ type: 'update', id: w.id, patch: { status: e.target.value } }) },
          Object.entries(STATUS).map(([v, t]) => h('option', { value: v, selected: w.status === v }, t))),
        h('button', { class: 'icon danger', title: 'Видалити', onclick: async () => { if (confirm(`Видалити «${w.word}» зі словника?`)) { await send({ type: 'delete', id: w.id }); toast('Видалено'); } } }, '🗑'),
      ),
    );
  }

  /* ======================= Phrases ======================= */
  function vPhrases() {
    const listEl = h('div', { class: 'words' });
    const draw = () => {
      let ps = Object.values(data.phrases).sort((a, b) => b.createdAt - a.createdAt);
      const q = state.pq.toLowerCase();
      if (q) ps = ps.filter((p) => p.text.toLowerCase().includes(q) || (p.translation || '').toLowerCase().includes(q));
      listEl.textContent = '';
      if (!ps.length) { listEl.append(h('div', { class: 'empty' }, 'Немає збережених фраз. Під час перегляду натисніть ★ біля субтитрів або клавішу E.')); return; }
      for (const p of ps) {
        listEl.append(h('div', { class: 'word', style: { gridTemplateColumns: '1fr auto' } },
          h('div', {},
            h('div', { style: { fontSize: '16px', fontWeight: 600 } }, p.text),
            h('div', { class: 'tr', style: { color: 'var(--gold)' } }, p.translation || ''),
            p.source && p.source.url ? h('div', { class: 'small', style: { marginTop: '6px' } }, h('a', { href: p.source.url, target: '_blank', rel: 'noopener' }, '▶ ' + (p.source.title || p.source.url).slice(0, 80) + (p.source.time ? ' · ' + SM.fmtTime(p.source.time) : ''))) : null,
          ),
          h('div', { class: 'acts' },
            h('button', { class: 'icon', title: 'Озвучити', onclick: () => speak(p.text) }, '🔊'),
            h('button', { class: 'icon', title: 'Копіювати', onclick: () => navigator.clipboard.writeText(p.text + '\n' + (p.translation || '')).then(() => toast('Скопійовано')) }, '⧉'),
            h('button', { class: 'icon danger', title: 'Видалити', onclick: async () => { await send({ type: 'delete', kind: 'phrases', id: p.id }); toast('Видалено'); } }, '🗑'),
          )));
      }
    };
    const el = h('div', {},
      h('h1', {}, 'Фрази'),
      h('p', { class: 'sub' }, 'Цілі репліки з відео — для вивчення виразів і граматики в контексті.'),
      h('div', { class: 'row', style: { marginBottom: '14px' } },
        h('input', { type: 'search', placeholder: '🔍 Пошук', value: state.pq, style: { width: '300px' }, oninput: (e) => { state.pq = e.target.value; draw(); } }),
        h('span', { class: 'spacer' }),
        h('button', { onclick: () => exportCsv('phrases') }, '⬇ CSV')),
      listEl);
    draw();
    return el;
  }

  /* ======================= Trainer ======================= */
  const trainer = { active: false };
  const MODES = [
    { id: 'flash', icon: '🃏', title: 'Картки (інтервальне повторення)', desc: 'Слово → згадайте переклад → оцініть, наскільки легко. Алгоритм сам підбирає, коли повторити.' },
    { id: 'choice', icon: '✅', title: 'Вибір перекладу', desc: 'Оберіть правильний переклад із чотирьох варіантів.' },
    { id: 'type', icon: '⌨️', title: 'Напиши слово', desc: 'Бачите переклад і речення з пропуском — впишіть англійське слово.' },
    { id: 'listen', icon: '🎧', title: 'На слух', desc: 'Слухаєте вимову — пишете слово. Тренує сприйняття на слух.' },
  ];

  function vTrain() {
    trainer.active = false;
    const st = SM.computeStats(data);
    const all = Object.values(data.words);
    return h('div', {},
      h('h1', {}, 'Тренування'),
      h('p', { class: 'sub' }, st.due ? `На повторення: ${st.due} слів. Оберіть режим.` : (all.length ? 'Усі заплановані повторення виконано 🎉 Можна попрактикуватись додатково.' : 'Спершу додайте слова до словника під час перегляду відео.')),
      h('div', { class: 'modes' }, MODES.map((m) => h('div', { class: 'card mode', onclick: () => all.length ? startTraining(m.id, false) : toast('Словник порожній') },
        h('div', { style: { fontSize: '28px' } }, m.icon), h('h3', {}, m.title), h('div', { class: 'muted small' }, m.desc)))),
      all.length ? h('div', { class: 'row', style: { marginTop: '18px' } },
        h('span', { class: 'muted' }, 'Додаткова практика (без впливу на графік, крім карток):'),
        MODES.map((m) => h('button', { onclick: () => startTraining(m.id, true) }, m.icon + ' ' + m.title.split(' (')[0]))) : null,
      h('h2', {}, 'Як це працює'),
      h('div', { class: 'card muted small' },
        'Кожне слово має інтервал повторення. «Знову» — слово повернеться через 10 хв; «Важко», «Добре», «Легко» — інтервал зростає (1 → 3 → 8 → 20+ днів). ',
        'Коли інтервал перевищує 21 день, слово отримує статус «Знаю». Клавіші: ', h('kbd', {}, 'Пробіл'), ' — показати відповідь, ', h('kbd', {}, '1'), '–', h('kbd', {}, '4'), ' — оцінка.'),
    );
  }

  function pickItems(practice) {
    const all = Object.values(data.words);
    let items = practice ? all.filter((w) => w.status !== 'known') : all.filter((w) => SM.isDue(w));
    if (practice && items.length < 4) items = all.slice();
    items.sort((a, b) => ((a.srs && a.srs.due) || 0) - ((b.srs && b.srs.due) || 0));
    return shuffle(items.slice(0, 20));
  }

  function startTraining(mode, practice) {
    const items = pickItems(practice);
    if (!items.length) { toast('Немає слів для повторення зараз. Спробуйте «Додаткова практика».'); return; }
    Object.assign(trainer, { active: true, mode, practice, items, i: 0, correct: 0, done: 0 });
    renderTrainer();
  }

  function finishTraining() {
    trainer.active = false;
    view.textContent = '';
    view.append(h('div', { class: 'trainer' }, h('div', { class: 'card flash' },
      h('div', { style: { fontSize: '48px' } }, '🎉'),
      h('div', { class: 'big' }, 'Сесію завершено!'),
      h('div', { class: 'muted' }, `Правильно: ${trainer.correct} з ${trainer.done}`),
      h('div', { class: 'row', style: { justifyContent: 'center' } },
        h('button', { class: 'primary', onclick: () => { reload(false).then(() => startTraining(trainer.mode, trainer.practice)); } }, 'Ще раз'),
        h('button', { onclick: () => { reload(false).then(() => go('train', true)); } }, 'До режимів')))));
  }

  async function grade(item, g) {
    trainer.done++;
    if (g > 0) trainer.correct++;
    if (!trainer.practice || trainer.mode === 'flash') await send({ type: 'review', id: item.id, grade: g });
    trainer.i++;
    if (trainer.i >= trainer.items.length) finishTraining(); else renderTrainer();
  }

  function contextFor(item, blank) {
    const c = (item.contexts || [])[0];
    if (!c) return null;
    if (!blank) return h('div', { class: 'ctx' }, highlight(c.text, item.word), c.trans ? h('div', { class: 'ct' }, c.trans) : null);
    const forms = [item.word, ...SM.wordForms(item.word)].filter((f) => f.length > 1).sort((a, b) => b.length - a.length).map(escRe);
    const re = new RegExp('\\b(' + forms.join('|') + ')\\w*', 'gi');
    return h('div', { class: 'ctx' }, c.text.replace(re, '_____'), c.trans ? h('div', { class: 'ct' }, c.trans) : null);
  }

  function lev(a, b) {
    const m = a.length, n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }

  function renderTrainer() {
    const item = trainer.items[trainer.i];
    const pct = (trainer.i / trainer.items.length) * 100;
    view.textContent = '';
    const top = h('div', { class: 'row', style: { marginBottom: '8px' } },
      h('button', { class: 'icon', onclick: () => { trainer.active = false; go('train', true); } }, '← Вийти'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted' }, `${trainer.i + 1} / ${trainer.items.length}`));
    const card = h('div', { class: 'card flash' });
    view.append(h('div', { class: 'trainer' }, top, h('div', { class: 'progress' }, h('i', { style: { width: pct + '%' } })), card));
    document.onkeydown = null;

    if (trainer.mode === 'flash') {
      const reveal = h('div', { style: { display: 'none', width: '100%' } },
        h('div', { class: 'ans' }, item.translation || '—'),
        (item.alts || []).length ? h('div', { class: 'muted small' }, item.alts.slice(0, 2).map((a) => a.pos + ': ' + a.terms.slice(0, 4).join(', ')).join(' · ')) : null,
        contextFor(item, false),
        h('div', { class: 'grades' },
          [['Знову', '10 хв'], ['Важко', ''], ['Добре', ''], ['Легко', '']].map(([t, s], g) => h('button', { class: 'g' + g, onclick: () => grade(item, g) }, t, h('small', {}, `${g + 1}${s ? ' · ' + s : ''}`)))));
      const showBtn = h('button', { class: 'primary', onclick: () => show() }, 'Показати відповідь (Пробіл)');
      const show = () => { reveal.style.display = 'block'; showBtn.remove(); speak(item.word, item.audio); };
      card.append(h('div', { class: 'big' }, item.word, ' ', h('button', { class: 'icon', onclick: () => speak(item.word, item.audio) }, '🔊')), h('div', { class: 'muted' }, item.phonetic || ''), contextFor(item, true), showBtn, reveal);
      document.onkeydown = (e) => {
        if (!trainer.active) return;
        if (e.code === 'Space') { e.preventDefault(); if (reveal.style.display === 'none') show(); }
        if (reveal.style.display !== 'none' && /^Digit[1-4]$/.test(e.code)) grade(item, +e.code.slice(5) - 1);
      };
    } else if (trainer.mode === 'choice') {
      const pool = Object.values(data.words).filter((w) => w.id !== item.id && w.translation && w.translation !== item.translation);
      const opts = shuffle([item, ...shuffle(pool).slice(0, 3)]);
      let answered = false;
      const fb = h('div', { class: 'feedback' });
      const btns = opts.map((o) => h('button', {
        onclick: (e) => {
          if (answered) return;
          answered = true;
          const ok = o.id === item.id;
          e.currentTarget.classList.add(ok ? 'right' : 'wrong');
          btns[opts.indexOf(item)].classList.add('right');
          fb.textContent = ok ? 'Правильно!' : `Ні, «${item.word}» — це «${item.translation}»`;
          fb.className = 'feedback ' + (ok ? 'ok' : 'bad');
          speak(item.word, item.audio);
          setTimeout(() => grade(item, ok ? 2 : 0), ok ? 800 : 1800);
        },
      }, o.translation || '—'));
      card.append(h('div', { class: 'big' }, item.word), h('div', { class: 'muted' }, item.phonetic || ''), contextFor(item, false), h('div', { class: 'choices' }, btns), fb);
      document.onkeydown = (e) => { if (/^Digit[1-4]$/.test(e.code) && btns[+e.code.slice(5) - 1]) btns[+e.code.slice(5) - 1].click(); };
    } else {
      const listen = trainer.mode === 'listen';
      const inp = h('input', { type: 'text', class: 'answer-input', placeholder: 'Введіть англійське слово', autocomplete: 'off', spellcheck: false });
      const fb = h('div', { class: 'feedback' });
      let checked = false;
      const check = () => {
        if (checked) { grade(item, inp.dataset.g ? +inp.dataset.g : 0); return; }
        checked = true;
        const a = inp.value.trim().toLowerCase(), b = item.word.toLowerCase();
        const dist = lev(a, b);
        const g = dist === 0 ? 2 : (dist === 1 && b.length > 4 ? 1 : 0);
        inp.dataset.g = g;
        fb.className = 'feedback ' + (g ? 'ok' : 'bad');
        fb.textContent = g === 2 ? 'Правильно! (Enter — далі)' : g === 1 ? `Майже: «${item.word}» (Enter — далі)` : `Правильно: «${item.word}» (Enter — далі)`;
        speak(item.word, item.audio);
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
      if (listen) {
        card.append(h('button', { class: 'primary', style: { fontSize: '22px', padding: '16px 26px' }, onclick: () => speak(item.word, item.audio) }, '🔊 Прослухати'), h('div', { class: 'muted small' }, 'Підказка: ' + (item.translation || '')));
        setTimeout(() => speak(item.word, item.audio), 300);
      } else {
        card.append(h('div', { class: 'ans' }, item.translation || '—'), contextFor(item, true));
      }
      card.append(inp, h('div', { class: 'row' }, h('button', { onclick: check }, 'Перевірити (Enter)'), h('button', { class: 'icon', onclick: () => { inp.value = item.word.slice(0, Math.ceil(item.word.length / 3)); inp.focus(); } }, '💡 Підказка')), fb);
      setTimeout(() => inp.focus(), 50);
    }
  }

  /* ======================= History ======================= */
  function vHistory() {
    const hs = Object.values(data.history).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    return h('div', {},
      h('h1', {}, 'Історія переглядів'),
      h('p', { class: 'sub' }, 'Відео, які ви дивились із SubtitlesMe. Клікніть, щоб продовжити.'),
      hs.length ? h('div', { class: 'card', style: { padding: '6px 10px' } }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Відео'), h('th', {}, 'Сайт'), h('th', {}, 'Переглянуто'), h('th', {}, 'Слів'), h('th', {}, 'Остання дата'), h('th', {}))),
        h('tbody', {}, hs.map((x) => h('tr', {},
          h('td', {}, h('a', { href: x.url, target: '_blank', rel: 'noopener' }, (x.title || x.url || '').slice(0, 90)), x.duration ? h('div', { class: 'small muted' }, `зупинились на ${SM.fmtTime(x.lastTime)} з ${SM.fmtTime(x.duration)}`) : null),
          h('td', { class: 'muted' }, x.site || ''),
          h('td', {}, fmtDur(x.seconds)),
          h('td', {}, x.words || 0),
          h('td', { class: 'muted' }, fmtDate(x.lastSeen)),
          h('td', {}, h('button', { class: 'icon danger', title: 'Видалити з історії', onclick: async () => { const r = await chrome.storage.local.get('history'); const hh = r.history || {}; delete hh[x.key]; await chrome.storage.local.set({ history: hh }); } }, '🗑')))))))
        : h('div', { class: 'empty' }, 'Тут з’являться відео, коли ви переглянете щось із субтитрами.'),
    );
  }

  /* ======================= Settings ======================= */
  function vSettings() {
    const S = data.settings;
    const save = (patch) => { SM.saveSettings(patch); Object.assign(data.settings, patch); updatePreview(); toast('Збережено'); };
    const sel = (key, opts) => h('select', { onchange: (e) => save({ [key]: e.target.value }) }, opts.map(([v, t]) => h('option', { value: v, selected: S[key] === v }, t)));
    const chk = (key) => h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: !!S[key], onchange: (e) => save({ [key]: e.target.checked }) }), h('span', { class: 'muted small' }, 'увімкнено'));
    const range = (key, min, max, step, fmt) => {
      const lbl = h('span', { class: 'muted small', style: { minWidth: '50px' } }, fmt(S[key]));
      return h('div', { class: 'row' }, h('input', { type: 'range', min, max, step, value: S[key], oninput: (e) => { lbl.textContent = fmt(+e.target.value); data.settings[key] = +e.target.value; updatePreview(); }, onchange: (e) => save({ [key]: +e.target.value }) }), lbl);
    };
    const color = (key) => h('input', { type: 'color', value: S[key], onchange: (e) => save({ [key]: e.target.value }) });

    const pv = h('div', { class: 'preview' });
    function updatePreview() {
      const s = data.settings;
      pv.textContent = '';
      const bg = `rgba(8,8,12,${s.bgOpacity})`;
      pv.append(h('div', { class: 'pv', style: { bottom: s.bottomOffset + '%' } },
        h('div', {}, h('div', { style: { color: s.origColor, fontSize: s.fontSize * 0.8 + 'px', fontWeight: 600, background: bg, filter: s.origDisplay === 'blur' ? 'blur(4px)' : '', display: s.origDisplay === 'hide' ? 'none' : '' } }, 'I ', h('span', { style: { color: s.highlightSaved ? '#7fdcff' : s.origColor, textDecoration: s.highlightSaved ? 'underline dotted' : '' } }, 'reckon'), ' we should leave now.')),
        h('div', {}, h('div', { style: { color: s.transColor, fontSize: s.fontSize * 0.8 * s.transScale + 'px', background: bg, marginTop: '3px', filter: s.transDisplay === 'blur' ? 'blur(4px)' : '', display: s.transDisplay === 'hide' ? 'none' : '' } }, 'Гадаю, нам варто вже йти.'))));
    }
    updatePreview();

    const sitesArea = h('textarea', { rows: 3, style: { width: '100%' }, placeholder: 'example.com — по одному на рядок', value: (S.disabledSites || []).join('\n'), onchange: (e) => save({ disabledSites: e.target.value.split(/\s+/).map((x) => x.trim().replace(/^www\./, '')).filter(Boolean) }) });

    return h('div', {},
      h('h1', {}, 'Налаштування'),
      h('p', { class: 'sub' }, 'Зміни застосовуються одразу на всіх відкритих вкладках.'),
      h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Попередній перегляд'), pv),
      h('h2', {}, 'Мова та поведінка'),
      h('div', { class: 'card form' },
        h('label', {}, 'Розширення'), chk('enabled'),
        h('label', {}, 'Сервіс перекладу'), sel('translateEngine', [['google', 'Google Translate (за замовчуванням)'], ['auto', 'Офлайн-переклад Chrome (якщо увімкнений), інакше Google']]),
        h('div', { class: 'hint', id: 'engineCtl' }),
        h('label', {}, 'Склеювати розірвані речення'), chk('mergeSentences'),
        h('div', { class: 'hint' }, 'Перед переглядом розширення читає всі субтитри, склеює речення, розбиті на кілька реплік, перекладає їх цілими і розкладає переклад назад по репліках. Переклад іде наперед, з поточного місця.'),
        h('label', {}, 'Російські субтитри'), sel('ruMode', [['replace', 'Повністю замінити на українські'], ['english', 'Перекласти на англійську + український переклад знизу']]),
        h('div', { class: 'hint' }, 'У другому режимі російський текст перекладається на англійську (зверху, з інтерактивними словами), а знизу — український переклад.'),
        h('label', {}, 'Українські субтитри сайту замість перекладу'), chk('preferSiteSubs'),
        h('div', { class: 'hint' }, 'Якщо на сайті, крім англійських, є й українські субтитри, нижній рядок береться з них. Якщо українських немає — показується машинний переклад.'),
        h('label', {}, 'Українські субтитри'), sel('ukMode', [['asis', 'Показувати як є'], ['english', 'Додати англійський переклад зверху']]),
        h('label', {}, 'Англійський текст (оригінал)'), sel('origDisplay', [['show', 'Показувати'], ['blur', 'Розмитий (наведіть мишку)'], ['hide', 'Приховати']]),
        h('label', {}, 'Український переклад'), sel('transDisplay', [['show', 'Показувати'], ['blur', 'Розмитий (наведіть мишку)'], ['hide', 'Приховати']]),
        h('label', {}, 'Пауза при наведенні на субтитри'), chk('pauseOnHover'),
        h('label', {}, 'Автопауза після кожної репліки'), chk('autoPause'),
        h('label', {}, 'Тримати останню репліку на екрані'), chk('keepLastLine'),
        h('div', { class: 'hint' }, 'Субтитри не зникають у паузах між репліками — зручно читати повільніше.'),
        h('label', {}, 'Підсвічувати слова зі словника'), chk('highlightSaved'),
        h('label', {}, 'Гарячі клавіші (A, S, D, Q, H, R, E)'), chk('hotkeys'),
        h('label', {}, 'Згорнути панель керування над відео'), chk('toolbarCollapsed'),
        h('div', { class: 'hint' }, 'Замість панелі зі швидкістю, автопаузою тощо показується лише маленька кнопка «SM ▾». Згорнути можна й кнопкою ▴ на самій панелі.'),
        h('label', {}, 'Транскрипт зсуває відео'), chk('panelPush'),
        h('label', {}, 'Ширина транскрипту'), range('panelWidth', 200, 900, 10, (v) => v + ' px'),
        h('div', { class: 'hint' }, 'Також можна тягнути лівий край транскрипту прямо на відео — ширина запам’ятовується.'),
        h('div', { class: 'hint' }, 'Відео стискається вліво, а транскрипт стає поруч, не закриваючи картинку. Якщо плеєр не дозволяє змінити розмір, транскрипт накладається поверх.'),
        h('label', {}, 'Ховати оригінальні субтитри плеєра'), chk('hideNative'),
        h('label', {}, 'Використовувати перехоплені файли субтитрів'), chk('useCaptured'),
        h('div', { class: 'hint' }, 'Якщо плеєр завантажив файл субтитрів (VTT/SRT/TTML), показувати його, навіть коли текст на екрані не знайдено.'),
        h('label', {}, 'Швидкість озвучення'), range('speakRate', 0.5, 1.3, 0.05, (v) => v.toFixed(2) + '×'),
      ),
      h('h2', {}, 'Вигляд субтитрів'),
      h('div', { class: 'card form' },
        h('label', {}, 'Розмір шрифту'), range('fontSize', 14, 48, 1, (v) => v + 'px'),
        h('label', {}, 'Розмір перекладу відносно оригіналу'), range('transScale', 0.6, 1.2, 0.02, (v) => Math.round(v * 100) + '%'),
        h('label', {}, 'Колір оригіналу'), color('origColor'),
        h('label', {}, 'Колір перекладу'), color('transColor'),
        h('label', {}, 'Прозорість фону'), range('bgOpacity', 0, 1, 0.05, (v) => Math.round(v * 100) + '%'),
        h('label', {}, 'Відступ знизу'), range('bottomOffset', 2, 60, 1, (v) => v + '%'),
        h('div', { class: 'hint' }, 'Також можна перетягнути субтитри за ручку ⋮⋮ просто на відео.'),
      ),
      h('h2', {}, 'Сайти, де розширення вимкнене'),
      h('div', { class: 'card' }, sitesArea),
      h('div', { style: { marginTop: '16px' } }, h('button', { class: 'danger', onclick: async () => { if (confirm('Скинути всі налаштування до стандартних?')) { await chrome.storage.local.set({ settings: { ...SM.DEFAULTS } }); await reload(); toast('Налаштування скинуто'); } } }, 'Скинути налаштування')),
    );
  }

  /* ======================= Data ======================= */
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const csvCell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  function exportCsv(kind) {
    let rows;
    if (kind === 'words') {
      rows = [['word', 'translation', 'phonetic', 'status', 'context', 'context_translation', 'source', 'added']];
      for (const w of Object.values(data.words)) { const c = (w.contexts || [])[0] || {}; rows.push([w.word, w.translation, w.phonetic, w.status, c.text, c.trans, c.url, new Date(w.createdAt).toISOString()]); }
    } else {
      rows = [['phrase', 'translation', 'source', 'added']];
      for (const p of Object.values(data.phrases)) rows.push([p.text, p.translation, p.source && p.source.url, new Date(p.createdAt).toISOString()]);
    }
    download(`subtitlesme-${kind}.csv`, '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  }
  function exportAnki() {
    const esc = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ');
    const lines = Object.values(data.words).map((w) => {
      const c = (w.contexts || [])[0] || {};
      const front = `${esc(w.word)}${w.phonetic ? ' <span style="color:#888">' + esc(w.phonetic) + '</span>' : ''}${c.text ? '<br><i>' + esc(c.text) + '</i>' : ''}`;
      const back = `<b>${esc(w.translation)}</b>${(w.alts || []).length ? '<br>' + esc(w.alts.slice(0, 2).map((a) => a.pos + ': ' + a.terms.slice(0, 4).join(', ')).join('; ')) : ''}${c.trans ? '<br><i>' + esc(c.trans) + '</i>' : ''}`;
      return front + '\t' + back + '\tSubtitlesMe';
    });
    download('subtitlesme-anki.txt', '#separator:tab\n#html:true\n#tags column:3\n' + lines.join('\n'), 'text/plain;charset=utf-8');
    toast('Файл для Anki: Файл → Імпорт');
  }

  function vData() {
    const st = SM.computeStats(data);
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
    let merge = true;
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files[0];
      if (!f) return;
      try {
        const json = JSON.parse(await f.text());
        if (!json || typeof json !== 'object' || (!json.words && !json.settings)) throw new Error('bad');
        await send({ type: 'importData', data: json, merge });
        toast('Дані імпортовано');
      } catch (e) { toast('Не вдалося прочитати файл'); }
      fileIn.value = '';
    });
    return h('div', {},
      h('h1', {}, 'Дані та резервні копії'),
      h('p', { class: 'sub' }, 'Усі дані зберігаються локально у вашому браузері. Робіть резервні копії, щоб перенести їх на інший комп’ютер.'),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Експорт'),
          h('p', { class: 'muted small' }, `${st.total} слів, ${st.phrases} фраз, ${st.videos} відео в історії.`),
          h('div', { class: 'row' },
            h('button', { class: 'primary', onclick: async () => { const r = await chrome.storage.local.get(['words', 'phrases', 'history', 'stats', 'settings', 'profile']); download(`subtitlesme-backup-${SM.dayKey(new Date())}.json`, JSON.stringify({ app: 'SubtitlesMe', version: 1, exportedAt: new Date().toISOString(), ...r }, null, 1), 'application/json'); } }, '⬇ Повна копія (JSON)'),
            h('button', { onclick: () => exportCsv('words') }, '⬇ Слова CSV'),
            h('button', { onclick: () => exportAnki() }, '⬇ Anki'))),
        h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Імпорт'),
          h('p', { class: 'muted small' }, 'Відновлення з JSON-копії SubtitlesMe.'),
          h('div', { class: 'row' },
            h('button', { onclick: () => { merge = true; fileIn.click(); } }, '⬆ Об’єднати з поточними'),
            h('button', { class: 'danger', onclick: () => { if (confirm('Поточні дані буде замінено даними з файлу. Продовжити?')) { merge = false; fileIn.click(); } } }, '⬆ Замінити')),
          fileIn),
        h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, 'Очищення'),
          h('div', { class: 'row' },
            h('button', { onclick: async () => { await send({ type: 'clearData', what: 'cache' }); toast('Кеш перекладів очищено'); } }, 'Очистити кеш перекладів'),
            h('button', { class: 'danger', onclick: async () => { if (confirm('Очистити історію переглядів?')) { await send({ type: 'clearData', what: 'history' }); toast('Історію очищено'); } } }, 'Очистити історію'),
            h('button', { class: 'danger', onclick: async () => { if (confirm('Видалити ВСІ дані: словник, фрази, статистику, налаштування? Цю дію не можна скасувати.')) { await send({ type: 'clearData', what: 'all' }); toast('Усі дані видалено'); } } }, 'Видалити все'))),
      ));
  }

  /* ======================= Welcome / guide ======================= */
  function vWelcome() {
    return h('div', {},
      h('h1', {}, 'Ласкаво просимо до SubtitlesMe 🎬'),
      h('p', { class: 'sub' }, 'Вивчайте англійську з улюбленими відео: подвійні субтитри, словник і тренування.'),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '1. Увімкніть субтитри'),
          h('ol', { class: 'steps muted' },
            h('li', {}, 'Відкрийте відео на YouTube, Netflix, Coursera, Udemy, Vimeo чи будь-якому сайті з плеєром.'),
            h('li', {}, 'Увімкніть у плеєрі англійські субтитри (кнопка CC).'),
            h('li', {}, 'SubtitlesMe покаже англійський текст зверху, а український переклад — знизу.'),
            h('li', {}, 'Російські субтитри автоматично замінюються українськими (режим змінюється в налаштуваннях).'))),
        h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '2. Вивчайте слова'),
          h('ol', { class: 'steps muted' },
            h('li', {}, 'Наведіть мишку на субтитри — відео стане на паузу.'),
            h('li', {}, 'Наведіть на слово — побачите переклад, транскрипцію, значення.'),
            h('li', {}, 'Натисніть «★ Додати в словник» — слово збережеться разом із реченням і посиланням на момент у відео.'),
            h('li', {}, 'Кнопка ★ біля субтитрів (або клавіша E) зберігає цілу фразу.'))),
        h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '3. Гарячі клавіші'),
          h('table', {}, h('tbody', {}, [['A', 'попередня репліка'], ['S', 'повторити репліку'], ['D', 'наступна репліка'], ['Q', 'автопауза після кожної репліки'], ['H', 'переклад: показати / розмити / сховати'], ['R', 'транскрипт усього відео'], ['E', 'зберегти фразу']].map(([k, t]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', { class: 'muted' }, t)))))),
        h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '4. Повторюйте'),
          h('p', { class: 'muted' }, 'Розділ «Тренування» щодня підбирає слова для повторення за методом інтервальних повторень. 5–10 хвилин на день достатньо, щоб слова перейшли в довготривалу пам’ять.'),
          h('button', { class: 'primary', onclick: () => go('train') }, 'Перейти до тренування'))),
    );
  }

  /* ======================= router ======================= */
  const VIEWS = { overview: vOverview, dictionary: vDictionary, phrases: vPhrases, train: vTrain, history: vHistory, settings: vSettings, data: vData, welcome: vWelcome };
  function render() {
    const v = (location.hash.slice(1) || 'overview');
    const name = VIEWS[v] ? v : 'overview';
    if (name !== current) { trainer.active = false; document.onkeydown = null; }
    current = name;
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.v === name));
    const scroll = window.scrollY;
    view.textContent = '';
    view.append(VIEWS[name]());
    const ec = document.getElementById('engineCtl');
    if (ec) SM.builtin.mountControl(ec, false);
    if (name === current) window.scrollTo(0, scroll);
  }
  function go(name, force) {
    if (location.hash !== '#' + name) location.hash = name;
    else if (force) { current = ''; render(); }
  }
  window.addEventListener('hashchange', () => { current = ''; window.scrollTo(0, 0); render(); });
  updateNav();
  render();
})();
