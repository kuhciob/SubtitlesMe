/* SubtitlesMe — popup */
(async () => {
  const SM = globalThis.SM;
  const $ = (id) => document.getElementById(id);
  await SM.ready;
  const data = await SM.loadAll();
  const S = data.settings;

  SM.builtin.mountControl(document.getElementById('engineBox'), true);

  // stats
  const st = SM.computeStats(data);
  $('stWords').textContent = st.total;
  $('stDue').textContent = st.due;
  $('stStreak').textContent = st.streak;
  $('stToday').textContent = st.todayMinutes;
  if (st.due) $('train').textContent = `🧠 Тренування (${st.due} на повтор)`;

  // settings controls
  const bindCheck = (id) => { $(id).checked = !!S[id]; $(id).addEventListener('change', () => SM.saveSettings({ [id]: $(id).checked })); };
  const bindSelect = (id) => { $(id).value = S[id]; $(id).addEventListener('change', () => SM.saveSettings({ [id]: $(id).value })); };
  ['enabled', 'pauseOnHover', 'autoPause'].forEach(bindCheck);
  ['ruMode', 'transDisplay'].forEach(bindSelect);
  $('fontSize').value = S.fontSize;
  $('fsVal').textContent = S.fontSize + 'px';
  $('fontSize').addEventListener('input', () => { $('fsVal').textContent = $('fontSize').value + 'px'; });
  $('fontSize').addEventListener('change', () => SM.saveSettings({ fontSize: +$('fontSize').value }));

  // current tab
  let tab = null;
  try { [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); } catch (e) { /* ignore */ }
  let host = '';
  try { host = new URL(tab.url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
  if (host && /^https?:/.test(tab.url)) {
    $('siteLabel').textContent = 'Працювати на ' + host;
    $('siteOn').checked = !(S.disabledSites || []).includes(host);
    $('siteOn').addEventListener('change', async () => {
      const cur = (await SM.loadAll()).settings.disabledSites || [];
      const list = $('siteOn').checked ? cur.filter((h) => h !== host) : [...new Set([...cur, host])];
      SM.saveSettings({ disabledSites: list });
    });
  } else {
    $('siteOn').closest('.row').style.display = 'none';
  }

  const setStatus = (cls, text, sub) => { $('statusDot').className = 'dot ' + cls; $('statusText').textContent = text; $('statusSub').textContent = sub || ''; };
  if (!tab || !/^https?:|^file:/.test(tab.url || '')) setStatus('', 'Відкрийте сторінку з відео', 'Розширення працює на звичайних веб-сторінках.');
  else if (!S.enabled) setStatus('warn', 'Розширення вимкнене', 'Увімкніть перемикач угорі.');
  else {
    chrome.tabs.sendMessage(tab.id, { type: 'status' }, (r) => {
      void chrome.runtime.lastError;
      if (r && r.mode) {
        const names = { en: 'англійські', ru: 'російські', uk: 'українські' };
        const src = { tt: 'доріжка плеєра', net: 'перехоплений файл', dom: 'текст на екрані' }[r.mode];
        setStatus('ok', 'Субтитри знайдено: ' + (names[r.lang] || (r.lang || '…').toUpperCase()), `${r.cues} реплік · джерело: ${src}` + (r.siteUk ? ' · український текст із сайту' : ''));
      } else {
        setStatus('warn', 'Субтитрів поки не знайдено', 'Увімкніть субтитри (CC) у плеєрі та запустіть відео. Якщо ви ховали панель ✕ — натисніть кнопку нижче.');
        $('unhide').classList.remove('hidden');
      }
    });
  }
  $('unhide').addEventListener('click', () => { if (tab) chrome.tabs.sendMessage(tab.id, { type: 'unhide' }, () => void chrome.runtime.lastError); window.close(); });

  $('dash').addEventListener('click', () => { chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html#overview') }); window.close(); });
  $('train').addEventListener('click', () => { chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html#train') }); window.close(); });
})();
