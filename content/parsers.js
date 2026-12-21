/* SubtitlesMe — subtitle format parsers: WebVTT, SRT, TTML/DFXP, YouTube json3/srv3/srv1, ASS/SSA. */
(() => {
  const SM = globalThis.SM;
  if (SM.__parsers) return;
  SM.__parsers = true;

  function clock(s) {
    s = String(s).trim().replace(',', '.');
    const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
    if (!m) return NaN;
    return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
  }

  const TIME_LINE = /^\s*((?:\d+:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d+:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)/;

  function parseVttSrt(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const cues = [];
    let i = 0;
    while (i < lines.length) {
      const m = lines[i].match(TIME_LINE);
      if (!m) { i++; continue; }
      const start = clock(m[1]), end = clock(m[2]);
      const buf = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '' && !TIME_LINE.test(lines[i])) { buf.push(lines[i]); i++; }
      if (i < lines.length && TIME_LINE.test(lines[i]) && buf.length && /^\d+$/.test(buf[buf.length - 1].trim())) buf.pop();
      const t = SM.cleanText(buf.join('\n'));
      if (t && end > start) cues.push({ start, end, text: t });
    }
    return cues;
  }

  function attr(el, local) {
    if (!el || !el.attributes) return null;
    for (const a of el.attributes) if (a.localName === local) return a.value;
    return null;
  }

  function ttmlTime(v, tickRate, frameRate) {
    if (!v) return NaN;
    v = v.trim();
    let m = v.match(/^([\d.]+)(h|ms|m|s|f|t)$/);
    if (m) {
      const n = parseFloat(m[1]);
      return { h: n * 3600, m: n * 60, s: n, ms: n / 1000, f: n / frameRate, t: n / tickRate }[m[2]];
    }
    m = v.match(/^(\d+):(\d{2}):(\d{2})(?:([.:])(\d+))?$/);
    if (m) {
      let s = +m[1] * 3600 + +m[2] * 60 + +m[3];
      if (m[5]) s += m[4] === '.' ? parseFloat('0.' + m[5]) : (+m[5]) / frameRate;
      return s;
    }
    return clock(v);
  }

  function nodeText(node) {
    let out = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += c.data.replace(/\s+/g, ' ');
      else if (c.nodeType === 1) out += c.localName === 'br' ? '\n' : nodeText(c);
    }
    return out;
  }

  function parseXml(text) {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) return null;
    return doc;
  }

  function parseTtml(text) {
    const doc = parseXml(text);
    if (!doc) return [];
    const root = doc.documentElement;
    const tickRate = parseFloat(attr(root, 'tickRate')) || 10000000;
    const frameRate = (parseFloat(attr(root, 'frameRate')) || 30) * (parseFloat((attr(root, 'frameRateMultiplier') || '1 1').split(' ')[0]) / parseFloat((attr(root, 'frameRateMultiplier') || '1 1').split(' ')[1] || 1));
    const cues = [];
    const ps = doc.getElementsByTagNameNS('*', 'p');
    for (const p of ps) {
      let b = attr(p, 'begin'), e = attr(p, 'end'), d = attr(p, 'dur');
      let start = ttmlTime(b, tickRate, frameRate);
      let end = e ? ttmlTime(e, tickRate, frameRate) : start + ttmlTime(d, tickRate, frameRate);
      if (!Number.isFinite(start)) {
        // timing on inner spans
        const spans = p.getElementsByTagNameNS('*', 'span');
        let s0 = Infinity, e0 = -Infinity;
        for (const sp of spans) {
          const sb = ttmlTime(attr(sp, 'begin'), tickRate, frameRate);
          const se = attr(sp, 'end') ? ttmlTime(attr(sp, 'end'), tickRate, frameRate) : sb + ttmlTime(attr(sp, 'dur'), tickRate, frameRate);
          if (Number.isFinite(sb)) s0 = Math.min(s0, sb);
          if (Number.isFinite(se)) e0 = Math.max(e0, se);
        }
        if (!Number.isFinite(s0)) continue;
        start = s0; end = e0;
      }
      // inherit offset from parent div
      const div = p.parentElement && p.parentElement.localName === 'div' ? p.parentElement : null;
      const off = div ? ttmlTime(attr(div, 'begin'), tickRate, frameRate) : NaN;
      if (Number.isFinite(off)) { start += off; end += off; }
      const t = SM.cleanText(nodeText(p));
      if (t && Number.isFinite(end) && end > start) cues.push({ start, end, text: t });
    }
    return cues;
  }

  function parseJson3(text) {
    let j;
    try { j = JSON.parse(text); } catch (e) { return []; }
    if (!j || !Array.isArray(j.events)) return [];
    const cues = [];
    for (const e of j.events) {
      if (!e.segs || e.tStartMs == null) continue;
      const t = SM.cleanText(e.segs.map((s) => s.utf8 || '').join(''));
      if (!t) continue;
      cues.push({ start: e.tStartMs / 1000, end: (e.tStartMs + (e.dDurationMs || 2500)) / 1000, text: t });
    }
    return cues;
  }

  function parseSrv3(text) {
    const doc = parseXml(text);
    if (!doc) return [];
    const cues = [];
    for (const p of doc.getElementsByTagName('p')) {
      const t0 = +p.getAttribute('t'), d = +p.getAttribute('d') || 2500;
      const t = SM.cleanText(nodeText(p));
      if (t && Number.isFinite(t0)) cues.push({ start: t0 / 1000, end: (t0 + d) / 1000, text: t });
    }
    return cues;
  }

  function parseSrv1(text) {
    const doc = parseXml(text);
    if (!doc) return [];
    const cues = [];
    for (const el of doc.getElementsByTagName('text')) {
      const s = parseFloat(el.getAttribute('start')), d = parseFloat(el.getAttribute('dur') || '2.5');
      const t = SM.cleanText(SM.decodeEntities(el.textContent || ''));
      if (t && Number.isFinite(s)) cues.push({ start: s, end: s + d, text: t });
    }
    return cues;
  }

  function parseAss(text) {
    const cues = [];
    let fmt = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
      if (/^Format:/i.test(line) && /text/i.test(line)) fmt = line.slice(7).split(',').map((s) => s.trim().toLowerCase());
      if (!/^Dialogue:/i.test(line)) continue;
      const parts = line.slice(9).split(',');
      const head = parts.slice(0, fmt.length - 1);
      const body = parts.slice(fmt.length - 1).join(',');
      const start = clock(head[fmt.indexOf('start')]);
      const end = clock(head[fmt.indexOf('end')]);
      const t = SM.cleanText(body);
      if (t && end > start) cues.push({ start, end, text: t });
    }
    return cues;
  }

  /* Sort, merge simultaneous cues, trim overlaps, join duplicates. */
  // "rolling"/growing captions repeat a line that the next line continues: keep only the longest
  const lineKey = (l) => l.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  SM.dedupeLines = (text) => {
    const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return lines.join('\n');
    const keys = lines.map(lineKey);
    const dash = (l) => /^[-–—]/.test(l);
    const keep = lines.filter((l, i) => {
      const ki = keys[i];
      if (!ki) return false;
      return !keys.some((k, j) => {
        if (j === i) return false;
        if (k === ki) return j < i && !(dash(l) && dash(lines[j])); // exact repeat (not two speakers saying the same)
        return ki.split(' ').length >= 3 && k.startsWith(ki + ' '); // this line is the start of a longer one
      });
    });
    return keep.join('\n');
  };

  SM.normalizeCues = (cues) => {
    const arr = cues.filter((c) => c && c.text && Number.isFinite(c.start) && Number.isFinite(c.end)).map((c) => ({ start: c.start, end: c.end, text: SM.dedupeLines(c.text) })).filter((c) => c.text);
    arr.sort((a, b) => a.start - b.start || a.end - b.end);
    const out = [];
    for (const c of arr) {
      const prev = out[out.length - 1];
      if (prev && Math.abs(prev.start - c.start) < 0.05) {
        if (!prev.text.includes(c.text)) prev.text = SM.dedupeLines(prev.text + '\n' + c.text);
        prev.end = Math.max(prev.end, c.end);
        continue;
      }
      if (prev && prev.text === c.text && c.start - prev.end < 0.6) { prev.end = Math.max(prev.end, c.end); continue; }
      // roll-up captions: the new cue starts with the line the previous one ended with
      if (prev && c.start - prev.end < 0.3) {
        const pl = prev.text.split('\n'), cl = c.text.split('\n');
        if (cl.length > 1 && lineKey(cl[0]) === lineKey(pl[pl.length - 1])) c.text = cl.slice(1).join('\n');
      }
      out.push(c);
    }
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i].end > out[i + 1].start) out[i].end = Math.max(out[i].start + 0.25, out[i + 1].start);
    }
    return out;
  };

  SM.parseSubtitles = (text) => {
    if (typeof text !== 'string') return [];
    const body = text.replace(/^\uFEFF/, '');
    const head = body.slice(0, 1200).trimStart();
    let cues = [];
    try {
      if (head[0] === '{') cues = parseJson3(body);
      else if (/^\[Script Info\]/i.test(head) || /^Dialogue:/m.test(body.slice(0, 8000))) cues = parseAss(body);
      else if (head[0] === '<') {
        if (/<timedtext/.test(head)) cues = parseSrv3(body);
        else if (/<transcript[\s>]/.test(head)) cues = parseSrv1(body);
        else cues = parseTtml(body);
      } else if (body.includes('-->')) cues = parseVttSrt(body);
    } catch (e) { cues = []; }
    // Players also load thumbnail/preview VTT files whose cues are image links — not subtitles.
    const total = cues.length;
    cues = cues.filter((c) => !SM.isJunkCue(c.text));
    if (total && cues.length < total * 0.5) return [];
    return SM.normalizeCues(cues);
  };

  // a "cue" that is just a link / image reference (thumbnail sprite tracks, e.g. static.voidboost.com/...jpg#xywh=...)
  SM.isJunkCue = (t) => {
    const s = String(t || '').trim();
    if (!s) return true;
    if (/#xywh=/i.test(s)) return true;
    if (/\s/.test(s)) return false;
    return /:\/\//.test(s) || /^www\./i.test(s) || /^[\w-]+(\.[\w-]+)+\/\S*$/.test(s) || /\.(jpe?g|png|webp|gif|bmp|svg)([?#]\S*)?$/i.test(s);
  };
})();
