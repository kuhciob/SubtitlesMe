/* SubtitlesMe — test scenarios for a generic HTML5 player. */
(() => {
  const EN = [
    [1, 4, "Hi there! Welcome to the test video."],
    [4.5, 8, "I reckon we should leave before it gets dark."],
    [8.5, 12, "She's been looking for her keys all morning."],
    [12.5, 16, "Could you give me a hand with these boxes?"],
    [16.5, 20, "It's raining cats and dogs outside."],
    [20.5, 24, "Don't worry, everything is going to be fine."],
    [24.5, 28, "We ran out of milk, so I went to the store."],
    [28.5, 32, "He finally figured out how to fix the engine."],
    [32.5, 36, "Let's grab a coffee and talk about it."],
    [36.5, 40, "That was the best movie I've ever seen!"],
  ];
  const RU = [
    [1, 4, "Привет! Добро пожаловать в тестовое видео."],
    [4.5, 8, "Думаю, нам стоит уйти, пока не стемнело."],
    [8.5, 12, "Она всё утро ищет свои ключи."],
    [12.5, 16, "Ты не мог бы помочь мне с этими коробками?"],
    [16.5, 20, "На улице льёт как из ведра."],
    [20.5, 24, "Не волнуйся, всё будет хорошо."],
    [24.5, 28, "У нас закончилось молоко, поэтому я сходил в магазин."],
    [28.5, 32, "Он наконец понял, как починить двигатель."],
    [32.5, 36, "Давай выпьем кофе и поговорим об этом."],
    [36.5, 40, "Это был лучший фильм, который я когда-либо видел!"],
  ];

  const UK = [
    [1, 4, "Привіт! Ласкаво просимо до тестового відео."],
    [4.5, 8, "Гадаю, нам варто піти, поки не стемніло."],
    [8.5, 12, "Вона весь ранок шукає свої ключі."],
    [12.5, 16, "Допоможеш мені з цими коробками?"],
    [16.5, 20, "Надворі ллє як з відра."],
    [20.5, 24, "Не хвилюйся, усе буде добре."],
    [24.5, 28, "У нас скінчилося молоко, тож я сходив у магазин."],
    [28.5, 32, "Він нарешті зрозумів, як полагодити двигун."],
    [32.5, 36, "Ходімо вип'ємо кави й поговоримо про це."],
    [36.5, 40, "Це був найкращий фільм, який я бачив!"],
  ];
  const q = new URLSearchParams(location.search);
  const withUk = q.get('uk') === '1';
  const mode = q.get('mode') || 'track';
  const lang = q.get('lang') || 'en';
  // sentences split across several cues (to test sentence merging)
  const SPLIT = [
    [1, 3, "I've been thinking that"],
    [3, 5, "maybe we should move"],
    [5, 7.5, "to a bigger city."],
    [8, 10, "What do you think?"],
    [10.5, 12.5, "Well,"],
    [12.5, 15, "I'm not sure yet."],
  ];
  const lines = q.get('split') === '1' ? SPLIT : lang === 'ru' ? RU : EN;
  document.querySelectorAll('[data-mode]').forEach((a) => {
    const u = new URL(location.href);
    u.searchParams.set('mode', a.dataset.mode);
    u.searchParams.set('lang', a.dataset.lang);
    if (a.dataset.uk) u.searchParams.set('uk', '1'); else u.searchParams.delete('uk');
    a.href = u.toString();
    if (a.dataset.mode === mode && a.dataset.lang === lang && !!a.dataset.uk === withUk) a.classList.add('cur');
  });
  document.getElementById('info').textContent = `Сценарій: ${mode} · мова субтитрів: ${lang.toUpperCase()}${withUk ? ' + українські субтитри сайту' : ''}`;

  const video = document.getElementById('video');

  // Use a real sample video; fall back to an animated canvas if the network is unavailable.
  const SAMPLE = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
  function canvasFallback() {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 360;
    const g = c.getContext('2d');
    const t0 = performance.now();
    (function draw() {
      const t = (performance.now() - t0) / 1000;
      g.fillStyle = `hsl(${(t * 20) % 360},45%,25%)`;
      g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#fff'; g.font = '28px sans-serif';
      g.fillText('SubtitlesMe test ' + t.toFixed(1) + 's', 40, 60);
      requestAnimationFrame(draw);
    })();
    video.srcObject = c.captureStream(30);
    video.play().catch(() => {});
  }
  if (q.get('canvas') === '1') canvasFallback();
  else { video.src = SAMPLE; video.addEventListener('error', canvasFallback, { once: true }); }

  const vtt = 'WEBVTT\n\n' + lines.map(([s, e, t], i) => `${i + 1}\n${fmt(s)} --> ${fmt(e)}\n${t}\n`).join('\n');
  function fmt(s) { const m = Math.floor(s / 60), x = (s % 60).toFixed(3).padStart(6, '0'); return `00:${String(m).padStart(2, '0')}:${x}`; }

  if (q.get('fsbtn')) {
    // player's own fullscreen button (fullscreens the player box, like video.js)
    const fb = document.createElement('button');
    fb.id = 'fsbtn'; fb.textContent = '⛶ FS';
    fb.style.cssText = 'position:absolute;right:8px;bottom:8px;z-index:3;font-size:18px';
    fb.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.getElementById('player').requestFullscreen());
    document.getElementById('player').style.position = 'relative';
    document.getElementById('player').appendChild(fb);
  }
  if (q.get('ctl')) {
    // player controls. ctl=box: inside a .video-js box forced to 100% width in "fullscreen" (video.js);
    // ctl=flat: siblings of the video, laid out against the fullscreen element itself
    const pl = document.getElementById('player');
    let into = pl;
    if (q.get('ctl') === 'box') {
      into = document.createElement('div');
      into.className = 'video-js vjs-fullscreen';
      const st = document.createElement('style');
      st.textContent = '.video-js{position:relative;width:100%;height:100%}.video-js.vjs-fullscreen:not(.vjs-ios-native-fs){width:100%!important;height:100%!important}';
      document.head.appendChild(st);
      pl.appendChild(into); into.appendChild(video);
    }
    video.controls = false;
    const add = (id, css, text, to) => { const d = document.createElement('div'); d.id = id; d.style.cssText = css; d.textContent = text || ''; (to || into).appendChild(d); return d; };
    const bar = add('c-bar', 'position:absolute;left:0;right:0;bottom:0;height:44px;padding:0 10px;background:rgba(0,0,0,.7);display:flex;align-items:center;gap:10px;color:#fff');
    add('c-play', 'flex:none', '\u25b6', bar);
    add('c-seek', 'flex:1;height:6px;background:#e33', '', bar);
    add('c-res', 'flex:none', '1080p', bar);
    add('c-fs', 'flex:none', '\u26f6', bar);
    add('c-icon', 'position:absolute;right:12px;top:12px;color:#fff;background:#555;padding:6px', '\u2699', pl);
    const menu = add('c-menu', 'position:absolute;right:12px;bottom:50px;width:150px;height:120px;background:#333;color:#fff;display:none', '1080p / 720p', pl);
    window.__menu = (on) => { menu.style.display = on ? 'block' : 'none'; };
  }
  if (q.get('twin')) {
    // a second same-size <video> without media (preview / ad slot), like some players keep
    const tw = document.createElement('video');
    tw.muted = true;
    tw.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:.01';
    document.getElementById('player').style.position = 'relative';
    document.getElementById('player').appendChild(tw);
    if (q.get('twin') === 'ad') {
      // looping VAST ad video, playing, visible, same size (stays full width when the main one is squeezed)
      tw.className = 'v-player__video v-player__video-vast';
      tw.loop = true;
      tw.style.opacity = '1'; tw.style.zIndex = '0';
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36;
      const g = cv.getContext('2d'); let n = 0;
      setInterval(() => { g.fillStyle = n++ % 2 ? '#422' : '#224'; g.fillRect(0, 0, 64, 36); }, 500);
      tw.srcObject = cv.captureStream(2);
      tw.play().catch(() => {});
    }
    if (q.get('twin') === 'live') {
      // loaded but paused (preview / next episode): readyState >= 2, currentTime 0
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36;
      const g = cv.getContext('2d'); g.fillStyle = '#333'; g.fillRect(0, 0, 64, 36);
      tw.srcObject = cv.captureStream(1);
    }
  }

  if (mode === 'track') {
    // native text track, like many HTML5 players
    const tr = video.addTextTrack('subtitles', lang === 'ru' ? 'Русский' : 'English', lang);
    for (const [s, e, t] of lines) tr.addCue(new VTTCue(s, e, t));
    if (withUk) {
      const uk = video.addTextTrack('subtitles', 'Українська', 'uk');
      for (const [s, e, t] of UK) uk.addCue(new VTTCue(s, e, t));
      uk.mode = 'disabled';
    }
    tr.mode = 'showing';
    if (q.get('cards')) {
      // video.js "SubtitleCards"-like: the player draws active cues as its own DOM, whatever the track mode
      const box = document.createElement('div');
      box.className = q.get('cards') === '1' ? 'vjs-subs-cards' : q.get('cards');
      box.style.cssText = 'position:absolute;left:0;right:0;bottom:20%;text-align:center;color:#ff8;font-size:24px;pointer-events:none';
      document.getElementById('player').appendChild(box);
      tr.addEventListener('cuechange', () => {
        box.textContent = '';
        for (const c of tr.activeCues || []) { const d = document.createElement('div'); d.className = 'card'; const l = document.createElement('div'); l.textContent = c.text; d.appendChild(l); box.appendChild(d); }
      });
    }
  } else if (mode === 'dom') {
    // custom player that renders its own caption element
    const box = document.createElement('div');
    box.className = 'my-player__subtitle-text';
    document.getElementById('player').appendChild(box);
    const upd = () => {
      const t = video.currentTime;
      const l = lines.find(([s, e]) => t >= s && t < e);
      const txt = l ? l[2] : '';
      if (box.textContent !== txt) box.textContent = txt;
    };
    video.addEventListener('timeupdate', upd);
    setInterval(upd, 100);
  } else if (mode === 'vjs') {
    // video.js with emulated text tracks (desktop Chrome): XHR-loads the VTT, renders cues itself,
    // line breaks as <br>; some cues are two lines long
    const two = lines.map(([s, e, t], i) => [s, e, i % 2 ? t.replace(/, | (?=\S+ \S+[.!?]$)/, (m) => m.trim() + '\n') : t]);
    const vt = 'WEBVTT\n\n' + two.map(([s, e, t]) => `${fmt(s).slice(3)} --> ${fmt(e).slice(3)}\n${t}\n`).join('\n');
    const disp = document.createElement('div');
    disp.className = 'vjs-text-track-display';
    disp.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    const inner = document.createElement('div');
    inner.style.cssText = 'position:absolute;left:0;right:0;bottom:6%;text-align:center';
    disp.appendChild(inner);
    document.getElementById('player').appendChild(disp);
    const x = new XMLHttpRequest();
    x.open('GET', 'data:text/vtt;charset=utf-8,' + encodeURIComponent(vt));
    x.onload = () => {
      let shown = '';
      setInterval(() => {
        const t = video.currentTime;
        const act = two.filter(([s, e]) => t >= s && t < e);
        const key = act.map((l) => l[2]).join('|');
        if (key === shown) return;
        shown = key;
        inner.textContent = '';
        for (const [, , txt] of act) {
          const cue = document.createElement('div');
          cue.className = 'vjs-text-track-cue';
          cue.style.cssText = 'color:#fff;font-size:22px;background:rgba(0,0,0,.8);display:inline-block';
          const d = document.createElement('div');
          txt.split('\n').forEach((ln, k) => { if (k) d.appendChild(document.createElement('br')); d.appendChild(document.createTextNode(ln)); });
          cue.appendChild(d); inner.appendChild(cue);
        }
      }, 100);
    };
    x.send();
  } else if (mode === 'net') {
    // player downloads a subtitle file via fetch (captured by the page-world hook) and draws it itself
    const box = document.createElement('div');
    box.className = 'xx-text';
    document.getElementById('player').appendChild(box);
    const ukVtt = 'WEBVTT\n\n' + UK.map(([s, e, t], i) => `${i + 1}\n${fmt(s)} --> ${fmt(e)}\n${t}\n`).join('\n');
    const pre = withUk ? fetch('data:text/vtt;charset=utf-8,' + encodeURIComponent(ukVtt)).then((r) => r.text()) : Promise.resolve();
    pre.then(() => fetch('data:text/vtt;charset=utf-8,' + encodeURIComponent(vtt))).then((r) => r.text()).then(() => {
      setInterval(() => {
        const t = video.currentTime;
        const l = lines.find(([s, e]) => t >= s && t < e);
        const txt = l ? l[2] : '';
        if (box.textContent !== txt) box.textContent = txt;
      }, 100);
    });
  }
})();
