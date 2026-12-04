(() => {
  if (window.__waDl) return;
  window.__waDl = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const withTimeout = (p, ms) =>
    Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

  // Keep references to the native functions (our own calls must not be intercepted)
  const origFetch = window.fetch.bind(window);
  const origCreate = URL.createObjectURL.bind(URL);
  const origRevoke = URL.revokeObjectURL.bind(URL);
  const origPlay = HTMLMediaElement.prototype.play;

  // =========================================================
  // Format detection
  // =========================================================
  const EXT = {
    'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/avi': 'avi',
    'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
    'audio/wav': 'wav', 'audio/flac': 'flac', 'audio/amr': 'amr', 'audio/webm': 'weba',
  };
  const extFor = (mime) => EXT[mime] || (mime.split('/')[1] || 'bin');
  const FOLDER = { sticker: 'stickers', image: 'images', video: 'video', audio: 'audio' };
  const catOf = (mime) => {
    if (!mime) return null;
    if (mime === 'image/webp') return 'sticker';
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    return null;
  };

  async function sniff(blob) {
    const u = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const s = (a, b) => String.fromCharCode(...u.slice(a, b));
    if (s(0, 4) === 'RIFF') {
      const t = s(8, 12);
      if (t === 'WEBP') return 'image/webp';
      if (t === 'WAVE') return 'audio/wav';
      if (t === 'AVI ') return 'video/avi';
    }
    if (s(0, 4) === 'OggS') return 'audio/ogg';
    if (s(0, 4) === 'fLaC') return 'audio/flac';
    if (s(0, 5) === '#!AMR') return 'audio/amr';
    if (s(0, 4) === 'GIF8') return 'image/gif';
    if (u[0] === 0x89 && s(1, 4) === 'PNG') return 'image/png';
    if (u[0] === 0xff && u[1] === 0xd8) return 'image/jpeg';
    if (s(4, 8) === 'ftyp') {
      const brand = s(8, 12);
      if (brand === 'M4A ' || brand === 'M4B ') return 'audio/mp4';
      if (brand === 'qt  ') return 'video/quicktime';
      return 'video/mp4';
    }
    if (u[0] === 0x1a && u[1] === 0x45 && u[2] === 0xdf && u[3] === 0xa3) return 'video/webm';
    if (s(0, 3) === 'ID3') return 'audio/mpeg';
    if (u[0] === 0xff && (u[1] & 0xf6) === 0xf0) return 'audio/aac';
    if (u[0] === 0xff && (u[1] & 0xe0) === 0xe0) return 'audio/mpeg';
    return null;
  }

  // mp4/webm files with no video track are really audio
  function isAudioOnly(blob) {
    return new Promise((res) => {
      const url = origCreate(blob);
      const v = document.createElement('video');
      let done = false;
      const fin = (x) => { if (done) return; done = true; origRevoke(url); res(x); };
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = () => fin(v.videoWidth === 0);
      v.onerror = () => fin(false);
      setTimeout(() => fin(false), 4000);
      v.src = url;
    });
  }

  async function mimeOf(blob) {
    let t = (blob.type || '').split(';')[0].toLowerCase();
    if (!t || t === 'application/octet-stream' || t === 'binary/octet-stream') t = (await sniff(blob)) || '';
    if (/^video\/(mp4|webm|quicktime)$/.test(t) && blob.size < 30e6) {
      if (await isAudioOnly(blob)) t = t === 'video/webm' ? 'audio/webm' : 'audio/mp4';
    }
    return t || null;
  }

  async function isAnimatedWebp(b) {
    const u = new Uint8Array(await b.slice(0, 40).arrayBuffer());
    const s = String.fromCharCode(...u.slice(0, 16));
    if (!s.startsWith('RIFF') || s.slice(8, 12) !== 'WEBP') return null;
    if (s.slice(12, 16) !== 'VP8X') return false;
    return !!(u[20] & 2);
  }

  // =========================================================
  // Capture layer: everything WhatsApp loads or plays
  // =========================================================
  const blobMap = new Map();
  const captured = [];
  const capKeys = new Map();
  let capBytes = 0;
  const playLog = [];
  const playedAudio = [];
  const ours = new WeakSet();
  let mseCount = 0;
  let onCounters = () => {};

  async function headKey(blob) {
    const u = new Uint8Array(await blob.slice(0, 256).arrayBuffer());
    let hsh = 0;
    for (const b of u) hsh = (hsh * 31 + b) >>> 0;
    return blob.size + ':' + hsh;
  }

  async function addCapture(blob, via) {
    try {
      if (!blob || blob.size < 1000 || blob.size > 60e6) return null;
      const mime = await mimeOf(blob);
      const cat = catOf(mime);
      if (!cat) return null;
      if ((cat === 'image' || cat === 'sticker') && blob.size < 3000) return null;
      const key = (await headKey(blob)) + mime;
      const ex = capKeys.get(key);
      if (ex) { ex.seen = Date.now(); return ex; }
      const e = { blob, mime, cat, via, t: Date.now(), seen: Date.now(), key };
      captured.push(e);
      capKeys.set(key, e);
      capBytes += blob.size;
      while (capBytes > 1.5e9 || captured.length > 800) {
        const o = captured.shift();
        capBytes -= o.blob.size;
        capKeys.delete(o.key);
      }
      onCounters();
      return e;
    } catch (err) {
      return null;
    }
  }

  URL.createObjectURL = function (obj) {
    const u = origCreate(obj);
    try {
      if (obj instanceof Blob) {
        blobMap.set(u, obj);
        if (blobMap.size > 300) blobMap.delete(blobMap.keys().next().value);
        addCapture(obj, 'blob-url');
      } else if (window.MediaSource && obj instanceof MediaSource) {
        mseCount++;
      }
    } catch (e) {}
    return u;
  };

  window.fetch = function (...args) {
    const p = origFetch(...args);
    p.then((res) => {
      try {
        const ct = res.headers.get('content-type') || '';
        const len = +res.headers.get('content-length') || 0;
        if (res.ok && len < 60e6 && (/^(audio|video|image)\//.test(ct) || /octet-stream/.test(ct))) {
          res.clone().blob().then((b) => addCapture(b, 'fetch')).catch(() => {});
        }
      } catch (e) {}
    }).catch(() => {});
    return p;
  };

  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a) {
    this.addEventListener('load', () => {
      try {
        const r = this.response;
        if (this.responseType === 'blob' && r) addCapture(r, 'xhr');
        else if (this.responseType === 'arraybuffer' && r && r.byteLength > 1000) addCapture(new Blob([r.slice(0)]), 'xhr');
      } catch (e) {}
    });
    return xhrSend.apply(this, a);
  };

  if (window.BaseAudioContext && BaseAudioContext.prototype.decodeAudioData) {
    const od = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (buf, ...rest) {
      try { if (buf && buf.byteLength > 1000) addCapture(new Blob([buf.slice(0)]), 'decode'); } catch (e) {}
      return od.call(this, buf, ...rest);
    };
  }

  HTMLMediaElement.prototype.play = function (...a) {
    try {
      if (!ours.has(this)) {
        const src = this.currentSrc || this.src || '';
        playLog.push(`${new Date().toISOString().slice(11, 19)} ${this.tagName} ${src.slice(0, 70)}`);
        if (playLog.length > 40) playLog.shift();
        if (this.tagName === 'AUDIO') { playedAudio.push(this); if (playedAudio.length > 20) playedAudio.shift(); }
        if (src) {
          if (blobMap.has(src)) addCapture(blobMap.get(src), 'play');
          else if (src.startsWith('blob:')) origFetch(src).then((r) => r.blob()).then((b) => addCapture(b, 'play')).catch(() => {});
        }
      }
    } catch (e) {}
    return origPlay.apply(this, a);
  };

  const stopPlayback = () => {
    playedAudio.forEach((el) => { try { el.pause(); } catch (e) {} });
    document.querySelectorAll('audio').forEach((el) => { try { el.pause(); } catch (e) {} });
  };

  // Close the sticker/media viewer that a click may have opened
  const pressEscape = () => {
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true,
      }));
    } catch (e) {}
  };

  const viewerOpen = () => {
    try {
      return !!document.querySelector('[data-testid="media-viewer"], [role="dialog"]');
    } catch (e) {
      return false;
    }
  };

  // =========================================================
  // Helpers
  // =========================================================
  const h = (tag, css, text, props) => {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    if (props) Object.assign(e, props);
    return e;
  };

  function findScroller() {
    let best = null, bestScore = 0;
    document.querySelectorAll('div').forEach((d) => {
      if (d.scrollHeight <= d.clientHeight + 200) return;
      if (!/auto|scroll/.test(getComputedStyle(d).overflowY)) return;
      const score = [...d.querySelectorAll('video, img')].filter((e) => e.clientWidth >= 120).length;
      if (score > bestScore || (score === bestScore && best && d.scrollHeight > best.scrollHeight)) {
        best = d;
        bestScore = score;
      }
    });
    return bestScore > 0 ? best : null;
  }

  const overlap = (a, b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const hh = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w <= 0 || hh <= 0) return 0;
    return (w * hh) / Math.min(a.width * a.height, b.width * b.height);
  };

  function visibleMedia(sc) {
    const sr = sc.getBoundingClientRect();
    const all = [...sc.querySelectorAll('video, img')].filter((el) => {
      if (el.clientWidth < 120 || el.clientHeight < 120) return false;
      const r = el.getBoundingClientRect();
      const vis = Math.min(r.bottom, sr.bottom) - Math.max(r.top, sr.top);
      return vis > r.height * 0.4;
    });
    const vids = all.filter((e) => e.tagName === 'VIDEO');
    const vr = vids.map((v) => v.getBoundingClientRect());
    const imgs = all
      .filter((e) => e.tagName === 'IMG')
      .filter((img) => !vr.some((r) => overlap(img.getBoundingClientRect(), r) > 0.5));
    return [...vids, ...imgs].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  }

  const classify = (el) => {
    const src = el.currentSrc || el.src || '';
    if (!src) return 'no src';
    if (src.startsWith('blob:')) return blobMap.has(src) ? 'blob (full file)' : 'blob (unknown, maybe MSE)';
    try { return 'url ' + new URL(src).host; } catch (e) { return src.slice(0, 30); }
  };

  // =========================================================
  // Getting the real file for an element
  // =========================================================
  async function getBlob(src) {
    if (blobMap.has(src)) return blobMap.get(src);
    return await (await origFetch(src)).blob();
  }

  async function record(el) {
    if (!el.captureStream) throw new Error('captureStream not supported');
    const mime = [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ].find((t) => MediaRecorder.isTypeSupported(t));
    if (!mime) throw new Error('no supported recording codec');

    ours.add(el);
    const wasMuted = el.muted, wasLoop = el.loop;
    el.muted = false;
    el.loop = false;
    el.pause();
    el.currentTime = 0;
    await sleep(250);

    const stream = el.captureStream();
    const chunks = [];
    const rec = new MediaRecorder(stream, { mimeType: mime });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    const ended = new Promise((r) => el.addEventListener('ended', r, { once: true }));

    rec.start(200);
    await origPlay.call(el).catch(() => {});
    const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : 10;
    await Promise.race([ended, sleep((dur + 1) * 1000)]);
    rec.stop();
    await stopped;

    const audioTracks = stream.getAudioTracks().length;
    el.muted = wasMuted;
    el.loop = wasLoop;
    origPlay.call(el).catch(() => {});

    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    if (blob.size < 1000) throw new Error('recording is empty');
    return { blob, ext: mime.includes('mp4') ? 'mp4' : 'webm', method: 'recorded', note: `audio tracks: ${audioTracks}` };
  }

  async function resolve(el) {
    const src = el.currentSrc || el.src || '';
    if (el.tagName === 'IMG') {
      if (!src) throw new Error('image has no src');
      const b = await getBlob(src);
      return { blob: b, method: 'direct', note: '' };
    }
    if (src) {
      try {
        const b = await getBlob(src);
        const m = await mimeOf(b);
        if (m && m.startsWith('video/')) return { blob: b, ext: extFor(m), method: 'direct', note: '' };
      } catch (e) {}
    }
    return await record(el);
  }

  // =========================================================
  // Sticker sound: tap the sticker and capture the audio that gets loaded
  // =========================================================
  const describeNode = (n, ref) => {
    const b = n.getBoundingClientRect();
    const icon = (n.querySelector && n.querySelector('[data-icon]')) || n;
    return `${n.tagName.toLowerCase()} label="${n.getAttribute('aria-label') || ''}" icon="${icon.getAttribute('data-icon') || ''}" ` +
      `${Math.round(b.width)}x${Math.round(b.height)} dx=${Math.round(b.left - ref.right)} dy=${Math.round(b.top - ref.top)}`;
  };

  function findControl(el) {
    const r = el.getBoundingClientRect();
    let node = el.parentElement;
    for (let i = 0; i < 8 && node; i++, node = node.parentElement) {
      const raw = [...node.querySelectorAll('button,[role="button"],[data-icon],[aria-label]')];
      const cands = raw
        .map((n) => n.closest('button,[role="button"]') || n)
        .filter((n, idx, arr) => arr.indexOf(n) === idx)
        .filter((n) => {
          if (n === el || n.contains(el) || el.contains(n)) return false;
          const b = n.getBoundingClientRect();
          if (b.width < 10 || b.height < 10 || b.width > 64 || b.height > 64) return false;
          const cy = b.top + b.height / 2, cx = b.left + b.width / 2;
          if (cy < r.top - 12 || cy > r.bottom + 12) return false;
          if (cx < r.left - 80 || cx > r.right + 600) return false;
          const label = ((n.getAttribute('aria-label') || '') + ' ' +
            ((n.querySelector('[data-icon]') || n).getAttribute('data-icon') || '')).toLowerCase();
          return !/react|forward|share|emoji|more|menu|reply|star/.test(label);
        });
      if (cands.length) {
        const dist = (n) => {
          const b = n.getBoundingClientRect();
          return Math.hypot(b.left + b.width / 2 - r.right, b.top + b.height / 2 - r.top);
        };
        cands.sort((a, b) => dist(a) - dist(b));
        return { node: cands[0], desc: describeNode(cands[0], r), all: cands.slice(0, 5).map((n) => describeNode(n, r)) };
      }
    }
    return null;
  }

  async function probeAudio(el) {
    const t0 = Date.now();
    const ctl = findControl(el);
    // Only stickers with a "Sticker sound" control have audio. Never click
    // the sticker itself during a bulk download: that opens WhatsApp's
    // viewer, and closing it can navigate away from the channel.
    if (!ctl) return { entries: [], control: 'no sticker sound button', all: [] };

    stopPlayback();
    const hadViewer = viewerOpen();
    try { ctl.node.click(); } catch (e) {}
    const deadline = t0 + 4000;
    while (Date.now() < deadline) {
      await sleep(150);
      if (captured.some((c) => c.cat === 'audio' && c.seen >= t0)) { await sleep(500); break; }
    }
    stopPlayback();
    // Close the viewer only if this click actually opened one, so Escape
    // never closes the channel itself.
    if (!hadViewer && viewerOpen()) {
      pressEscape();
      await sleep(250);
    }
    const entries = captured.filter((c) => c.cat === 'audio' && c.seen >= t0);
    return { entries, control: ctl.desc, all: ctl.all };
  }

  // =========================================================
  // ZIP (stored, no compression)
  // =========================================================
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (u8) => {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = crcTable[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  async function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = new Uint8Array(await f.blob.arrayBuffer());
      const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true);
      parts.push(lh.buffer, name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true); ch.setUint16(12, time, true); ch.setUint16(14, date, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(ch.buffer, name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((s, p) => s + (p.byteLength ?? p.length), 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }

  async function saveZip(files, name) {
    const zip = await makeZip(files);
    const a = h('a', null, null, { href: origCreate(zip), download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // =========================================================
  // UI
  // =========================================================
  const host = h('div', 'position:fixed;bottom:16px;right:16px;z-index:2147483647;');
  const root = host.attachShadow({ mode: 'open' });
  const box = h('div',
    'width:380px;background:#111b21;color:#e9edef;border-radius:12px;padding:12px;' +
    'font:14px sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.6);direction:ltr;');

  const mkBtn = (text, color, fn) =>
    h('button', `padding:7px 10px;background:${color};color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:13px;`, text, { onclick: fn });
  const mkCheck = (label) => {
    const w = h('label', 'display:flex;align-items:center;gap:4px;font-size:13px;cursor:pointer;');
    const i = h('input', null, null, { type: 'checkbox', checked: true });
    w.append(i, document.createTextNode(label));
    return { w, i };
  };

  const cS = mkCheck('Stickers'), cI = mkCheck('Images'), cV = mkCheck('Video'), cA = mkCheck('Audio');
  const wants = () => ({ sticker: cS.i.checked, image: cI.i.checked, video: cV.i.checked, audio: cA.i.checked });

  const limitEl = h('input',
    'width:70px;padding:5px;border-radius:6px;border:1px solid #444;background:#0b141a;color:#fff;', null,
    { type: 'number', placeholder: 'Limit', min: 1, title: 'Maximum number of items (empty = all)' });
  const counterEl = h('div', 'margin-top:8px;font-size:12px;color:#25D366;', 'Captured: nothing yet');
  const statusEl = h('div', 'margin-top:4px;font-size:13px;color:#8696a0;', 'Ready. Run Test first.');
  const logEl = h('pre',
    'margin:8px 0 0;max-height:190px;overflow:auto;font-size:11px;white-space:pre-wrap;background:#0b141a;' +
    'padding:6px;border-radius:6px;display:none;');
  const previewEl = h('div', 'margin-top:8px;');

  const bTest = mkBtn('Test', '#2a7de1', () => runTest());
  const bAll = mkBtn('Download all', '#1fa855', () => runAll());
  const bCap = mkBtn('Save captured', '#8e44ad', () => saveCaptured());
  const bStop = mkBtn('Stop', '#c0392b', () => (cancel = true));
  const bCopy = mkBtn('Copy report', '#555', () => {
    navigator.clipboard.writeText(logEl.textContent).then(() => setStatus('Report copied'));
  });
  bStop.style.display = 'none';

  const rowChecks = h('div', 'display:flex;gap:12px;flex-wrap:wrap;margin-bottom:4px;');
  rowChecks.append(cS.w, cI.w, cV.w, cA.w);
  const soundHint = h('div', 'font-size:11px;color:#8696a0;margin-bottom:8px;',
    'Sticker sounds (.ogg) are downloaded together with their stickers automatically.');
  const rowBtns = h('div', 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;');
  rowBtns.append(bTest, bAll, bCap, bStop, limitEl, bCopy);

  box.append(
    h('div', 'font-weight:bold;margin-bottom:8px;', 'WA Channel Downloader'),
    h('div', 'font-size:12px;color:#8696a0;margin-bottom:4px;', 'Formats to download:'),
    rowChecks, soundHint, rowBtns, counterEl, statusEl, logEl, previewEl
  );
  root.append(box);

  const setStatus = (t) => (statusEl.textContent = t);
  const log = (t) => { logEl.style.display = 'block'; logEl.textContent += t + '\n'; logEl.scrollTop = logEl.scrollHeight; };
  const setBusy = (b) => {
    bTest.disabled = bAll.disabled = bCap.disabled = b;
    bStop.style.display = b ? 'inline-block' : 'none';
  };
  onCounters = () => {
    const c = { sticker: 0, image: 0, video: 0, audio: 0 };
    captured.forEach((e) => c[e.cat]++);
    counterEl.textContent = `Captured: stickers ${c.sticker} | images ${c.image} | video ${c.video} | audio ${c.audio}`;
  };

  const mount = () => { if (!host.isConnected && document.body) document.body.appendChild(host); };
  setInterval(mount, 1500);
  mount();

  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.__waDl === 'toggle') {
      box.style.display = box.style.display === 'none' ? 'block' : 'none';
    }
  });

  function addPreview(blob, mime) {
    const url = origCreate(blob);
    let el;
    if (mime.startsWith('video/')) {
      el = h('video', 'width:100%;max-height:200px;border-radius:8px;margin-top:6px;background:#000;', null, { src: url, controls: true, loop: true });
    } else if (mime.startsWith('audio/')) {
      el = h('audio', 'width:100%;margin-top:6px;', null, { src: url, controls: true });
    } else {
      el = h('img', 'max-width:100%;max-height:200px;border-radius:8px;margin-top:6px;', null, { src: url });
    }
    ours.add(el);
    previewEl.append(el);
  }

  async function describe(blob, mime, method, note) {
    let s = `OK  method=${method}  type=${mime}  size=${(blob.size / 1024).toFixed(0)}KB`;
    if (note) s += '  ' + note;
    if (mime === 'image/webp') {
      const an = await isAnimatedWebp(blob);
      s += an === null ? '' : an ? '  animated=yes' : '  animated=NO (static)';
    }
    return s;
  }

  // =========================================================
  // Test
  // =========================================================
  let cancel = false, running = false;

  async function runTest() {
    if (running) return;
    running = true; setBusy(true);
    logEl.textContent = ''; previewEl.replaceChildren();
    setStatus('Testing on the media currently visible. Sound may play briefly.');
    try {
      const sc = findScroller();
      if (!sc) { log('FAIL: message area not found. Open the channel and wait for media to appear.'); return; }
      const items = visibleMedia(sc);
      const nV = items.filter((e) => e.tagName === 'VIDEO').length;
      log(`Visible: video elements ${nV}, image elements ${items.length - nV}, canvas ${sc.querySelectorAll('canvas').length}`);
      log(`Captured so far: ${counterEl.textContent.replace('Captured: ', '')}; MediaSource objects seen: ${mseCount}`);
      items.slice(0, 6).forEach((el, i) =>
        log(`#${i + 1} ${el.tagName} ${el.clientWidth}x${el.clientHeight}  src: ${classify(el)}`));

      let stickerEl = null;
      const firstImg = items.find((e) => e.tagName === 'IMG');
      const firstVid = items.find((e) => e.tagName === 'VIDEO');

      if (firstImg) {
        log('--- Image element test');
        try {
          const r = await withTimeout(resolve(firstImg), 30000);
          const mime = await mimeOf(r.blob);
          log(await describe(r.blob, mime, r.method, `category=${catOf(mime)}`));
          addPreview(r.blob, mime);
          if (catOf(mime) === 'sticker') stickerEl = firstImg;
        } catch (e) { log('FAIL: ' + e.message); }
      }
      if (firstVid) {
        log('--- Video element test');
        try {
          const r = await withTimeout(resolve(firstVid), 60000);
          const mime = await mimeOf(r.blob);
          log(await describe(r.blob, mime, r.method, r.note));
          addPreview(r.blob, mime);
        } catch (e) { log('FAIL: ' + e.message); }
      }

      const probeTarget = stickerEl || firstVid;
      if (probeTarget) {
        log('--- Sticker sound test (taps the sticker and waits for audio)');
        const p = await probeAudio(probeTarget);
        log('Control used: ' + p.control);
        p.all.forEach((d) => log('  candidate: ' + d));
        if (p.entries.length) {
          for (const e of p.entries) {
            log(`OK  audio captured via ${e.via}  type=${e.mime}  size=${(e.blob.size / 1024).toFixed(0)}KB`);
            addPreview(e.blob, e.mime);
          }
        } else {
          log('FAIL: no audio was captured after the tap.');
          log('Recent play() calls:');
          playLog.slice(-6).forEach((l) => log('  ' + l));
        }
      } else {
        log('No sticker or video found on screen to test the sound.');
      }
      setStatus('Test finished. Check the previews: animated? sound? If yes, press Download all.');
    } finally {
      running = false; setBusy(false);
    }
  }

  // =========================================================
  // Download all (scroll up through the channel)
  // =========================================================
  async function runAll() {
    if (running) return;
    running = true; cancel = false; setBusy(true);
    const items = [], seen = new Set(), seenEl = new WeakSet();
    let fails = 0, sounds = 0;
    try {
      const want = wants();
      if (!want.sticker && !want.image && !want.video && !want.audio) { setStatus('Select at least one format.'); return; }
      const sc = findScroller();
      if (!sc) { setStatus('Open the channel and wait for media to appear, then try again.'); return; }
      const max = parseInt(limitEl.value, 10) || Infinity;

      const handle = async () => {
        for (const el of visibleMedia(sc)) {
          if (cancel || items.length >= max) return;
          const src = el.currentSrc || el.src || '';
          if (src ? seen.has(src) : seenEl.has(el)) continue;
          src ? seen.add(src) : seenEl.add(el);
          setStatus(`Processing item ${items.length + 1}${isFinite(max) ? '/' + max : ''}  (failed: ${fails})`);
          try {
            if (el.tagName === 'IMG') {
              const blob = await getBlob(src);
              const mime = await mimeOf(blob);
              const cat = catOf(mime);
              if (!cat) continue;
              if (cat === 'sticker') {
                if (!want.sticker && !want.audio) continue;
                // A sticker's sound is part of the sticker, so always try to
                // grab the .ogg too (even when the Audio checkbox is off).
                const p = await probeAudio(el);
                if (p.entries.length) sounds++;
                const it = {
                  cat,
                  blob: want.sticker ? blob : null,
                  ext: extFor(mime),
                  audio: p.entries.map((e) => ({ blob: e.blob, ext: extFor(e.mime) })),
                };
                items.push(it);
              } else if (want[cat]) {
                items.push({ cat, blob, ext: extFor(mime), audio: [] });
              }
            } else if (want.video) {
              const r = await withTimeout(resolve(el), 90000);
              const mime = (await mimeOf(r.blob)) || 'video/mp4';
              items.push({ cat: 'video', blob: r.blob, ext: r.ext || extFor(mime), audio: [] });
            }
          } catch (e) {
            fails++;
            console.warn('[WA-DL]', e);
          }
        }
      };

      sc.scrollTop = sc.scrollHeight;
      await sleep(1200);
      let stable = 0;
      while (stable < 5 && !cancel && items.length < max) {
        // If WhatsApp navigated away (channel closed, page changed), stop
        // instead of scrolling/clicking on a stale container.
        if (!sc.isConnected) { setStatus('The channel page changed; download stopped.'); break; }
        await handle();
        const hh = sc.scrollHeight;
        sc.scrollTop = Math.max(0, sc.scrollTop - sc.clientHeight * 0.7);
        await sleep(700);
        if (sc.scrollTop === 0) {
          await sleep(1800);
          await handle();
          stable = sc.scrollHeight === hh ? stable + 1 : 0;
        } else stable = 0;
      }

      const files = [];
      const count = { sticker: 0, image: 0, video: 0, audio: 0 };
      let n = 0;
      for (const it of items.reverse()) {
        n++;
        const base = 'wa_' + String(n).padStart(3, '0');
        if (it.blob) { files.push({ name: `${FOLDER[it.cat]}/${base}.${it.ext}`, blob: it.blob }); count[it.cat]++; }
        it.audio.forEach((a, k) => {
          files.push({ name: `audio/${base}${k ? '_' + (k + 1) : ''}.${a.ext}`, blob: a.blob });
          count.audio++;
        });
      }
      if (!files.length) { setStatus('Nothing was collected. Run Test and copy the report.'); return; }
      setStatus(`Building ZIP (${files.length} files)...`);
      await saveZip(files, 'wa_channel_media.zip');
      setStatus(`Done: stickers ${count.sticker} (sounds ${sounds}), images ${count.image}, ` +
        `video ${count.video}, audio ${count.audio}` + (fails ? `, failed ${fails}` : ''));
    } finally {
      running = false; setBusy(false);
    }
  }

  // =========================================================
  // Save everything captured so far (works with manual tapping/scrolling)
  // =========================================================
  async function saveCaptured() {
    if (running) return;
    running = true; setBusy(true);
    try {
      const want = wants();
      const list = captured.filter((c) => want[c.cat]);
      if (!list.length) { setStatus('Nothing captured for the selected formats yet.'); return; }
      const cnt = { sticker: 0, image: 0, video: 0, audio: 0 };
      const files = list.map((c) => ({
        name: `${FOLDER[c.cat]}/wa_${String(++cnt[c.cat]).padStart(3, '0')}.${extFor(c.mime)}`,
        blob: c.blob,
      }));
      setStatus(`Building ZIP (${files.length} files)...`);
      await saveZip(files, 'wa_captured.zip');
      setStatus(`Saved: stickers ${cnt.sticker}, images ${cnt.image}, video ${cnt.video}, audio ${cnt.audio}`);
    } finally {
      running = false; setBusy(false);
    }
  }
})();
