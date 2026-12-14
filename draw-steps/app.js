(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage'), ctx = stage.getContext('2d'), video = $('cam'), sheet = $('sheet'), warp = $('warp'), wctx = warp.getContext('2d');
  var MAX = 1600;
  var APP = window.AndroidApp || null;
  var S = {
    w: 0, h: 0, rgba: null, orig: null, name: 'картинка', mode: 'contour', step: { contour: 0, colors: 0 },
    contour: null, pal: null, layer: document.createElement('canvas'), layerOpaque: false,
    under: 0, grid: false, cell: 50, comparing: false, camera: false, camAlpha: 0.75, locked: false, clean: false, focused: false, token: 0,
    view: { x: 0, y: 0, s: 1, r: 0 }, ids: { contour: 0, colors: 0 }, workers: {}, busy: {}, stream: null, wake: null, torch: false
  };

  function store(key, val) {
    try { if (val === undefined) return localStorage.getItem('ds_' + key); localStorage.setItem('ds_' + key, val); } catch (e) { return null; }
  }

  var toastTimer;
  function toast(text, ms) {
    var t = $('toast');
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, ms || 2600);
  }

  function slug(s) { return s.toLowerCase().replace(/[^\wа-яё\s-]/gi, '').replace(/[\s-]+/g, '_').replace(/^_|_$/g, ''); }

  function setRange(el) { el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min) * 100) + '%'); }
  Array.prototype.forEach.call(document.querySelectorAll('input[type=range]'), function (el) {
    setRange(el);
    el.addEventListener('input', function () { setRange(el); });
  });

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    stage.width = Math.round(innerWidth * dpr);
    stage.height = Math.round(innerHeight * dpr);
    var f = curFocus();
    if (S.focused && f) zoomTo(f);
    else if (S.fitted !== false) fit(); else draw();
  }

  function curFocus() {
    if (S.mode !== 'contour' || !S.contour || S.camera) return null;
    var st = S.contour.steps[S.step.contour];
    return st ? st.focus : null;
  }

  function area() {
    if (S.camera || S.clean) return { x: 0, y: 0, w: innerWidth, h: innerHeight };
    var top = $('top').getBoundingClientRect().bottom, r = sheet.getBoundingClientRect();
    if (innerWidth >= 900) return { x: 0, y: top, w: r.left, h: innerHeight - top };
    return { x: 0, y: top, w: innerWidth, h: r.top - top };
  }

  function fit() {
    if (!S.w) { draw(); return; }
    var a = area(), pad = S.camera ? 0 : 14;
    var s = Math.min((a.w - pad * 2) / S.w, (a.h - pad * 2) / S.h);
    if (!(s > 0)) s = 0.1;
    S.view = { s: s, r: 0, x: a.x + (a.w - S.w * s) / 2, y: a.y + (a.h - S.h * s) / 2 };
    S.fitted = true;
    S.focused = false;
    draw();
  }

  function zoomTo(f) {
    var a = area(), x0 = f[0] * S.w, y0 = f[1] * S.h, rw = (f[2] - f[0]) * S.w, rh = (f[3] - f[1]) * S.h;
    var s = Math.min((a.w - 28) / rw, (a.h - 28) / rh);
    if (!(s > 0)) return;
    var x = a.x + (a.w - rw * s) / 2 - x0 * s, y = a.y + (a.h - rh * s) / 2 - y0 * s;
    function edge(p, lo, len, size) {
      if (size <= len) return lo + (len - size) / 2;
      return Math.min(lo, Math.max(lo + len - size, p));
    }
    S.view = { s: s, r: 0, x: edge(x, a.x, a.w, S.w * s), y: edge(y, a.y, a.h, S.h * s) };
    S.fitted = false;
    S.focused = true;
    draw();
  }

  var raf = 0;
  function draw() {
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = 0; paint(); });
  }

  function paint() {
    var dpr = stage.width / innerWidth;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, stage.width, stage.height);
    if (!S.camera) { ctx.fillStyle = '#101114'; ctx.fillRect(0, 0, stage.width, stage.height); }
    var pinned = !!(S.w && S.camera && S.quad);
    warp.style.display = pinned ? 'block' : 'none';
    if (!S.w) return;
    if (pinned) { paintWarp(); if (S.pin) handles(dpr); return; }
    var v = S.view, c = Math.cos(v.r) * v.s * dpr, s = Math.sin(v.r) * v.s * dpr;
    ctx.setTransform(c, s, -s, c, v.x * dpr, v.y * dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    content(ctx, v.s * dpr);
  }

  function content(c, scale) {
    if (S.comparing) {
      c.globalAlpha = S.camera ? S.camAlpha : 1;
      c.drawImage(S.orig, 0, 0);
      c.globalAlpha = 1;
      drawGrid(c, scale);
      return;
    }
    var la = S.camera ? S.camAlpha : 1;
    if (!S.camera) { c.fillStyle = '#fff'; c.fillRect(0, 0, S.w, S.h); }
    if (S.under > 0) {
      c.globalAlpha = S.layerOpaque ? (S.camera ? S.camAlpha : 1) : S.under * (S.camera ? S.camAlpha : 1);
      c.drawImage(S.orig, 0, 0);
    }
    c.globalAlpha = S.layerOpaque && S.under > 0 ? la * (1 - S.under) : la;
    if (S.layer.width) c.drawImage(S.layer, 0, 0);
    c.globalAlpha = 1;
    drawGrid(c, scale);
  }

  function paintWarp() {
    if (warp.width !== S.w || warp.height !== S.h) {
      warp.width = S.w; warp.height = S.h;
      warp.style.width = S.w + 'px'; warp.style.height = S.h + 'px';
    }
    var q = S.quad;
    wctx.setTransform(1, 0, 0, 1, 0, 0);
    wctx.clearRect(0, 0, S.w, S.h);
    content(wctx, Math.max(0.05, Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) / S.w));
    warp.style.transform = homography(S.w, S.h, q);
  }

  function homography(w, h, q) {
    var x0 = q[0][0], y0 = q[0][1], x1 = q[1][0], y1 = q[1][1], x2 = q[2][0], y2 = q[2][1], x3 = q[3][0], y3 = q[3][1];
    var sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, g = 0, k = 0;
    if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
      var dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, det = dx1 * dy2 - dx2 * dy1;
      if (Math.abs(det) > 1e-9) { g = (sx * dy2 - dx2 * sy) / det; k = (dx1 * sy - sx * dy1) / det; }
    }
    var a = (x1 - x0 + g * x1) / w, b = (x3 - x0 + k * x3) / h, d = (y1 - y0 + g * y1) / w, e = (y3 - y0 + k * y3) / h;
    return 'matrix3d(' + [a, d, 0, g / w, b, e, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1].join(',') + ')';
  }

  function handles(dpr) {
    var q = S.quad;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.beginPath();
    q.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    ctx.closePath();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    q.forEach(function (p) {
      ctx.beginPath(); ctx.arc(p[0], p[1], 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.stroke();
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.beginPath(); ctx.arc(p[0], p[1], 2.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    });
  }

  function startQuad() {
    var v = S.view, c = Math.cos(v.r) * v.s, s = Math.sin(v.r) * v.s;
    if (!S.fitted) return [[0, 0], [S.w, 0], [S.w, S.h], [0, S.h]].map(function (p) { return [v.x + p[0] * c - p[1] * s, v.y + p[0] * s + p[1] * c]; });
    var top = $('camtop').getBoundingClientRect().bottom + 24, bottom = sheet.getBoundingClientRect().top - 24;
    if (!(bottom - top > 120)) { top = 40; bottom = innerHeight - 40; }
    var aw = innerWidth - 56, ah = bottom - top, k = Math.min(aw / S.w, ah / S.h), w = S.w * k, h = S.h * k;
    var x = (innerWidth - w) / 2, y = top + (ah - h) / 2;
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }

  function moveQuad(o, g) {
    var k = g.n === 2 ? g.d / o.d : 1, r = g.n === 2 ? g.a - o.a : 0, cs = Math.cos(r), sn = Math.sin(r);
    S.quad = S.quad.map(function (p) {
      var dx = p[0] - o.cx, dy = p[1] - o.cy;
      return [g.cx + k * (dx * cs - dy * sn), g.cy + k * (dx * sn + dy * cs)];
    });
  }

  function pinUi() { $('camPin').classList.toggle('on', !!S.pin); }

  function drawGrid(ctx, scale) {
    if (!S.grid) return;
    var c = Math.max(4, S.cell);
    for (var pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      var i = 0, x, y;
      for (x = 0; x <= S.w + 0.5; x += c, i++) if ((i % 5 === 0) === (pass === 1)) { ctx.moveTo(x, 0); ctx.lineTo(x, S.h); }
      i = 0;
      for (y = 0; y <= S.h + 0.5; y += c, i++) if ((i % 5 === 0) === (pass === 1)) { ctx.moveTo(0, y); ctx.lineTo(S.w, y); }
      ctx.strokeStyle = pass ? 'rgba(0,150,255,0.9)' : 'rgba(0,150,255,0.6)';
      ctx.lineWidth = (pass ? 2 : 1) / scale;
      ctx.stroke();
    }
  }

  function readFile(file) {
    if (!file || !/^image\//.test(file.type || 'image/')) { toast('Нужна картинка JPG, PNG или WEBP'); return; }
    S.name = slug((file.name || 'картинка').replace(/\.[^.]+$/, '')) || 'картинка';
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () { URL.revokeObjectURL(url); setSource(img, img.naturalWidth, img.naturalHeight); };
    img.onerror = function () { URL.revokeObjectURL(url); toast('Не получилось открыть картинку, попробуй другую'); };
    img.src = url;
  }

  function setSource(img, iw, ih) {
    S.src = img; S.srcW = iw; S.srcH = ih; S.base = S.name; S.split = 1; S.part = 0;
    var k = Math.min(1, 320 / Math.max(iw, ih)), th = document.createElement('canvas');
    th.width = Math.max(1, Math.round(iw * k)); th.height = Math.max(1, Math.round(ih * k));
    th.getContext('2d').drawImage(img, 0, 0, th.width, th.height);
    S.thumb = th.toDataURL('image/jpeg', 0.8);
    var rk = Math.min(1, 600 / Math.max(iw, ih)), rc = document.createElement('canvas');
    rc.width = Math.max(1, Math.round(iw * rk)); rc.height = Math.max(1, Math.round(ih * rk));
    var r2 = rc.getContext('2d', { willReadFrequently: true });
    r2.fillStyle = '#fff'; r2.fillRect(0, 0, rc.width, rc.height);
    r2.imageSmoothingQuality = 'high';
    r2.drawImage(img, 0, 0, rc.width, rc.height);
    S.ref = { rgba: new Uint8Array(r2.getImageData(0, 0, rc.width, rc.height).data.buffer), w: rc.width, h: rc.height };
    splitUi();
    setImage(img, iw, ih);
  }

  function layout(n) {
    if (n === 2) return S.srcW >= S.srcH ? [2, 1] : [1, 2];
    if (n === 4) return [2, 2];
    if (n === 9) return [3, 3];
    return [1, 1];
  }

  function partName(i) {
    var g = layout(S.split), c = i % g[0], r = Math.floor(i / g[0]);
    var v = g[1] === 1 ? '' : g[1] === 2 ? ['верх', 'низ'][r] : ['верх', 'середина', 'низ'][r];
    var h = g[0] === 1 ? '' : g[0] === 2 ? ['лево', 'право'][c] : ['лево', 'центр', 'право'][c];
    return v && h ? v + '-' + h : v || h;
  }

  function showPart(i) {
    if (!S.src) return;
    var g = layout(S.split);
    S.part = Math.max(0, Math.min(g[0] * g[1] - 1, i));
    var c = S.part % g[0], r = Math.floor(S.part / g[0]);
    var x0 = Math.round(c * S.srcW / g[0]), x1 = Math.round((c + 1) * S.srcW / g[0]);
    var y0 = Math.round(r * S.srcH / g[1]), y1 = Math.round((r + 1) * S.srcH / g[1]);
    S.name = S.split > 1 ? S.base + '_часть' + (S.part + 1) : S.base;
    splitUi();
    if (S.split === 1) { setImage(S.src, S.srcW, S.srcH); return; }
    var cv = document.createElement('canvas');
    cv.width = x1 - x0; cv.height = y1 - y0;
    cv.getContext('2d').drawImage(S.src, x0, y0, cv.width, cv.height, 0, 0, cv.width, cv.height);
    setImage(cv, cv.width, cv.height);
  }

  function splitUi() {
    Array.prototype.forEach.call(document.querySelectorAll('#split button'), function (b) { b.classList.toggle('on', +b.dataset.n === S.split); });
    var box = $('parts'), g = layout(S.split);
    box.classList.toggle('hidden', S.split === 1 || !S.thumb);
    if (S.split === 1 || !S.thumb) { box.innerHTML = ''; return; }
    box.style.backgroundImage = 'url(' + S.thumb + ')';
    box.style.aspectRatio = S.srcW + ' / ' + S.srcH;
    box.style.width = 'min(100%, ' + Math.round(250 * S.srcW / S.srcH) + 'px)';
    box.style.gridTemplateColumns = 'repeat(' + g[0] + ', 1fr)';
    box.style.gridTemplateRows = 'repeat(' + g[1] + ', 1fr)';
    box.innerHTML = '';
    for (var i = 0; i < g[0] * g[1]; i++) {
      var b = document.createElement('button');
      b.textContent = i + 1;
      b.dataset.i = i;
      if (i === S.part) b.className = 'on';
      box.appendChild(b);
    }
  }

  function setImage(src, iw, ih) {
    var k = Math.min(1, MAX / Math.max(iw, ih)), w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    var cur = src, cw = iw, ch = ih;
    while (cw / 2 > w) {
      var half = document.createElement('canvas');
      half.width = Math.round(cw / 2); half.height = Math.round(ch / 2);
      half.getContext('2d').drawImage(cur, 0, 0, half.width, half.height);
      cur = half; cw = half.width; ch = half.height;
    }
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var c2 = cv.getContext('2d', { willReadFrequently: true });
    c2.fillStyle = '#fff'; c2.fillRect(0, 0, w, h);
    c2.imageSmoothingQuality = 'high';
    c2.drawImage(cur, 0, 0, w, h);
    S.orig = cv; S.w = w; S.h = h; S.token++; S.quad = null; S.pin = false; pinUi();
    S.rgba = new Uint8Array(c2.getImageData(0, 0, w, h).data.buffer);
    S.contour = null; S.pal = null; S.colorsFor = -1; S.step = { contour: 0, colors: 0 };
    S.layer.width = 0;
    document.body.classList.add('loaded');
    if (innerWidth < 900) setSheet(true);
    $('palette').innerHTML = '';
    run('contour');
    refresh();
    fit();
  }

  function worker(kind) {
    if (kind === 'colors' && S.busy[kind] && S.workers[kind]) { S.workers[kind].terminate(); S.workers[kind] = null; }
    if (!S.workers[kind]) {
      var wk = new Worker('worker.js');
      wk.onmessage = onResult;
      wk.onerror = function () { S.busy[kind] = false; busy(); toast('Ошибка обработки'); };
      S.workers[kind] = wk;
    }
    return S.workers[kind];
  }

  function run(kind) {
    if (!S.rgba) return;
    var id = ++S.ids[kind], wk = worker(kind), copy = S.rgba.slice();
    S.busy[kind] = true;
    busy();
    wk.postMessage({ type: kind, id: id, token: S.token, rgba: copy, w: S.w, h: S.h, detail: +$('detail').value, k: +$('k').value, ref: kind === 'colors' && S.split > 1 ? S.ref : null }, [copy.buffer]);
  }

  function busy(text) {
    $('busyText').textContent = text || 'Обработка…';
    $('busy').classList.toggle('hidden', !(S.busy.contour || S.busy.colors));
  }

  function onResult(e) {
    var m = e.data;
    if (m.type === 'log') { console.log(m.text); return; }
    var kind = m.type === 'error' || m.type === 'progress' ? m.kind : m.type;
    if (m.id !== S.ids[kind]) return;
    if (m.type === 'progress') { busy(m.text); return; }
    S.busy[kind] = false;
    busy();
    if (m.type === 'error') { toast('Ошибка обработки, попробуй другие настройки'); return; }
    if (kind === 'contour') {
      S.contour = { renders: m.renders, steps: m.steps, rw: m.rw, rh: m.rh };
      console.log('contour', m.ai ? 'ai' : 'plain', 'faces', m.faces, 'ms', m.ms);
      if (S.colorsFor !== S.token) { S.colorsFor = S.token; run('colors'); }
    } else { S.pal = m.pal; fillPalette(); }
    S.step[kind] = Math.min(S.step[kind], count(kind) - 1);
    if (kind === S.mode) refresh();
  }

  function count(mode) {
    if (mode === 'contour') return S.contour ? S.contour.renders.length : 0;
    return S.pal ? Colors.stepCount(S.pal) : 0;
  }

  function titles(mode, i) {
    if (mode === 'contour') { var st = S.contour.steps[i]; return [st.title, st.hint]; }
    return Colors.stepTitle(S.pal, i);
  }

  function camColors(i) {
    var w = S.w, h = S.h, n = w * h, out = new Uint8ClampedArray(n * 4), L = S.pal.labels, sw = S.pal.swatches, k, p;
    var sc = S.quad ? Math.hypot(S.quad[1][0] - S.quad[0][0], S.quad[1][1] - S.quad[0][1]) / w : S.view.s;
    var r = Math.max(1, Math.round(1.2 / Math.max(0.05, sc))), src = new Uint8Array(n), col = null;
    if (i === 0) { for (k = 0; k < n; k++) if (S.pal.border[k]) src[k] = 1; }
    else { col = sw[i - 1].rgb; for (k = 0; k < n; k++) if (L[k] === i - 1) src[k] = 1; }
    var inner = Core.dilateBox(src, w, h, 2 * r + 1), outer = Core.dilateBox(src, w, h, 4 * r + 1);
    for (k = 0; k < n; k++) {
      p = k * 4;
      if (col && src[k]) { out[p] = col[0]; out[p + 1] = col[1]; out[p + 2] = col[2]; out[p + 3] = 110; }
      else if (inner[k]) { out[p] = out[p + 1] = out[p + 2] = 25; out[p + 3] = 255; }
      else if (outer[k]) { out[p] = out[p + 1] = out[p + 2] = 245; out[p + 3] = 230; }
    }
    return out;
  }

  function renderStep(mode, i, cam) {
    var cv = document.createElement('canvas');
    cv.width = S.w; cv.height = S.h;
    var c2 = cv.getContext('2d'), data;
    if (mode === 'contour') {
      var C = S.contour, tmp = document.createElement('canvas');
      data = C.renders[i];
      tmp.width = C.rw; tmp.height = C.rh;
      tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, C.rw * C.rh * 4), C.rw, C.rh), 0, 0);
      c2.imageSmoothingEnabled = true;
      c2.imageSmoothingQuality = 'high';
      c2.drawImage(tmp, 0, 0, S.w, S.h);
      return cv;
    }
    data = cam && i < count('colors') - 1 ? camColors(i) : Colors.render(S.pal, S.w, S.h, i);
    c2.putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, S.w * S.h * 4), S.w, S.h), 0, 0);
    if (i === 0) {
      var f = Math.max(1, Math.max(S.w, S.h) / 1000);
      c2.textAlign = 'center';
      c2.textBaseline = 'middle';
      S.pal.numbers.forEach(function (nb) {
        var px = Math.round(Math.min(14, Math.max(8, nb[3] * 0.95)) * f), c = S.pal.swatches[nb[2] - 1].rgb;
        c2.fillStyle = cam ? '#111' : '#5a5a5a';
        c2.strokeStyle = 'rgba(255,255,255,0.9)';
        c2.font = '600 ' + px + 'px system-ui, sans-serif';
        if (cam) { c2.lineWidth = Math.max(2, px / 4); c2.strokeText(String(nb[2]), nb[0], nb[1] + 0.5); }
        c2.fillText(String(nb[2]), nb[0], nb[1] + 0.5);
      });
    }
    return cv;
  }

  function fillPalette() {
    var box = $('palette');
    box.innerHTML = '';
    S.pal.swatches.forEach(function (sw, i) {
      var row = document.createElement('div');
      row.className = 'pal';
      row.innerHTML = '<span class="n">' + (i + 1) + '</span><i style="background:' + sw.hex + '"></i><div><b></b><span>' + sw.hex + ' · ' + sw.percent.toFixed(1) + '%</span></div>';
      row.querySelector('b').textContent = sw.name;
      row.addEventListener('click', function () { goto(i + 1); });
      box.appendChild(row);
    });
  }

  function refresh() {
    var mode = S.mode, contour = mode === 'contour';
    Array.prototype.forEach.call(document.querySelectorAll('#modes button'), function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
    $('contourBox').classList.toggle('hidden', !contour);
    $('colorsBox').classList.toggle('hidden', contour);
    if (!S.w) return;
    var n = count(mode), dots = $('dots');
    if (!n) {
      $('stepno').textContent = 'ОБРАБОТКА';
      $('title').textContent = 'Готовлю шаги…';
      $('hint').textContent = 'Это займёт пару секунд';
      $('chip').classList.add('hidden');
      $('prev').disabled = $('next').disabled = $('miniPrev').disabled = $('miniNext').disabled = true;
      $('miniLabel').textContent = 'Готовлю шаги…';
      dots.innerHTML = '';
      S.layer.width = 0;
      draw();
      return;
    }
    var i = S.step[mode], t = titles(mode, i);
    $('stepno').textContent = (S.split > 1 ? 'ЧАСТЬ ' + (S.part + 1) + '/' + S.split + ' · ' : '') + 'ШАГ ' + (i + 1) + ' ИЗ ' + n;
    $('title').textContent = t[0];
    $('hint').textContent = t[1];
    $('prev').disabled = $('miniPrev').disabled = i === 0;
    $('next').disabled = $('miniNext').disabled = i === n - 1;
    $('miniLabel').textContent = (i + 1) + '/' + n + ' · ' + t[0];
    dots.innerHTML = '';
    for (var d = 0; d < n; d++) {
      var dot = document.createElement('i');
      dot.className = d === i ? 'on' : d < i ? 'done' : '';
      dot.dataset.i = d;
      dots.appendChild(dot);
    }
    var sw = !contour && i > 0 && i <= S.pal.swatches.length ? S.pal.swatches[i - 1] : null;
    $('chip').classList.toggle('hidden', !sw);
    if (sw) {
      $('chipColor').style.background = sw.hex;
      $('chipHex').textContent = sw.hex;
      $('chipPct').textContent = sw.percent.toFixed(1) + '% рисунка';
    }
    Array.prototype.forEach.call(document.querySelectorAll('.pal'), function (row, idx) {
      var on = !!sw && idx === i - 1;
      row.classList.toggle('on', on);
      if (on && !sheet.classList.contains('collapsed')) row.scrollIntoView({ block: 'nearest' });
    });
    var cam = S.camera && !contour && i < n - 1;
    S.layer = renderStep(mode, i, cam);
    S.layerOpaque = !contour && !cam;
    var focus = contour ? S.contour.steps[i].focus : null;
    if (!S.camera && focus && (S.fitted || S.focused)) zoomTo(focus);
    else if (!S.camera && S.focused) fit();
    else draw();
  }

  function goto(i) {
    var n = count(S.mode);
    if (!n) return;
    S.step[S.mode] = Math.max(0, Math.min(n - 1, i));
    refresh();
  }

  function setMode(mode) {
    if (!S.w || mode === S.mode) return;
    S.mode = mode;
    refresh();
  }

  function composed(mode, i) {
    var cv = document.createElement('canvas');
    cv.width = S.w; cv.height = S.h;
    var c2 = cv.getContext('2d'), layer = renderStep(mode, i), opaque = mode === 'colors';
    c2.fillStyle = '#fff'; c2.fillRect(0, 0, S.w, S.h);
    if (S.under > 0) { c2.globalAlpha = opaque ? 1 : S.under; c2.drawImage(S.orig, 0, 0); }
    c2.globalAlpha = opaque && S.under > 0 ? 1 - S.under : 1;
    c2.drawImage(layer, 0, 0);
    c2.globalAlpha = 1;
    drawGrid(c2, 1);
    return cv;
  }

  function fileName(mode, i) {
    var n = i + 1;
    return S.name + '_' + (mode === 'contour' ? 'контур' : 'покраска') + '_' + (n < 10 ? '0' : '') + n + '_' + slug(titles(mode, i)[0]) + '.png';
  }

  function toBlob(cv) {
    return new Promise(function (res) { cv.toBlob(res, 'image/png'); });
  }

  function deliver(blob, name) {
    if (APP) {
      return new Promise(function (res) {
        var r = new FileReader();
        r.onload = function () {
          var dir = APP.save(String(r.result).split(',')[1], name, blob.type || 'application/octet-stream');
          res(dir ? 'Сохранено в ' + dir : 'Не получилось сохранить');
        };
        r.readAsDataURL(blob);
      });
    }
    var file;
    try { file = new File([blob], name, { type: blob.type }); } catch (e) { file = null; }
    var mobile = matchMedia('(pointer: coarse)').matches;
    if (mobile && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: name }).catch(function (e) {
        if (e && e.name !== 'AbortError') download(blob, name);
      });
    }
    download(blob, name);
    return Promise.resolve();
  }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  function saveStep() {
    if (!count(S.mode)) return;
    var i = S.step[S.mode], name = fileName(S.mode, i);
    toBlob(composed(S.mode, i)).then(function (b) { return deliver(b, name); }).then(function (msg) { toast(msg || 'Сохранено', 3000); });
  }

  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) { var c = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function zip(files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, size, true);
      h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, name, f.data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true);
      c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(c.buffer, name);
      offset += 30 + name.length + size;
    });
    var csize = central.reduce(function (a, b) { return a + b.byteLength; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end.buffer]), { type: 'application/zip' });
  }

  function saveAll() {
    if (!S.contour || !S.pal || S.busy.contour || S.busy.colors) { toast('Подожди пару секунд, шаги ещё считаются'); return; }
    toast('Собираю архив…', 10000);
    var jobs = [];
    ['contour', 'colors'].forEach(function (mode) {
      for (var i = 0; i < count(mode); i++) {
        (function (mode, i) {
          jobs.push(toBlob(composed(mode, i)).then(function (b) { return b.arrayBuffer(); })
            .then(function (buf) { return { name: fileName(mode, i), data: new Uint8Array(buf) }; }));
        })(mode, i);
      }
    });
    Promise.all(jobs).then(function (files) {
      return deliver(zip(files), S.name + '_шаги.zip').then(function (msg) { toast(msg || 'Готово: ' + files.length + ' файлов', 3000); });
    });
  }

  function setCompare(on) {
    if (S.comparing === on || !S.w) return;
    S.comparing = on;
    $('badge').classList.toggle('hidden', !on);
    draw();
  }

  function startCamera() {
    if (!S.w) { toast('Сначала выбери картинку'); return; }
    if (!window.isSecureContext) { toast('Камера работает только по https'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Этот браузер не даёт доступ к камере'); return; }
    openStream()
      .then(function () {
        var stream = S.stream;
        S.camera = true;
        S.locked = false;
        lockUi();
        document.body.classList.add('camera');
        setSheet(true);
        fit();
        refresh();
        keepAwake();
        torchUi();
        backCams().then(function (c) { S.cams = c; $('camSwitch').classList.toggle('hidden', c.length < 2); });
        if (store('camtip2') !== '1') $('camtip').classList.remove('hidden');
      })
      .catch(function (e) {
        var denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
        toast(denied ? (APP ? 'Нет доступа к камере. Разреши камеру в настройках приложения' : 'Нет доступа к камере. Разреши камеру для этого сайта в настройках браузера') : 'Не удалось включить камеру', 4500);
      });
  }

  function torchUi() {
    var track = S.stream && S.stream.getVideoTracks()[0], caps = track && track.getCapabilities ? track.getCapabilities() : {};
    S.torch = false;
    $('camTorch').classList.remove('on');
    $('camTorch').classList.toggle('hidden', !caps.torch);
  }

  function backCams() {
    if (!navigator.mediaDevices.enumerateDevices) return Promise.resolve([]);
    return navigator.mediaDevices.enumerateDevices().then(function (list) {
      return list.filter(function (d) { return d.kind === 'videoinput' && !/front|user|передн|фронт/i.test(d.label || ''); });
    }).catch(function () { return []; });
  }

  function openStream() {
    var id = store('camId'), size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    var back = Object.assign({ facingMode: { ideal: 'environment' } }, size);
    return navigator.mediaDevices.getUserMedia({ video: id ? Object.assign({ deviceId: { exact: id } }, size) : back, audio: false })
      .catch(function (e) {
        if (!id) throw e;
        store('camId', '');
        return navigator.mediaDevices.getUserMedia({ video: back, audio: false });
      })
      .then(function (stream) {
        S.stream = stream;
        video.srcObject = stream;
        var p = video.play();
        if (p && p.catch) p.catch(function () {});
      });
  }

  function closeStream() {
    if (S.stream) S.stream.getTracks().forEach(function (t) { t.stop(); });
    S.stream = null;
    video.srcObject = null;
  }

  function stopCamera() {
    closeStream();
    if (APP) APP.camera(false);
    S.camera = false;
    S.pin = false;
    pinUi();
    S.torch = false;
    $('camTorch').classList.remove('on');
    document.body.classList.remove('camera');
    if (S.wake) { S.wake.release().catch(function () {}); S.wake = null; }
    fit();
    refresh();
  }

  function keepAwake() {
    if (APP && S.camera) APP.camera(true);
    if (!('wakeLock' in navigator) || !S.camera) return;
    navigator.wakeLock.request('screen').then(function (w) { S.wake = w; }).catch(function () {});
  }

  function lockUi() {
    $('camLock').classList.toggle('on', S.locked);
    $('lockArc').setAttribute('d', S.locked ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 8 0');
  }

  var pointers = new Map(), gesture = null, lastTap = 0;
  function toImage(px, py, v) {
    var dx = px - v.x, dy = py - v.y, c = Math.cos(-v.r), s = Math.sin(-v.r);
    return { x: (dx * c - dy * s) / v.s, y: (dx * s + dy * c) / v.s };
  }
  function place(ix, iy, px, py) {
    var v = S.view, c = Math.cos(v.r) * v.s, s = Math.sin(v.r) * v.s;
    v.x = px - (ix * c - iy * s);
    v.y = py - (ix * s + iy * c);
  }
  function snapshot() {
    var pts = Array.from(pointers.values());
    if (pts.length === 1) return { cx: pts[0].x, cy: pts[0].y, d: 1, a: 0, n: 1 };
    var a = pts[0], b = pts[1];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(b.x - a.x, b.y - a.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), n: 2 };
  }
  stage.addEventListener('pointerdown', function (e) {
    if (!S.w) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture = snapshot();
    S.drag = -1;
    if (pointers.size === 1 && S.camera && S.quad && S.pin) {
      var best = 70;
      S.quad.forEach(function (p, i) { var d = Math.hypot(p[0] - e.clientX, p[1] - e.clientY); if (d < best) { best = d; S.drag = i; } });
    }
    if (pointers.size === 1) {
      var now = Date.now();
      if (now - lastTap < 300 && !S.locked && !S.pin) {
        if (S.quad) { S.quad = null; toast('Углы сброшены', 1500); }
        fit();
      }
      lastTap = now;
    }
  });
  stage.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (S.locked || !gesture) return;
    var g = snapshot();
    if (g.n !== gesture.n) { gesture = g; S.drag = -1; return; }
    if (S.camera && S.quad) {
      if (g.n === 1 && S.drag >= 0) { var p = S.quad[S.drag]; p[0] += g.cx - gesture.cx; p[1] += g.cy - gesture.cy; }
      else moveQuad(gesture, g);
      gesture = g;
      draw();
      return;
    }
    var v = S.view, anchor = toImage(gesture.cx, gesture.cy, v);
    if (g.n === 2) {
      v.s = Math.max(0.03, Math.min(40, v.s * g.d / gesture.d));
      if (S.camera) v.r += g.a - gesture.a;
    }
    place(anchor.x, anchor.y, g.cx, g.cy);
    gesture = g;
    S.fitted = false;
    S.focused = false;
    draw();
  });
  function up(e) {
    pointers.delete(e.pointerId);
    gesture = pointers.size ? snapshot() : null;
  }
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (!S.w || S.locked) return;
    if (S.camera && S.quad) {
      moveQuad({ cx: e.clientX, cy: e.clientY, d: 1, a: 0, n: 2 }, { cx: e.clientX, cy: e.clientY, d: Math.pow(1.0015, -e.deltaY), a: 0, n: 2 });
      draw();
      return;
    }
    var v = S.view, anchor = toImage(e.clientX, e.clientY, v);
    v.s = Math.max(0.03, Math.min(40, v.s * Math.pow(1.0015, -e.deltaY)));
    place(anchor.x, anchor.y, e.clientX, e.clientY);
    S.fitted = false;
    S.focused = false;
    draw();
  }, { passive: false });

  $('open').onclick = $('open2').onclick = function () { $('file').click(); };
  $('file').onchange = function () { if (this.files[0]) readFile(this.files[0]); this.value = ''; };
  Array.prototype.forEach.call(document.querySelectorAll('#modes button'), function (b) { b.onclick = function () { setMode(b.dataset.mode); }; });
  $('prev').onclick = function () { goto(S.step[S.mode] - 1); };
  $('next').onclick = function () { goto(S.step[S.mode] + 1); };
  $('dots').onclick = function (e) { if (e.target.dataset.i) goto(+e.target.dataset.i); };
  function setSheet(collapsed) {
    sheet.classList.toggle('collapsed', collapsed);
    $('moreBtn').textContent = collapsed ? 'Настройки' : 'Скрыть';
    if (S.fitted) setTimeout(fit, 30);
  }
  $('grip').onclick = $('moreBtn').onclick = function () { setSheet(!sheet.classList.contains('collapsed')); };
  function setClean(on) {
    S.clean = on;
    document.body.classList.toggle('clean', on);
    setTimeout(function () {
      var f = curFocus();
      if (S.focused && f) zoomTo(f);
      else if (S.fitted) fit();
      else draw();
    }, 30);
  }
  $('hideUi').onclick = $('camHide').onclick = function () { setClean(true); };
  $('miniShow').onclick = function () { setClean(false); };
  $('miniPrev').onclick = function () { goto(S.step[S.mode] - 1); };
  $('miniNext').onclick = function () { goto(S.step[S.mode] + 1); };

  var timers = {};
  function later(kind) { clearTimeout(timers[kind]); timers[kind] = setTimeout(function () { run(kind); }, 350); }
  $('detail').oninput = function () { $('detailV').textContent = this.value; store('detail3', this.value); later('contour'); };
  $('k').oninput = function () { $('kV').textContent = this.value; store('k1', this.value); later('colors'); };
  Array.prototype.forEach.call(document.querySelectorAll('#split button'), function (b) {
    b.onclick = function () {
      if (!S.src) { toast('Сначала выбери картинку'); return; }
      if (+b.dataset.n === S.split) return;
      S.split = +b.dataset.n;
      showPart(0);
      if (S.split > 1) toast('Раздели холст на ' + S.split + (S.split === 9 ? ' равных частей' : ' равные части') + '. Сейчас часть 1: ' + partName(0), 3500);
    };
  });
  $('parts').onclick = function (e) {
    var i = e.target.dataset.i;
    if (i === undefined || +i === S.part) return;
    showPart(+i);
    toast('Часть ' + (+i + 1) + ': ' + partName(+i), 1800);
  };
  $('under').oninput = function () { S.under = this.value / 100; $('underV').textContent = this.value + '%'; draw(); };
  $('grid').onchange = function () { S.grid = this.checked; draw(); };
  $('cell').oninput = function () { S.cell = +this.value; $('cellV').textContent = this.value; store('cell', this.value); draw(); };
  $('fit').onclick = fit;
  $('save').onclick = saveStep;
  $('saveAll').onclick = saveAll;
  $('chipHex').onclick = function () {
    var t = this.textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast('Скопировано ' + t); }).catch(function () {});
  };
  var cmp = $('compare');
  cmp.addEventListener('pointerdown', function (e) { e.preventDefault(); setCompare(true); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { cmp.addEventListener(ev, function () { setCompare(false); }); });
  cmp.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  $('camera').onclick = startCamera;
  $('camExit').onclick = stopCamera;
  $('camAlpha').oninput = function () { S.camAlpha = this.value / 100; store('camAlpha', this.value); draw(); };
  $('camLock').onclick = function () {
    S.locked = !S.locked;
    if (S.locked && S.pin) { S.pin = false; pinUi(); draw(); }
    lockUi();
    toast(S.locked ? 'Рисунок закреплён' : 'Рисунок можно двигать', 1500);
  };
  $('camPin').onclick = function () {
    if (!S.w) return;
    if (S.pin) {
      S.pin = false;
      toast('Рисунок растянут по углам холста. Двойное касание сбросит углы', 3000);
      if (S.mode === 'colors') refresh();
    } else {
      if (!S.quad) S.quad = startQuad();
      S.pin = true;
      S.locked = false;
      lockUi();
      toast('Перетащи 4 круга на 4 угла холста. Потом нажми эту кнопку ещё раз', 4000);
    }
    pinUi();
    draw();
  };
  $('camSwitch').onclick = function () {
    var cams = S.cams || [];
    if (cams.length < 2) return;
    var track = S.stream && S.stream.getVideoTracks()[0], cur = track && track.getSettings ? track.getSettings().deviceId : null, i = 0;
    cams.forEach(function (c, j) { if (c.deviceId === cur) i = j; });
    var j = (i + 1) % cams.length;
    store('camId', cams[j].deviceId);
    closeStream();
    openStream().then(function () { torchUi(); toast('Камера ' + (j + 1) + ' из ' + cams.length, 1500); })
      .catch(function () { store('camId', ''); toast('Эта камера не включилась'); openStream().then(torchUi).catch(function () {}); });
  };
  $('camTorch').onclick = function () {
    var track = S.stream && S.stream.getVideoTracks()[0];
    if (!track) return;
    S.torch = !S.torch;
    track.applyConstraints({ advanced: [{ torch: S.torch }] }).catch(function () { S.torch = false; });
    this.classList.toggle('on', S.torch);
  };
  $('camtipOk').onclick = function () { $('camtip').classList.add('hidden'); store('camtip2', '1'); };

  document.addEventListener('visibilitychange', function () {
    if (!S.camera) return;
    if (document.hidden) { closeStream(); return; }
    openStream().then(keepAwake).catch(function () { stopCamera(); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    if (e.key === 'ArrowLeft') { goto(S.step[S.mode] - 1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { goto(S.step[S.mode] + 1); e.preventDefault(); }
    else if (e.key === ' ') { if (!e.repeat) setCompare(true); e.preventDefault(); }
  });
  document.addEventListener('keyup', function (e) { if (e.key === ' ') setCompare(false); });

  var drop = document.querySelector('.drop');
  window.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('hot'); });
  window.addEventListener('dragleave', function (e) { if (!e.relatedTarget) drop.classList.remove('hot'); });
  window.addEventListener('drop', function (e) {
    e.preventDefault();
    drop.classList.remove('hot');
    var f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) readFile(f);
  });
  window.addEventListener('paste', function (e) {
    var items = (e.clipboardData && e.clipboardData.items) || [];
    for (var i = 0; i < items.length; i++) if (items[i].type.indexOf('image/') === 0) { readFile(items[i].getAsFile()); return; }
  });

  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; $('install').classList.remove('hidden'); });
  $('install').onclick = function () { if (installEvt) { installEvt.prompt(); installEvt = null; this.classList.add('hidden'); } };
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone) $('iosHint').classList.remove('hidden');
  if (!APP && /Android/i.test(navigator.userAgent)) $('apk').classList.remove('hidden');

  [['detail', 'detailV', 'detail3'], ['k', 'kV', 'k1'], ['cell', 'cellV', 'cell'], ['camAlpha', null, 'camAlpha']].forEach(function (p) {
    var v = store(p[2]);
    if (v === null || v === undefined) return;
    $(p[0]).value = v;
    setRange($(p[0]));
    if (p[1]) $(p[1]).textContent = v;
  });
  S.cell = +$('cell').value;
  S.camAlpha = $('camAlpha').value / 100;

  window.addEventListener('resize', resize);
  if (!APP && 'serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
    if (!self.crossOriginIsolated) {
      var reload = function () {
        var n = +(sessionStorage.getItem('coi') || 0);
        if (n > 1 || S.w) return;
        sessionStorage.setItem('coi', n + 1);
        location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', reload);
      if (navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(function (r) { if (r.active && r.active.state === 'activated') reload(); });
    }
  }
  function back() {
    if (!$('camtip').classList.contains('hidden')) { $('camtip').classList.add('hidden'); return true; }
    if (S.clean) { setClean(false); return true; }
    if (S.camera) { stopCamera(); return true; }
    if (S.w && innerWidth < 900 && !sheet.classList.contains('collapsed')) { setSheet(true); return true; }
    return false;
  }
  function openShared(url) {
    fetch(url).then(function (r) { if (!r.ok) throw new Error(); return r.blob(); })
      .then(function (b) { readFile(new File([b], 'картинка', { type: b.type || 'image/jpeg' })); })
      .catch(function () { toast('Не получилось открыть картинку'); });
  }
  window.DrawSteps = { S: S, setImage: setImage, showPart: showPart, goto: goto, setMode: setMode, fit: fit, startCamera: startCamera, stopCamera: stopCamera, composed: composed, back: back, openShared: openShared, setClean: setClean };
  resize();
})();
