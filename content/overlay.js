/* SubtitlesMe — overlay UI rendered in a closed shadow root above the video. */
(() => {
  const SM = globalThis.SM;
  if (SM.__overlay) return;
  SM.__overlay = true;

  const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.frame{position:absolute;inset:0;pointer-events:none;font-family:"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
.box{position:absolute;left:50%;transform:translateX(-50%);max-width:94%;width:max-content;text-align:center;pointer-events:auto;display:flex;flex-direction:column;align-items:center;gap:.12em;cursor:default}
.box.empty{display:none}
.line{padding:.06em .42em;border-radius:.22em;line-height:1.32;white-space:pre-line;text-shadow:0 0 3px rgba(0,0,0,.95),0 1px 2px #000;max-width:100%}
.line:empty{display:none}
.orig{color:var(--oc);font-size:var(--fs);font-weight:600}
.trans{color:var(--tc);font-size:calc(var(--fs) * var(--ts));font-weight:500}
.trans.main{color:var(--oc);font-size:var(--fs);font-weight:600}
.bg .line{background:rgba(8,8,12,var(--bg))}
.w{cursor:pointer;border-radius:.18em;padding:0 .02em;transition:background .12s}
.w:hover,.w.active{background:rgba(255,255,255,.28)}
.hl .w.st-new,.hl .w.st-learning{color:#7fdcff;text-decoration:underline dotted 2px;text-underline-offset:.2em}
.hl .w.st-known{color:#a8e6a1}
.blur{filter:blur(.35em);transition:filter .15s}
.blur:hover{filter:none}
.hide{display:none!important}
.pending{opacity:.45}
.grip{position:absolute;left:-26px;top:50%;transform:translateY(-50%);width:20px;height:34px;border-radius:6px;background:rgba(20,22,30,.75);color:#bbb;font-size:13px;display:flex;align-items:center;justify-content:center;cursor:ns-resize;opacity:0;transition:opacity .15s;user-select:none}
.side{position:absolute;right:-30px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:3px;opacity:0;transition:opacity .15s}
.box:hover .grip,.box:hover .side{opacity:1}
.side button,.toolbar button,.tip button{all:unset;cursor:pointer;font:500 13px/1 "Segoe UI",Roboto,Arial,sans-serif;color:#e9ecf3;background:rgba(255,255,255,.08);border-radius:7px;padding:6px 8px;text-align:center;white-space:nowrap}
.side button{background:rgba(20,22,30,.8);padding:5px 6px;font-size:12px}
.side button:hover,.toolbar button:hover,.tip button:hover{background:rgba(255,255,255,.22)}
.toolbar{position:absolute;top:10px;right:10px;display:flex;gap:4px;align-items:center;background:rgba(18,20,28,.86);padding:5px;border-radius:11px;pointer-events:auto;opacity:0;transform:translateY(-4px);transition:opacity .2s,transform .2s;box-shadow:0 4px 18px rgba(0,0,0,.35)}
.line.trans.mt::before{content:'≈ ';opacity:.6}
.toolbar.show,.toolbar:hover{opacity:1;transform:none}
.toolbar .on{background:#3b82f6;color:#fff}
.toolbar .brand{font:700 12px/1 "Segoe UI",Arial,sans-serif;color:#9ecbff;padding:0 6px 0 4px;letter-spacing:.3px}
.toolbar .info{font:500 11px/1 "Segoe UI",Arial,sans-serif;color:#9aa3b5;padding:0 4px;white-space:nowrap}
.tip{position:absolute;width:320px;max-width:90%;background:#161922;color:#e9ecf3;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px 14px;pointer-events:auto;box-shadow:0 10px 30px rgba(0,0,0,.5);font:14px/1.4 "Segoe UI",Roboto,Arial,sans-serif;z-index:5;text-align:left}
.tip .hd{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.tip .word{font-size:20px;font-weight:700;color:#fff}
.tip .ph{color:#9aa3b5;font-size:13px}
.tip .tr{font-size:17px;color:#ffd54a;margin:6px 0 4px;font-weight:600}
.tip .alts{font-size:13px;color:#cfd5e2;margin:4px 0}
.tip .alts b{color:#8fa1c7;font-weight:500;margin-right:4px}
.tip .def{font-size:12.5px;color:#aab3c5;margin-top:6px;border-top:1px solid rgba(255,255,255,.08);padding-top:6px}
.tip .def i{color:#7f8aa3}
.tip .acts{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap}
.tip .acts .primary{background:#3b82f6;color:#fff}
.tip .acts .done{background:#16a34a;color:#fff}
.tip a{color:#8ab4ff;font-size:12px;text-decoration:none;align-self:center;margin-left:auto}
.tip .x{position:absolute;top:6px;right:8px;padding:2px 6px;background:none;color:#8a93a6;font-size:16px}
.panel{position:absolute;top:0;right:0;bottom:0;width:var(--pw);min-height:120px;background:rgba(14,16,23,.95);color:#e5e8ef;pointer-events:auto;display:flex;flex-direction:column;font:14px/1.4 "Segoe UI",Roboto,Arial,sans-serif;border-left:1px solid rgba(255,255,255,.08)}
.panel .ph{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.08);font-weight:600}
.panel .ph span{flex:1}
.panel .list{flex:1;overflow:auto;padding:6px 0;overscroll-behavior:contain}
.panel .it{padding:7px 12px;cursor:pointer;border-left:3px solid transparent}
.panel .it:hover{background:rgba(255,255,255,.05)}
.panel .it.cur{background:rgba(59,130,246,.16);border-left-color:#3b82f6}
.panel .t{color:#6f7a90;font-size:11px;margin-right:6px}
.panel .o{color:#fff}
.panel .u{color:#ffd54a;font-size:13px;margin-top:2px}
.withpanel .box{left:calc((100% - var(--ext)) / 2);max-width:calc((100% - var(--ext)) * .94)}
.withpanel .toast{left:calc((100% - var(--ext)) / 2)}
.withpanel .toolbar,.withpanel .mini{right:calc(var(--ext) + 10px)}
.panel .rz{position:absolute;left:-4px;top:0;bottom:0;width:8px;cursor:ew-resize;z-index:2}
.panel .rz:hover,.panel .rz.on{background:rgba(59,130,246,.55)}
.panel .pw{font-weight:400;color:#7f8aa3;font-size:11px}
.dock{position:fixed;top:0;right:0;bottom:0;width:var(--pw);pointer-events:none;font-family:"Segoe UI",Roboto,Arial,sans-serif}
.dock .panel{background:#0f1117;border-left:1px solid rgba(255,255,255,.1);box-shadow:-6px 0 24px rgba(0,0,0,.35)}
.dock .panel .it{padding:9px 14px;border-bottom:1px solid rgba(255,255,255,.05)}
.dock .panel .o{font-size:14.5px}
.toolbar.collapsed{display:none}
.mini{position:absolute;top:10px;right:10px;display:none;align-items:center;gap:6px;background:rgba(18,20,28,.86);color:#9ecbff;font:700 12px/1 "Segoe UI",Arial,sans-serif;padding:7px 10px;border-radius:16px;pointer-events:auto;cursor:pointer;opacity:0;transition:opacity .2s;box-shadow:0 4px 18px rgba(0,0,0,.35);user-select:none}
.mini.on{display:flex}
.mini.show,.mini:hover{opacity:1}
.mini:hover{background:rgba(40,44,58,.95)}
.toast{position:absolute;left:50%;top:16%;transform:translateX(-50%);background:rgba(18,20,28,.92);color:#fff;padding:8px 14px;border-radius:9px;font:500 14px/1.3 "Segoe UI",Arial,sans-serif;opacity:0;transition:opacity .2s;pointer-events:none;white-space:nowrap}
.toast.show{opacity:1}
`;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(label, title, onClick) {
    const b = el('button', '', label);
    b.title = title;
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(e); });
    return b;
  }

  class Overlay {
    constructor(video, h) {
      this.video = video;
      this.h = h;
      this.host = document.createElement('subtitlesme-overlay');
      this.host.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;display:block;contain:layout;';
      this.root = this.host.attachShadow({ mode: 'closed' });
      const style = el('style');
      style.textContent = CSS;
      this.root.appendChild(style);

      this.frame = el('div', 'frame');
      this.root.appendChild(this.frame);

      // subtitle box
      this.box = el('div', 'box empty bg');
      this.orig = el('div', 'line orig');
      this.trans = el('div', 'line trans');
      this.grip = el('div', 'grip', '⋮⋮');
      this.grip.title = 'Перетягніть, щоб змінити висоту субтитрів';
      this.side = el('div', 'side');
      this.side.append(
        btn('★', 'Зберегти фразу (E)', () => h.onSavePhrase()),
        btn('🔊', 'Озвучити рядок', () => h.onSpeakLine()),
        btn('⧉', 'Копіювати рядок', () => h.onCopyLine()),
      );
      this.box.append(this.orig, this.trans, this.grip, this.side);
      this.frame.appendChild(this.box);

      // toolbar
      this.toolbar = el('div', 'toolbar');
      this.info = el('span', 'info', '');
      this.bAuto = btn('⏸ Авто', 'Автопауза після кожної репліки (Q)', () => h.onToggleAutoPause());
      this.bTrans = btn('👁 UA', 'Переклад: показати / розмити / сховати (H)', () => h.onCycleTrans());
      this.bSrc = btn('UA: переклад', 'Звідки береться українська: субтитри сайту чи переклад', () => h.onToggleSiteSubs());
      this.bSpeed = btn('1×', 'Швидкість відтворення', () => h.onSpeed());
      this.toolbar.append(
        el('span', 'brand', 'SubtitlesMe'), this.info,
        btn('⏮', 'Попередня репліка (A)', () => h.onPrev()),
        btn('↻', 'Повторити репліку (S)', () => h.onRepeat()),
        btn('⏭', 'Наступна репліка (D)', () => h.onNext()),
        this.bAuto, this.bTrans, this.bSrc, this.bSpeed,
        btn('☰', 'Транскрипт (R)', () => h.onTogglePanel()),
        btn('📚', 'Особистий кабінет', () => h.onOpenDashboard()),
        btn('✕', 'Сховати SubtitlesMe для цього відео', () => h.onHide()),
        btn('▴', 'Згорнути панель (розгорнути — кнопка «SM»)', () => SM.saveSettings({ toolbarCollapsed: true })),
      );
      this.frame.appendChild(this.toolbar);
      this.mini = el('div', 'mini', 'SM ▾');
      this.mini.title = 'SubtitlesMe: розгорнути панель керування';
      this.mini.addEventListener('click', (e) => { e.stopPropagation(); SM.saveSettings({ toolbarCollapsed: false }); });
      this.frame.appendChild(this.mini);

      this.tip = el('div', 'tip hide');
      this.frame.appendChild(this.tip);
      this.panel = null;
      this.toastEl = el('div', 'toast');
      this.frame.appendChild(this.toastEl);

      this.bindEvents();
      this.applySettings();
      this.mount();
    }

    /* ---------- mounting & geometry ---------- */
    mount() {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      const parent = fs && fs !== this.video ? fs : document.documentElement;
      if (this.host.parentNode !== parent) parent.appendChild(this.host);
      if (this.panel && this.wantDock() !== !!this.docked) { this.applyPanelWidth(this.pw); return; }
      this.position();
    }

    position() {
      if (!this.host.isConnected) this.mount();
      if (this.panel && !this._dragging && !this._relayout) {
        // window resized or fullscreen toggled: the panel and squeeze were sized for the old layout
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        const key = innerWidth + 'x' + innerHeight + (fs ? '|fs' : '');
        if (this._layoutKey && key !== this._layoutKey) {
          this._layoutKey = key;
          this._relayout = true;
          try { this.applyPanelWidth(this.pwSetting || this.pw); } finally { this._relayout = false; }
          return;
        }
        this._layoutKey = key;
      }
      const r = this.video.getBoundingClientRect();
      const visible = r.width > 120 && r.height > 70 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
      if (!visible) { this.host.style.display = 'none'; return; }
      this.host.style.display = 'block';
      const s = this.host.style;
      let ext = 0;
      if (this.panel && !this.docked) {
        if (this.squeeze) {
          const anchor = this.sqBox && this.sqBox.isConnected ? this.sqBox.getBoundingClientRect() : r;
          ext = Math.max(this.pw, Math.round(anchor.right + this.pw - r.right));
        } else ext = this.pw;
        this.frame.style.setProperty('--ext', ext + 'px');
      }
      s.left = r.left + 'px'; s.top = r.top + 'px'; s.width = (r.width + (this.squeeze && !this.docked ? ext : 0)) + 'px'; s.height = r.height + 'px';
      // menus and controls appear later: keep them out from under the transcript
      if (this.squeeze && !this.docked && performance.now() - (this._fitT || 0) > 350) this.fitControls();
      const scale = Math.max(0.6, Math.min(1.7, r.height / 640));
      const fsz = Math.round(SM.settings.fontSize * scale);
      if (fsz !== this._fs) { this._fs = fsz; this.frame.style.setProperty('--fs', fsz + 'px'); }
      this.rect = r;
    }

    applySettings() {
      const S = SM.settings;
      const st = this.frame.style;
      st.setProperty('--oc', S.origColor);
      st.setProperty('--tc', S.transColor);
      st.setProperty('--bg', String(S.bgOpacity));
      st.setProperty('--ts', String(S.transScale));
      this._fs = 0;
      this.box.style.bottom = S.bottomOffset + '%';
      this.box.classList.toggle('bg', S.bgOpacity > 0);
      this.box.classList.toggle('hl', !!S.highlightSaved);
      this.toolbar.classList.toggle('collapsed', !!S.toolbarCollapsed);
      if (this.panel && !this._dragging && (S.panelWidth !== this.pwSetting || !!S.panelPush !== !!this.squeeze)) { this.pwSetting = S.panelWidth; this.applyPanelWidth(S.panelWidth); }
      this.mini.classList.toggle('on', !!S.toolbarCollapsed);
      this.position();
      this.render(this.state);
    }

    setToolbar({ autoPause, transDisplay, speed, info, ukSrc }) {
      this.bSrc.style.display = ukSrc ? '' : 'none';
      this.bSrc.textContent = ukSrc === 'site' ? 'UA: субтитри' : 'UA: переклад';
      this.bSrc.classList.toggle('on', ukSrc === 'site');
      this.bAuto.classList.toggle('on', !!autoPause);
      this.bTrans.textContent = transDisplay === 'show' ? '👁 UA' : transDisplay === 'blur' ? '◌ UA' : '⊘ UA';
      this.bSpeed.textContent = (speed || 1) + '×';
      if (info != null) this.info.textContent = info;
    }

    showToolbar() {
      this.toolbar.classList.add('show');
      this.mini.classList.add('show');
      clearTimeout(this._tbT);
      this._tbT = setTimeout(() => { this.toolbar.classList.remove('show'); this.mini.classList.remove('show'); }, 2600);
    }

    toast(msg) {
      this.toastEl.textContent = msg;
      this.toastEl.classList.add('show');
      clearTimeout(this._toT);
      this._toT = setTimeout(() => this.toastEl.classList.remove('show'), 1600);
    }

    /* ---------- events ---------- */
    bindEvents() {
      // keep clicks inside our UI from reaching the site's player
      for (const t of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'wheel', 'contextmenu']) {
        this.host.addEventListener(t, (e) => e.stopPropagation(), { passive: t === 'wheel' || t.startsWith('touch') });
      }
      this.box.addEventListener('mouseenter', () => this.h.onBoxEnter());
      this.box.addEventListener('mouseleave', () => this.h.onBoxLeave());
      this.orig.addEventListener('mouseover', (e) => {
        const w = e.target.closest && e.target.closest('.w');
        if (!w) return;
        clearTimeout(this._hovT);
        this._hovT = setTimeout(() => this.h.onWordHover(w, w.dataset.w), 260);
      });
      this.orig.addEventListener('mouseout', (e) => {
        const w = e.target.closest && e.target.closest('.w');
        if (w) clearTimeout(this._hovT);
      });
      this.orig.addEventListener('click', (e) => {
        const w = e.target.closest && e.target.closest('.w');
        if (!w) return;
        clearTimeout(this._hovT);
        this.h.onWordClick(w, w.dataset.w);
      });
      this.box.addEventListener('mouseleave', () => {
        clearTimeout(this._hovT);
        this._tipHideT = setTimeout(() => { if (!this.tipPinned && !this.tipHover) this.hideTip(); }, 350);
      });
      this.tip.addEventListener('mouseenter', () => { this.tipHover = true; clearTimeout(this._tipHideT); });
      this.tip.addEventListener('mouseleave', () => { this.tipHover = false; if (!this.tipPinned) this._tipHideT = setTimeout(() => this.hideTip(), 300); this.h.onTipLeave && this.h.onTipLeave(); });

      // drag to move subtitles vertically
      this.grip.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const r = this.video.getBoundingClientRect();
        const move = (ev) => {
          const pct = Math.max(2, Math.min(80, ((r.bottom - ev.clientY) / r.height) * 100 - 3));
          this.box.style.bottom = pct + '%';
          this._dragPct = pct;
        };
        const up = () => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          if (this._dragPct != null) SM.saveSettings({ bottomOffset: Math.round(this._dragPct) });
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
      });
    }

    /* ---------- rendering ---------- */
    render(st) {
      this.state = st;
      const S = SM.settings;
      if (!st || (!st.top && !st.bottom && !st.topPending && !st.bottomPending)) {
        this.box.classList.add('empty');
        this.orig.textContent = '';
        this.trans.textContent = '';
        if (!this.tipPinned) this.hideTip();
        return;
      }
      this.box.classList.remove('empty');

      // top line (learning language, interactive)
      this.orig.textContent = '';
      this.orig.className = 'line orig';
      if (st.top) {
        for (const [li, line] of st.top.split('\n').entries()) {
          if (li) this.orig.appendChild(document.createElement('br'));
          if (!st.topInteractive) { this.orig.appendChild(document.createTextNode(line)); continue; }
          const parts = SM.tokenize(line);
          parts.forEach((p, i) => {
            if (!p) return;
            if (i % 2 === 1) {
              const s = el('span', 'w', p);
              s.dataset.w = p;
              const status = SM.savedStatus(p);
              if (status) s.classList.add('st-' + status);
              this.orig.appendChild(s);
            } else this.orig.appendChild(document.createTextNode(p));
          });
        }
      } else if (st.topPending) { this.orig.textContent = '…'; this.orig.classList.add('pending'); }
      if (S.origDisplay === 'blur') this.orig.classList.add('blur');
      if (S.origDisplay === 'hide') this.orig.classList.add('hide');

      // bottom line (translation / main)
      this.trans.className = 'line trans' + (st.bottomMain ? ' main' : '') + (st.bottomMt ? ' mt' : '');
      this.trans.title = st.bottomMt ? 'Цієї фрази немає в українських субтитрах — показано переклад' : '';
      this.trans.textContent = st.bottom || (st.bottomPending ? '…' : '');
      if (!st.bottom && st.bottomPending) this.trans.classList.add('pending');
      if (!st.bottomMain) {
        if (S.transDisplay === 'blur') this.trans.classList.add('blur');
        if (S.transDisplay === 'hide') this.trans.classList.add('hide');
      }
    }

    /* ---------- word tooltip ---------- */
    showTip(anchor, data, { pinned = false, saved = false } = {}) {
      this.tipPinned = pinned || this.tipPinned;
      this.tipAnchor = anchor;
      this.orig.querySelectorAll('.w.active').forEach((x) => x.classList.remove('active'));
      if (anchor) anchor.classList.add('active');
      const t = this.tip;
      t.textContent = '';
      t.classList.remove('hide');
      const x = btn('×', 'Закрити', () => this.hideTip(true));
      x.className = 'x';
      t.appendChild(x);
      const hd = el('div', 'hd');
      hd.append(el('span', 'word', data.word));
      if (data.phonetic) hd.append(el('span', 'ph', data.phonetic));
      t.appendChild(hd);
      if (data.loading) {
        t.appendChild(el('div', 'tr pending', 'Перекладаю…'));
      } else {
        t.appendChild(el('div', 'tr', data.translation || '—'));
        for (const a of (data.alts || []).slice(0, 3)) {
          const d = el('div', 'alts');
          d.append(el('b', '', a.pos + ':'), document.createTextNode(a.terms.join(', ')));
          t.appendChild(d);
        }
        const def = (data.defs || [])[0];
        if (def) {
          const d = el('div', 'def');
          d.append(el('i', '', def.pos + ' '), document.createTextNode(def.def));
          if (def.ex) { d.append(document.createElement('br'), el('i', '', '“' + def.ex + '”')); }
          t.appendChild(d);
        }
      }
      const acts = el('div', 'acts');
      const bSave = btn(saved ? '✓ У словнику' : '★ Додати в словник', saved ? 'Слово вже збережене' : 'Зберегти слово з контекстом', () => this.h.onSaveWord(data, bSave));
      bSave.className = saved ? 'done' : 'primary';
      acts.append(bSave, btn('🔊', 'Вимова', () => SM.speak(data.word, 'en-US', data.audio)));
      const a = el('a', '', 'Cambridge ↗');
      a.href = 'https://dictionary.cambridge.org/dictionary/english/' + encodeURIComponent(String(data.word).toLowerCase());
      a.target = '_blank';
      a.rel = 'noopener';
      acts.append(a);
      t.appendChild(acts);
      this.placeTip();
    }

    markSaved(button) {
      if (!button) return;
      button.textContent = '✓ У словнику';
      button.className = 'done';
    }

    placeTip() {
      if (!this.tipAnchor || this.tip.classList.contains('hide')) return;
      const fr = this.host.getBoundingClientRect();
      const ar = this.tipAnchor.getBoundingClientRect();
      const tw = this.tip.offsetWidth, th = this.tip.offsetHeight;
      let left = ar.left - fr.left + ar.width / 2 - tw / 2;
      left = Math.max(6, Math.min(fr.width - tw - 6, left));
      let top = ar.top - fr.top - th - 10;
      if (top < 4) top = ar.bottom - fr.top + 10;
      this.tip.style.left = left + 'px';
      this.tip.style.top = top + 'px';
    }

    hideTip(force) {
      if (force) this.tipPinned = false;
      this.tip.classList.add('hide');
      this.tipAnchor = null;
      this.orig.querySelectorAll('.w.active').forEach((x) => x.classList.remove('active'));
      if (force || !this.tipPinned) this.h.onTipClosed && this.h.onTipClosed();
    }

    /* ---------- transcript panel ---------- */
    togglePanel(items, getTrans, current) {
      if (this.panel) { this._layoutKey = null; this.panel.remove(); this.panel = null; this.frame.classList.remove('withpanel'); this.setSqueeze(0); this.undock(); this.docked = false; if (this.dockHost) this.dockHost.style.display = 'none'; this.position(); return false; }
      this.panel = el('div', 'panel');
      const ph = el('div', 'ph');
      this.pwLabel = el('span', 'pw', '');
      ph.append(el('span', '', 'Транскрипт '), this.pwLabel, btn('×', 'Закрити (R)', () => this.togglePanel()));
      const rz = el('div', 'rz');
      rz.title = 'Перетягніть, щоб змінити ширину транскрипту';
      this.bindResize(rz);
      this.list = el('div', 'list');
      this.panel.append(rz, ph, this.list);
      this.pwSetting = SM.settings.panelWidth;
      this.applyPanelWidth(SM.settings.panelWidth);
      this.setPanelItems(items, getTrans, current);
      return true;
    }

    setPanelItems(items, getTrans, current) {
      if (!this.panel) return;
      this.panelItems = items || [];
      this.getTrans = getTrans;
      this.list.textContent = '';
      if (!this.panelItems.length) { this.list.appendChild(el('div', 'it', 'Поки що немає реплік.')); return; }
      this.panelItems.forEach((c, i) => {
        const it = el('div', 'it');
        const o = el('div', 'o');
        o.append(el('span', 't', SM.fmtTime(c.start)), document.createTextNode(c.text.replace(/\n/g, ' ')));
        const u = el('div', 'u', (getTrans && getTrans(c)) || '');
        it.append(o, u);
        it.addEventListener('click', () => this.h.onSeek(c.start));
        this.list.appendChild(it);
      });
      this.setPanelActive(current, true);
    }

    refreshPanel(all) {
      if (!this.panel || !this.getTrans) return;
      const nodes = this.list.children;
      this.panelItems.forEach((c, i) => {
        const u = nodes[i] && nodes[i].lastChild;
        if (u && (all || !u.textContent)) { const t = this.getTrans(c); if (t) u.textContent = t; }
      });
    }

    setPanelActive(i, force) {
      if (!this.panel) return;
      const nodes = this.list.children;
      if (this._pcur != null && nodes[this._pcur]) nodes[this._pcur].classList.remove('cur');
      this._pcur = i;
      if (i != null && i >= 0 && nodes[i]) {
        nodes[i].classList.add('cur');
        if (force || !this.panel.matches(':hover')) nodes[i].scrollIntoView({ block: 'center', behavior: force ? 'auto' : 'smooth' });
      }
    }

    // top-level page, not fullscreen → a sidebar docked to the right edge of the window
    wantDock() {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      return window === window.top && !fs;
    }

    applyPanelWidth(w) {
      if (!this.panel) return;
      const dock = this.wantDock();
      if (dock) {
        const pw = Math.round(Math.max(220, Math.min(Math.max(260, innerWidth * 0.6), w || 360)));
        this.pw = pw;
        this.pwLabel.textContent = pw + ' px';
        this.frame.classList.remove('withpanel');
        this.ensureDockHost();
        this.dockFrame.style.setProperty('--pw', pw + 'px');
        if (this.panel.parentNode !== this.dockFrame) this.dockFrame.appendChild(this.panel);
        this.dockHost.style.display = 'block';
        if (!this.docked) { this.setSqueeze(0); this.docked = true; }
        if (SM.settings.panelPush) this.dockPage(pw); else this.undock();
        this.position();
        return;
      }
      // fullscreen or inside a frame: panel lives inside the player
      if (this.docked) { this.undock(); this.docked = false; }
      if (this.dockHost) this.dockHost.style.display = 'none';
      if (this.panel.parentNode !== this.frame) this.frame.appendChild(this.panel);
      this.frame.classList.add('withpanel');
      this.setSqueeze(0); // measure the player at its natural size
      const r0 = this.video.getBoundingClientRect();
      const maxW = Math.max(220, Math.min(900, Math.round(r0.width * 0.65)));
      const pw = Math.round(Math.max(200, Math.min(maxW, w || 360)));
      this.pw = pw;
      this.frame.style.setProperty('--pw', pw + 'px');
      this.pwLabel.textContent = pw + ' px';
      if (SM.settings.panelPush) this.setSqueeze(pw);
      this.position();
    }

    ensureDockHost() {
      if (this.dockHost) { if (!this.dockHost.isConnected) document.documentElement.appendChild(this.dockHost); return; }
      this.dockHost = document.createElement('subtitlesme-dock');
      this.dockHost.style.cssText = 'all:initial;position:fixed;top:0;right:0;width:0;height:0;z-index:2147483647;display:block;';
      const root = this.dockHost.attachShadow({ mode: 'closed' });
      const st = el('style'); st.textContent = CSS; root.appendChild(st);
      this.dockFrame = el('div', 'dock');
      root.appendChild(this.dockFrame);
      for (const t of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'wheel', 'contextmenu']) {
        this.dockHost.addEventListener(t, (e) => e.stopPropagation(), { passive: t === 'wheel' });
      }
      document.documentElement.appendChild(this.dockHost);
    }

    // narrow the page so the player sits left of the sidebar
    dockPage(pw) {
      SM.ensureSqueezeStyle();
      const html = document.documentElement;
      if (!html.hasAttribute('data-sm-dock')) {
        // fixed-position things touching the right edge (headers, players) don't follow the page width:
        // record their natural geometry before the page is narrowed
        this.undock();
        const found = new Set();
        const consider = (n) => {
          for (; n && n !== html && n !== document.body; n = n.parentElement) {
            if (found.has(n) || n === this.host || n === this.dockHost) continue;
            const cs = getComputedStyle(n);
            if (cs.position !== 'fixed') continue;
            const r = n.getBoundingClientRect();
            if (r.width > 120 && r.right > innerWidth - 4) found.add(n);
          }
        };
        this.dockHost.style.display = 'none';
        this.host.style.visibility = 'hidden';
        for (let y = 2; y < innerHeight; y += Math.max(40, innerHeight / 14)) {
          for (const n of document.elementsFromPoint(innerWidth - 3, y)) consider(n);
        }
        consider(this.video);
        this.dockHost.style.display = 'block';
        this.host.style.visibility = '';
        this.dockFixed = [...found].map((n) => { const r = n.getBoundingClientRect(); return { n, left: r.left, width: r.width }; });
        html.setAttribute('data-sm-dock', '');
      }
      html.style.setProperty('--sm-dock', pw + 'px');
      for (const f of this.dockFixed || []) {
        const w = Math.round(Math.min(f.width, innerWidth - pw - Math.max(0, f.left)));
        if (w < 100) continue;
        f.n.style.setProperty('--sm-fw', w + 'px');
        f.n.setAttribute('data-sm-dock-fixed', '');
      }
      window.dispatchEvent(new Event('resize')); // let players re-layout to the new width
      // still under the sidebar (absolutely sized players)? shrink the video itself
      this.setSqueeze(0);
      const vr = this.video.getBoundingClientRect();
      const over = Math.round(vr.right - (innerWidth - pw));
      if (over > 20) this.setSqueeze(over);
    }

    undock() {
      const html = document.documentElement;
      html.removeAttribute('data-sm-dock');
      html.style.removeProperty('--sm-dock');
      for (const f of this.dockFixed || []) { f.n.removeAttribute('data-sm-dock-fixed'); f.n.style.removeProperty('--sm-fw'); }
      this.dockFixed = null;
      if (this.docked) this.setSqueeze(0);
      window.dispatchEvent(new Event('resize'));
    }

    // the outermost element that is "the player": same width as the video (controls may add height)
    findPlayerBox() {
      const vr = this.video.getBoundingClientRect();
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      let el = this.video, best = null;
      for (let i = 0; i < 10 && el.parentElement; i++) {
        el = el.parentElement;
        if (el === document.body || el === document.documentElement || el === fs) break; // the browser forces the fullscreen element to 100%
        const r = el.getBoundingClientRect();
        if (r.width > vr.width + 6 || r.height > vr.height * 1.4 + 90) break;
        if (r.width >= vr.width - 6) best = el;
      }
      return best;
    }

    // make room for the transcript: shrink the whole player, or at least the video
    setSqueeze(px) {
      this.clearFit();
      if (this.sqBox) { this.sqBox.removeAttribute('data-sm-squeeze-box'); this.sqBox.style.removeProperty('--sm-w'); this.sqBox = null; }
      this.video.removeAttribute('data-sm-squeeze');
      this.video.style.removeProperty('--sm-pw');
      this.squeeze = 0;
      if (px) {
        SM.ensureSqueezeStyle();
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        const vr = this.video.getBoundingClientRect();
        // 1) shrink the player container (not possible for the fullscreen element itself)
        const box = this.findPlayerBox();
        if (box && box !== fs && !(fs && !fs.contains(box))) {
          const w0 = box.getBoundingClientRect().width;
          box.style.setProperty('--sm-w', Math.max(160, Math.round(w0 - px)) + 'px');
          box.setAttribute('data-sm-squeeze-box', '');
          if (box.getBoundingClientRect().width <= w0 - px * 0.6) {
            this.sqBox = box;
            this.squeeze = px;
            window.dispatchEvent(new Event('resize')); // let the player re-layout its video and controls
          } else { box.removeAttribute('data-sm-squeeze-box'); box.style.removeProperty('--sm-w'); }
        }
        // 2) shrink just the video element
        if (!this.squeeze) {
          this.video.style.setProperty('--sm-pw', px + 'px');
          this.video.setAttribute('data-sm-squeeze', '');
          if (this.video.getBoundingClientRect().width <= vr.width - px * 0.6) this.squeeze = px;
          else { this.video.removeAttribute('data-sm-squeeze'); this.video.style.removeProperty('--sm-pw'); }
        }
        // 3) otherwise the panel is drawn over the player
        if (this.squeeze && !this.docked) {
          // with a shrunk container the player re-lays out its controls itself: give it a moment first
          if (this.sqBox) { this._fitT = performance.now(); setTimeout(() => this.fitControls(), 280); }
          else { this.fitControls(); window.dispatchEvent(new Event('resize')); }
        }
      }
      this.position();
    }

    // controls, seek bar, icons and menus that still reach under the transcript (they are laid out against
    // the fullscreen element or the frame, not the shrunk box): narrow the wide ones, shift the small ones
    fitControls() {
      if (!this.panel || this.docked || !this.squeeze || /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return;
      this._fitT = performance.now();
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      const root = fs && fs !== this.video ? fs : document.body;
      const vr = this.video.getBoundingClientRect();
      const limit = (this.sqBox && this.sqBox.isConnected ? this.sqBox.getBoundingClientRect() : vr).right;
      const edge = limit + this.pw;
      const marks = this.fitMarks || (this.fitMarks = new Map());
      for (const [n, m] of marks) {
        // moved elsewhere by the player (tooltips, menus) or removed: the shift is no longer needed
        if (!n.isConnected || (m.shift && n.getBoundingClientRect().width && n.getBoundingClientRect().right + m.shift <= limit + 1)) this.unfit(n);
      }
      let budget = 1500;
      const walk = (parent, depth) => {
        for (const n of parent.children) {
          if (--budget < 0) return;
          if (n === this.host || n === this.dockHost || n === this.video || !(n instanceof HTMLElement) || /^(SCRIPT|STYLE|LINK)$/.test(n.tagName)) continue;
          const cs = getComputedStyle(n);
          if (cs.display === 'none') continue;
          const r = n.getBoundingClientRect();
          const holdsVideo = n.contains(this.video);
          const covers = r.width > 0 && r.height > 0 && r.right > limit + 1 && r.left < edge && r.bottom > vr.top && r.top < vr.bottom;
          if (covers && !holdsVideo && !marks.has(n)) {
            if (r.left < limit - 60 && r.width > this.pw * 0.8) {
              let w = limit - r.left;
              if (cs.boxSizing !== 'border-box') for (const k of ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']) w -= parseFloat(cs[k]) || 0;
              n.style.setProperty('--sm-fit', Math.max(40, Math.floor(w)) + 'px');
              n.setAttribute('data-sm-fit', 'w');
              marks.set(n, {});
              if (n.getBoundingClientRect().right > limit + 2) this.unfit(n);
            } else if (cs.position === 'absolute' || cs.position === 'fixed') {
              const shift = Math.min(this.pw, Math.max(0, r.left - vr.left));
              n.style.setProperty('--sm-fit', -shift + 'px');
              n.setAttribute('data-sm-fit', 's');
              marks.set(n, { shift });
              continue;
            }
          }
          // what sticks out of a clipping box that fits is not visible (sliders, carousels)
          if (depth < 9 && (holdsVideo || covers || cs.overflowX === 'visible')) walk(n, depth + 1);
        }
      };
      walk(root, 0);
    }
    unfit(n) { n.removeAttribute('data-sm-fit'); n.style.removeProperty('--sm-fit'); this.fitMarks.delete(n); }
    clearFit() { if (this.fitMarks) for (const n of [...this.fitMarks.keys()]) this.unfit(n); }

    bindResize(handle) {
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const x0 = e.clientX, w0 = this.pw;
        let raf = 0, last = w0;
        this._dragging = true;
        handle.classList.add('on');
        const move = (ev) => {
          last = w0 + (x0 - ev.clientX);
          if (!raf) raf = requestAnimationFrame(() => { raf = 0; this.applyPanelWidth(last); });
        };
        const up = () => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          handle.classList.remove('on');
          this._dragging = false;
          this.pwSetting = this.pw;
          SM.saveSettings({ panelWidth: this.pw });
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
      });
    }

    destroy() { if (this.squeeze) this.setSqueeze(0); if (this.docked) this.undock(); if (this.dockHost) this.dockHost.remove(); this.host.remove(); }
  }

  let squeezeStyle = null;
  SM.ensureSqueezeStyle = () => {
    if (squeezeStyle && squeezeStyle.isConnected) return;
    squeezeStyle = document.createElement('style');
    squeezeStyle.id = 'subtitlesme-squeeze';
    squeezeStyle.textContent = '[data-sm-squeeze-box][data-sm-squeeze-box][data-sm-squeeze-box][data-sm-squeeze-box]{width:var(--sm-w) !important;max-width:var(--sm-w) !important;min-width:0 !important;flex:0 0 auto !important;margin-right:0 !important;transition:none !important}\nvideo[data-sm-squeeze]{width:calc(100% - var(--sm-pw)) !important;max-width:calc(100% - var(--sm-pw)) !important;left:0 !important;right:auto !important;margin-left:0 !important;object-fit:contain !important;transition:none !important}\nhtml[data-sm-dock]{margin-right:var(--sm-dock) !important;width:auto !important;overflow-x:hidden !important}\n[data-sm-dock-fixed]{width:var(--sm-fw) !important;max-width:var(--sm-fw) !important;right:auto !important;transition:none !important}\n[data-sm-fit="w"][data-sm-fit][data-sm-fit][data-sm-fit]{width:var(--sm-fit) !important;max-width:var(--sm-fit) !important;min-width:0 !important;transition:none !important}\n[data-sm-fit="s"][data-sm-fit][data-sm-fit][data-sm-fit]{translate:var(--sm-fit) 0 !important}';
    (document.head || document.documentElement).appendChild(squeezeStyle);
  };

  SM.Overlay = Overlay;
})();
