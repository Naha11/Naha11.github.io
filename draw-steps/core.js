'use strict';

var Core = (function () {
  var LIN = new Float32Array(256);
  for (var i = 0; i < 256; i++) {
    var v = i / 255;
    LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function labF(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }

  function rgbToLab(r, g, b) {
    var R = LIN[r | 0], G = LIN[g | 0], B = LIN[b | 0];
    var X = (0.412453 * R + 0.35758 * G + 0.180423 * B) / 0.950456;
    var Y = 0.212671 * R + 0.71516 * G + 0.072169 * B;
    var Z = (0.019334 * R + 0.119193 * G + 0.950227 * B) / 1.088754;
    var fy = labF(Y);
    var L = Y > 0.008856 ? 116 * fy - 16 : 903.3 * Y;
    return [L, 500 * (labF(X) - fy), 200 * (fy - labF(Z))];
  }

  function linFloat(v) {
    v = Math.max(0, Math.min(255, v)) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function labImage(src, n) {
    var out = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var R = linFloat(src[i * 3]), G = linFloat(src[i * 3 + 1]), B = linFloat(src[i * 3 + 2]);
      var X = (0.412453 * R + 0.35758 * G + 0.180423 * B) / 0.950456;
      var Y = 0.212671 * R + 0.71516 * G + 0.072169 * B;
      var Z = (0.019334 * R + 0.119193 * G + 0.950227 * B) / 1.088754;
      var fy = labF(Y);
      out[i * 3] = (Y > 0.008856 ? 116 * fy - 16 : 903.3 * Y) * 2.55;
      out[i * 3 + 1] = 500 * (labF(X) - fy) + 128;
      out[i * 3 + 2] = 200 * (fy - labF(Z)) + 128;
    }
    return out;
  }

  function rgbFromRgba(rgba, n) {
    var out = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      out[i * 3] = rgba[i * 4]; out[i * 3 + 1] = rgba[i * 4 + 1]; out[i * 3 + 2] = rgba[i * 4 + 2];
    }
    return out;
  }

  function dtFilter(src, w, h, sigmaS, sigmaR, iters) {
    var n = w * h, out = Float32Array.from(src), k = sigmaS / sigmaR / 255;
    var dH = new Float32Array(n), dV = new Float32Array(n);
    var x, y, i, c, s;
    for (y = 0; y < h; y++) for (x = 1; x < w; x++) {
      i = y * w + x; s = 0;
      for (c = 0; c < 3; c++) s += Math.abs(src[i * 3 + c] - src[(i - 1) * 3 + c]);
      dH[i] = 1 + k * s;
    }
    for (y = 1; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x; s = 0;
      for (c = 0; c < 3; c++) s += Math.abs(src[i * 3 + c] - src[(i - w) * 3 + c]);
      dV[i] = 1 + k * s;
    }
    var wH = new Float32Array(n), wV = new Float32Array(n);
    for (var it = 0; it < iters; it++) {
      var sig = sigmaS * Math.sqrt(3) * Math.pow(2, iters - it - 1) / Math.sqrt(Math.pow(4, iters) - 1);
      var la = -Math.SQRT2 / sig;
      for (i = 0; i < n; i++) { wH[i] = Math.exp(la * dH[i]); wV[i] = Math.exp(la * dV[i]); }
      var a, p, q;
      for (y = 0; y < h; y++) {
        var row = y * w;
        for (x = 1; x < w; x++) {
          i = row + x; a = wH[i]; p = i * 3; q = p - 3;
          out[p] += a * (out[q] - out[p]); out[p + 1] += a * (out[q + 1] - out[p + 1]); out[p + 2] += a * (out[q + 2] - out[p + 2]);
        }
        for (x = w - 2; x >= 0; x--) {
          i = row + x; a = wH[i + 1]; p = i * 3; q = p + 3;
          out[p] += a * (out[q] - out[p]); out[p + 1] += a * (out[q + 1] - out[p + 1]); out[p + 2] += a * (out[q + 2] - out[p + 2]);
        }
      }
      var w3 = w * 3;
      for (y = 1; y < h; y++) for (x = 0; x < w; x++) {
        i = y * w + x; a = wV[i]; p = i * 3; q = p - w3;
        out[p] += a * (out[q] - out[p]); out[p + 1] += a * (out[q + 1] - out[p + 1]); out[p + 2] += a * (out[q + 2] - out[p + 2]);
      }
      for (y = h - 2; y >= 0; y--) for (x = 0; x < w; x++) {
        i = y * w + x; a = wV[i + w]; p = i * 3; q = p + w3;
        out[p] += a * (out[q] - out[p]); out[p + 1] += a * (out[q + 1] - out[p + 1]); out[p + 2] += a * (out[q + 2] - out[p + 2]);
      }
    }
    return out;
  }

  function gaussian(src, w, h, sigma) {
    if (sigma < 0.3) return Float32Array.from(src);
    var r = Math.ceil(sigma * 3), ker = new Float32Array(2 * r + 1), sum = 0, j;
    for (j = -r; j <= r; j++) { ker[j + r] = Math.exp(-(j * j) / (2 * sigma * sigma)); sum += ker[j + r]; }
    for (j = 0; j < ker.length; j++) ker[j] /= sum;
    var tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    var x, y, c, acc, xx, yy;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) for (c = 0; c < 3; c++) {
      acc = 0;
      for (j = -r; j <= r; j++) { xx = x + j; xx = xx < 0 ? 0 : xx >= w ? w - 1 : xx; acc += src[(y * w + xx) * 3 + c] * ker[j + r]; }
      tmp[(y * w + x) * 3 + c] = acc;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) for (c = 0; c < 3; c++) {
      acc = 0;
      for (j = -r; j <= r; j++) { yy = y + j; yy = yy < 0 ? 0 : yy >= h ? h - 1 : yy; acc += tmp[(yy * w + x) * 3 + c] * ker[j + r]; }
      out[(y * w + x) * 3 + c] = acc;
    }
    return out;
  }

  function resize3(src, w, h, nw, nh) {
    var out = new Float32Array(nw * nh * 3), x, y, c;
    if (nw < w) {
      var fx = w / nw, fy = h / nh;
      for (y = 0; y < nh; y++) for (x = 0; x < nw; x++) {
        var x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
        var y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
        var s0 = 0, s1 = 0, s2 = 0, cnt = 0;
        for (var yy = y0; yy < y1 && yy < h; yy++) for (var xx = x0; xx < x1 && xx < w; xx++) {
          var p = (yy * w + xx) * 3; s0 += src[p]; s1 += src[p + 1]; s2 += src[p + 2]; cnt++;
        }
        var o = (y * nw + x) * 3; out[o] = s0 / cnt; out[o + 1] = s1 / cnt; out[o + 2] = s2 / cnt;
      }
      return out;
    }
    for (y = 0; y < nh; y++) {
      var sy = Math.min(h - 1, Math.max(0, (y + 0.5) * h / nh - 0.5)), iy = Math.floor(sy), ty = sy - iy, iy2 = Math.min(h - 1, iy + 1);
      for (x = 0; x < nw; x++) {
        var sx = Math.min(w - 1, Math.max(0, (x + 0.5) * w / nw - 0.5)), ix = Math.floor(sx), tx = sx - ix, ix2 = Math.min(w - 1, ix + 1);
        for (c = 0; c < 3; c++) {
          var a = src[(iy * w + ix) * 3 + c], b = src[(iy * w + ix2) * 3 + c];
          var d = src[(iy2 * w + ix) * 3 + c], e = src[(iy2 * w + ix2) * 3 + c];
          out[(y * nw + x) * 3 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
        }
      }
    }
    return out;
  }

  function canny(lab, w, h, keepPct, loRatio) {
    var n = w * h, mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n);
    var x, y, i, c, max = 0;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x;
      var best = -1, bx = 0, by = 0;
      for (c = 0; c < 3; c++) {
        var tl = lab[(i - w - 1) * 3 + c], t = lab[(i - w) * 3 + c], tr = lab[(i - w + 1) * 3 + c];
        var l = lab[(i - 1) * 3 + c], r = lab[(i + 1) * 3 + c];
        var bl = lab[(i + w - 1) * 3 + c], b = lab[(i + w) * 3 + c], br = lab[(i + w + 1) * 3 + c];
        var dx = (tr + 2 * r + br) - (tl + 2 * l + bl), dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
        var m = Math.abs(dx) + Math.abs(dy);
        if (m > best) { best = m; bx = dx; by = dy; }
      }
      mag[i] = best; gx[i] = bx; gy[i] = by;
      if (best > max) max = best;
    }
    var bins = 4096, hist = new Uint32Array(bins), scale = (bins - 1) / (max || 1);
    for (i = 0; i < n; i++) hist[(mag[i] * scale) | 0]++;
    var target = n * (1 - Math.min(keepPct, 40) / 100), acc = 0, hi = max;
    for (i = 0; i < bins; i++) { acc += hist[i]; if (acc >= target) { hi = i / scale; break; } }
    hi = Math.max(hi, 12); var lo = hi * loRatio;
    var state = new Uint8Array(n), stack = new Int32Array(n), sp = 0;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x;
      var mv = mag[i];
      if (mv <= lo) continue;
      var ax = Math.abs(gx[i]), ay = Math.abs(gy[i]), n1, n2;
      if (ay <= ax * 0.41421356) { n1 = i - 1; n2 = i + 1; }
      else if (ay >= ax * 2.41421356) { n1 = i - w; n2 = i + w; }
      else if (gx[i] * gy[i] > 0) { n1 = i - w - 1; n2 = i + w + 1; }
      else { n1 = i - w + 1; n2 = i + w - 1; }
      if (mv > mag[n1] && mv >= mag[n2]) {
        if (mv > hi) { state[i] = 2; stack[sp++] = i; } else state[i] = 1;
      }
    }
    var out = new Uint8Array(n);
    while (sp > 0) {
      i = stack[--sp];
      if (out[i]) continue;
      out[i] = 255;
      for (var dy2 = -1; dy2 <= 1; dy2++) for (var dx2 = -1; dx2 <= 1; dx2++) {
        var j = i + dy2 * w + dx2;
        if (j >= 0 && j < n && state[j] && !out[j]) stack[sp++] = j;
      }
    }
    return out;
  }

  function components(mask, w, h, eight, sameAs) {
    var n = w * h, lab = new Int32Array(n), stack = new Int32Array(n), stats = [], id = 0;
    for (var s = 0; s < n; s++) {
      if (lab[s] || (!sameAs && !mask[s])) continue;
      id++;
      var val = sameAs ? sameAs[s] : 0, area = 0, minx = w, maxx = 0, miny = h, maxy = 0, sp = 0;
      stack[sp++] = s; lab[s] = id;
      while (sp > 0) {
        var i = stack[--sp], x = i % w, y = (i - x) / w;
        area++;
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (!eight && dx && dy)) continue;
          var xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          var j = yy * w + xx;
          if (lab[j]) continue;
          if (sameAs ? sameAs[j] !== val : !mask[j]) continue;
          lab[j] = id; stack[sp++] = j;
        }
      }
      stats.push({ area: area, x: minx, y: miny, w: maxx - minx + 1, h: maxy - miny + 1 });
    }
    return { lab: lab, stats: stats };
  }

  function dropShort(mask, w, h, minLen) {
    var cc = components(mask, w, h, true), keep = new Uint8Array(cc.stats.length + 1);
    for (var k = 0; k < cc.stats.length; k++) {
      var st = cc.stats[k];
      keep[k + 1] = st.area >= minLen && Math.max(st.w, st.h) >= minLen * 0.35 ? 1 : 0;
    }
    var out = new Uint8Array(w * h);
    for (var i = 0; i < out.length; i++) if (cc.lab[i] && keep[cc.lab[i]]) out[i] = 255;
    return out;
  }

  function distance(seed, w, h) {
    var n = w * h, d = new Float32Array(n), x, y, i, v, D = Math.SQRT2;
    for (i = 0; i < n; i++) d[i] = seed[i] ? 0 : 1e9;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x; v = d[i];
      if (x > 0 && d[i - 1] + 1 < v) v = d[i - 1] + 1;
      if (y > 0) {
        if (d[i - w] + 1 < v) v = d[i - w] + 1;
        if (x > 0 && d[i - w - 1] + D < v) v = d[i - w - 1] + D;
        if (x < w - 1 && d[i - w + 1] + D < v) v = d[i - w + 1] + D;
      }
      d[i] = v;
    }
    for (y = h - 1; y >= 0; y--) for (x = w - 1; x >= 0; x--) {
      i = y * w + x; v = d[i];
      if (x < w - 1 && d[i + 1] + 1 < v) v = d[i + 1] + 1;
      if (y < h - 1) {
        if (d[i + w] + 1 < v) v = d[i + w] + 1;
        if (x < w - 1 && d[i + w + 1] + D < v) v = d[i + w + 1] + D;
        if (x > 0 && d[i + w - 1] + D < v) v = d[i + w - 1] + D;
      }
      d[i] = v;
    }
    return d;
  }

  function dilateR(mask, w, h, r) {
    var d = distance(mask, w, h), out = new Uint8Array(w * h);
    for (var i = 0; i < out.length; i++) if (d[i] <= r) out[i] = 255;
    return out;
  }

  function dilateBox(mask, w, h, k) {
    if (k <= 1) return Uint8Array.from(mask);
    var a = Math.floor((k - 1) / 2), b = k - 1 - a, tmp = new Uint8Array(w * h), out = new Uint8Array(w * h), x, y, j, v;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      v = 0;
      for (j = x - a; j <= x + b && !v; j++) if (j >= 0 && j < w && mask[y * w + j]) v = 255;
      tmp[y * w + x] = v;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      v = 0;
      for (j = y - a; j <= y + b && !v; j++) if (j >= 0 && j < h && tmp[j * w + x]) v = 255;
      out[y * w + x] = v;
    }
    return out;
  }

  function erodeBox(mask, w, h, k) {
    var inv = new Uint8Array(w * h), i;
    for (i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 255;
    var d = dilateBox(inv, w, h, k);
    for (i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 255;
    return d;
  }

  function thin(mask, w, h) {
    var img = new Uint8Array(w * h), i, x, y, changed = true, del = [];
    for (i = 0; i < img.length; i++) img[i] = mask[i] ? 1 : 0;
    for (x = 0; x < w; x++) { img[x] = 0; img[(h - 1) * w + x] = 0; }
    for (y = 0; y < h; y++) { img[y * w] = 0; img[y * w + w - 1] = 0; }
    var guard = 0;
    while (changed && guard++ < 60) {
      changed = false;
      for (var pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
          i = y * w + x;
          if (!img[i]) continue;
          var p2 = img[i - w], p3 = img[i - w + 1], p4 = img[i + 1], p5 = img[i + w + 1];
          var p6 = img[i + w], p7 = img[i + w - 1], p8 = img[i - 1], p9 = img[i - w - 1];
          var B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          var A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
          if (A !== 1) continue;
          if (pass === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
          del.push(i);
        }
        for (var k = 0; k < del.length; k++) img[del[k]] = 0;
        if (del.length) changed = true;
      }
    }
    for (i = 0; i < img.length; i++) img[i] = img[i] ? 255 : 0;
    return img;
  }

  return {
    rgbToLab: rgbToLab, labImage: labImage, rgbFromRgba: rgbFromRgba, dtFilter: dtFilter, gaussian: gaussian,
    resize3: resize3, canny: canny, components: components, dropShort: dropShort, distance: distance,
    dilateR: dilateR, dilateBox: dilateBox, erodeBox: erodeBox, thin: thin
  };
})();

var Contour = (function () {
  var STEPS = [
    ['Крупные формы', 'Рисуй без нажима, лёгкими линиями. Наметь только общий силуэт и самые большие формы, детали пока не нужны'],
    ['Уточнение форм', 'Следи за пропорциями: сравнивай размеры частей между собой и с сеткой. Поправь силуэт и добавь основные изгибы'],
    ['Детали', 'Добавляй детали от крупных к мелким. Начни с главного: глаза, складки, края предметов. Нажим всё ещё лёгкий'],
    ['Финальные линии', 'Обведи нужные линии уверенным движением и чуть сильнее нажимай. Лишние вспомогательные линии сотри ластиком']
  ];
  var LEVELS = [['big', 3.0, 3.0, 0.07], ['mid', 2.5, 5.0, 0.03], ['fine', 1.2, 9.0, 0.012]];

  function smooth(rgb, w, h, kind, scale) {
    if (kind === 'big') {
      var f = Math.min(1, 400 / Math.max(w, h)), sw = Math.max(1, Math.round(w * f)), sh = Math.max(1, Math.round(h * f));
      var small = Core.resize3(rgb, w, h, sw, sh);
      small = Core.dtFilter(small, sw, sh, 30, 0.45, 3);
      small = Core.dtFilter(small, sw, sh, 30, 0.45, 3);
      return Core.resize3(small, sw, sh, w, h);
    }
    if (kind === 'mid') return Core.dtFilter(rgb, w, h, 14 * scale, 0.22, 3);
    return Core.dtFilter(rgb, w, h, 5 * scale, 0.16, 2);
  }

  function build(rgba, w, h, detail, progress) {
    var n = w * h, scale = Math.max(w, h) / 1000, diag = Math.hypot(w, h);
    var f = Math.pow(2, (detail - 50) / 30), rgb = Core.rgbFromRgba(rgba, n);
    var r = Math.max(2, Math.round(4 * scale)), union = new Uint8Array(n), layers = [], i;
    for (var L = 0; L < LEVELS.length; L++) {
      var lv = LEVELS[L], minLen = Math.max(6, lv[3] * diag / f);
      var sm = Core.gaussian(smooth(rgb, w, h, lv[0], scale), w, h, lv[1] * scale);
      var e = Core.dropShort(Core.canny(Core.labImage(sm, n), w, h, lv[2] * f, 0.35), w, h, minLen);
      var near = Core.dilateR(union, w, h, r);
      for (i = 0; i < n; i++) if (near[i]) e[i] = 0;
      e = Core.dropShort(e, w, h, minLen * 0.5);
      for (i = 0; i < n; i++) if (e[i]) union[i] = 255;
      layers.push(e);
      if (progress) progress((L + 1) / 4);
    }
    var closed = Core.erodeBox(Core.dilateBox(union, w, h, 3), w, h, 3);
    layers.push(Core.dropShort(Core.thin(closed, w, h), w, h, Math.max(8, LEVELS[2][3] * diag / f)));
    return layers;
  }

  function stroke(mask, w, h, width) {
    var d = Core.dilateBox(mask, w, h, width), out = new Float32Array(w * h), x, y;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var s = 0, k = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        var wt = (dx ? 1 : 2) * (dy ? 1 : 2);
        s += (d[yy * w + xx] ? 1 : 0) * wt; k += wt;
      }
      out[y * w + x] = s / k;
    }
    return out;
  }

  function render(layers, w, h, step) {
    var n = w * h, width = Math.max(w, h) >= 900 ? 3 : 2, acc = new Float32Array(n * 4), i;
    function paint(alpha, col, mul) {
      for (var i = 0; i < n; i++) {
        var a = alpha[i] * mul;
        if (a <= 0) continue;
        var p = i * 4;
        acc[p] = acc[p] * (1 - a) + col[0] * a; acc[p + 1] = acc[p + 1] * (1 - a) + col[1] * a;
        acc[p + 2] = acc[p + 2] * (1 - a) + col[2] * a; acc[p + 3] = acc[p + 3] * (1 - a) + a;
      }
    }
    if (step === layers.length - 1) paint(stroke(layers[step], w, h, width + 1), [30, 30, 30], 1);
    else {
      var prev = new Uint8Array(n);
      for (var k = 0; k < step; k++) for (i = 0; i < n; i++) if (layers[k][i]) prev[i] = 255;
      paint(stroke(prev, w, h, width), [150, 150, 150], 0.85);
      paint(stroke(layers[step], w, h, width), [255, 59, 48], 1);
    }
    var out = new Uint8ClampedArray(n * 4);
    for (i = 0; i < n; i++) {
      var p = i * 4, a = acc[p + 3];
      if (a > 1e-4) { out[p] = acc[p] / a; out[p + 1] = acc[p + 1] / a; out[p + 2] = acc[p + 2] / a; out[p + 3] = a * 255; }
    }
    return out;
  }

  return { STEPS: STEPS, build: build, render: render };
})();

var Colors = (function () {
  var NAMED = [
    ['белый', 'FFFFFF'], ['кремовый', 'FFF4D6'], ['светло-серый', 'D3D3D3'], ['серый', '8C8C8C'],
    ['тёмно-серый', '505050'], ['графитовый', '33383C'], ['чёрный', '121212'],
    ['красный', 'E02A2A'], ['алый', 'FF3B1F'], ['тёмно-красный', '8B0F0F'], ['бордовый', '7A1E2E'],
    ['вишнёвый', '911E42'], ['малиновый', 'D41C4E'], ['розовый', 'F49AB5'], ['светло-розовый', 'FAD6DE'],
    ['ярко-розовый', 'FF4FA0'], ['пудровый', 'E8C4C0'], ['лососевый', 'F58A72'], ['коралловый', 'FF7A55'],
    ['персиковый', 'FFC9A3'], ['оранжевый', 'FF8C10'], ['рыжий', 'D2732E'], ['терракотовый', 'C4623F'],
    ['кирпичный', '9E3F2A'], ['жёлтый', 'FFD81A'], ['светло-жёлтый', 'FFF3A0'], ['золотистый', 'D4AF37'],
    ['горчичный', 'B8921F'], ['охра', 'CC7A22'], ['песочный', 'D8C08F'], ['бежевый', 'E6D3B3'],
    ['телесный', 'F0C4A6'], ['капучино', 'A8846A'], ['кофейный', '6F4E37'], ['коричневый', '8B5A2B'],
    ['тёмно-коричневый', '45291A'], ['хаки', '9A8F5A'], ['оливковый', '75752E'], ['болотный', '4F5F2A'],
    ['салатовый', 'A4D65E'], ['светло-зелёный', '9EE89E'], ['зелёный', '2E9E45'], ['тёмно-зелёный', '0F4A26'],
    ['изумрудный', '1F9E74'], ['мятный', 'A2E6CA'], ['бирюзовый', '30CFC2'], ['морская волна', '1E8C8A'],
    ['светло-голубой', 'BFE3FA'], ['голубой', '52B2F2'], ['серо-голубой', '8BA3B8'], ['синий', '1F4FD6'],
    ['джинсовый', '3E6DA8'], ['тёмно-синий', '1B2A5E'], ['индиго', '3A1F7A'], ['фиолетовый', '7F3FBF'],
    ['тёмно-фиолетовый', '3E1F5C'], ['сиреневый', 'C4A2CC'], ['лавандовый', 'D9CCF0'], ['пурпурный', '9C2078'],
    ['сливовый', '6E3A5E'], ['фуксия', 'E0309A']
  ];
  var SHADES = {
    2: ['светлее', 'темнее'], 3: ['светлее', '', 'темнее'],
    4: ['светлее', 'чуть светлее', 'чуть темнее', 'темнее'], 5: ['светлее', 'чуть светлее', '', 'чуть темнее', 'темнее']
  };
  var NAMED_LAB = NAMED.map(function (e) {
    var v = parseInt(e[1], 16);
    return Core.rgbToLab((v >> 16) & 255, (v >> 8) & 255, v & 255);
  });

  function rad(d) { return d * Math.PI / 180; }

  function de2000(l1, l2) {
    var L1 = l1[0], a1 = l1[1], b1 = l1[2], L2 = l2[0], a2 = l2[1], b2 = l2[2];
    var C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
    var G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
    var a1p = (1 + G) * a1, a2p = (1 + G) * a2, C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
    var h1p = (Math.atan2(b1, a1p) * 180 / Math.PI + 360) % 360, h2p = (Math.atan2(b2, a2p) * 180 / Math.PI + 360) % 360;
    var dLp = L2 - L1, dCp = C2p - C1p, dh = h2p - h1p;
    if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
    if (C1p * C2p === 0) dh = 0;
    var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dh) / 2);
    var Lm = (L1 + L2) / 2, Cmp = (C1p + C2p) / 2, hs = h1p + h2p, hm;
    if (C1p * C2p === 0) hm = hs;
    else if (Math.abs(h1p - h2p) > 180) hm = (hs < 360 ? hs + 360 : hs - 360) / 2;
    else hm = hs / 2;
    var T = 1 - 0.17 * Math.cos(rad(hm - 30)) + 0.24 * Math.cos(rad(2 * hm)) + 0.32 * Math.cos(rad(3 * hm + 6)) - 0.2 * Math.cos(rad(4 * hm - 63));
    var dTh = 30 * Math.exp(-Math.pow((hm - 275) / 25, 2));
    var Rc = 2 * Math.sqrt(Math.pow(Cmp, 7) / (Math.pow(Cmp, 7) + Math.pow(25, 7)));
    var Sl = 1 + 0.015 * Math.pow(Lm - 50, 2) / Math.sqrt(20 + Math.pow(Lm - 50, 2));
    var Sc = 1 + 0.045 * Cmp, Sh = 1 + 0.015 * Cmp * T, Rt = -Math.sin(rad(2 * dTh)) * Rc;
    return Math.sqrt(Math.pow(dLp / Sl, 2) + Math.pow(dCp / Sc, 2) + Math.pow(dHp / Sh, 2) + Rt * (dCp / Sc) * (dHp / Sh));
  }

  function colorName(rgb) {
    var lab = Core.rgbToLab(rgb[0], rgb[1], rgb[2]), best = 0, bd = 1e9;
    for (var i = 0; i < NAMED.length; i++) {
      var d = de2000(lab, NAMED_LAB[i]);
      if (d < bd) { bd = d; best = i; }
    }
    return NAMED[best][0];
  }

  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function kmeans(data, m, k, rand) {
    var centers = new Float32Array(k * 3), d2 = new Float32Array(m), i, j, c;
    var first = Math.floor(rand() * m);
    for (c = 0; c < 3; c++) centers[c] = data[first * 3 + c];
    for (i = 0; i < m; i++) d2[i] = 1e18;
    for (j = 1; j < k; j++) {
      var sum = 0;
      for (i = 0; i < m; i++) {
        var dx = data[i * 3] - centers[(j - 1) * 3], dy = data[i * 3 + 1] - centers[(j - 1) * 3 + 1], dz = data[i * 3 + 2] - centers[(j - 1) * 3 + 2];
        var dd = dx * dx + dy * dy + dz * dz;
        if (dd < d2[i]) d2[i] = dd;
        sum += d2[i];
      }
      var t = rand() * sum, pick = m - 1;
      for (i = 0; i < m; i++) { t -= d2[i]; if (t <= 0) { pick = i; break; } }
      for (c = 0; c < 3; c++) centers[j * 3 + c] = data[pick * 3 + c];
    }
    var assign = new Uint8Array(m);
    for (var it = 0; it < 40; it++) {
      var sums = new Float64Array(k * 3), cnt = new Uint32Array(k);
      for (i = 0; i < m; i++) {
        var bi = 0, bd = 1e18;
        for (j = 0; j < k; j++) {
          var ex = data[i * 3] - centers[j * 3], ey = data[i * 3 + 1] - centers[j * 3 + 1], ez = data[i * 3 + 2] - centers[j * 3 + 2];
          var e = ex * ex + ey * ey + ez * ez;
          if (e < bd) { bd = e; bi = j; }
        }
        assign[i] = bi; cnt[bi]++;
        sums[bi * 3] += data[i * 3]; sums[bi * 3 + 1] += data[i * 3 + 1]; sums[bi * 3 + 2] += data[i * 3 + 2];
      }
      var shift = 0;
      for (j = 0; j < k; j++) {
        if (!cnt[j]) continue;
        for (c = 0; c < 3; c++) {
          var nv = sums[j * 3 + c] / cnt[j];
          shift = Math.max(shift, Math.abs(nv - centers[j * 3 + c]));
          centers[j * 3 + c] = nv;
        }
      }
      if (shift < 0.3) break;
    }
    return centers;
  }

  function modeFilter(labels, w, h, k, size) {
    var n = w * h, r = (size - 1) >> 1, best = new Float32Array(n).fill(-1), out = Uint8Array.from(labels);
    var tmp = new Float32Array(n), x, y, i;
    for (var l = 0; l < k; l++) {
      for (y = 0; y < h; y++) {
        var row = y * w, s = 0;
        for (x = 0; x <= r && x < w; x++) if (labels[row + x] === l) s++;
        for (x = 0; x < w; x++) {
          tmp[row + x] = s;
          var add = x + r + 1, rem = x - r;
          if (add < w && labels[row + add] === l) s++;
          if (rem >= 0 && labels[row + rem] === l) s--;
        }
      }
      for (x = 0; x < w; x++) {
        var t = 0;
        for (y = 0; y <= r && y < h; y++) t += tmp[y * w + x];
        for (y = 0; y < h; y++) {
          i = y * w + x;
          if (t > best[i]) { best[i] = t; out[i] = l; }
          var a2 = y + r + 1, r2 = y - r;
          if (a2 < h) t += tmp[a2 * w + x];
          if (r2 >= 0) t -= tmp[r2 * w + x];
        }
      }
    }
    return out;
  }

  function removeSpecks(labels, w, h, minArea) {
    var n = w * h;
    for (var round = 0; round < 2; round++) {
      var cc = Core.components(null, w, h, false, labels), unknown = new Uint8Array(n), any = false, i;
      for (i = 0; i < n; i++) if (cc.stats[cc.lab[i] - 1].area < minArea) { unknown[i] = 1; any = true; }
      if (!any) break;
      var queue = new Int32Array(n), qh = 0, qt = 0, known = 0;
      for (i = 0; i < n; i++) if (!unknown[i]) known++;
      if (!known) break;
      for (i = 0; i < n; i++) {
        if (unknown[i]) continue;
        var x = i % w, y = (i - x) / w;
        if ((x > 0 && unknown[i - 1]) || (x < w - 1 && unknown[i + 1]) || (y > 0 && unknown[i - w]) || (y < h - 1 && unknown[i + w])) queue[qt++] = i;
      }
      while (qh < qt) {
        var p = queue[qh++], px = p % w, py = (p - px) / w, nb = [];
        if (px > 0) nb.push(p - 1); if (px < w - 1) nb.push(p + 1); if (py > 0) nb.push(p - w); if (py < h - 1) nb.push(p + w);
        for (var q = 0; q < nb.length; q++) {
          var j = nb[q];
          if (unknown[j]) { unknown[j] = 0; labels[j] = labels[p]; queue[qt++] = j; }
        }
      }
    }
    return labels;
  }

  function borders(labels, w, h) {
    var b = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var i = y * w + x;
      if ((x > 0 && labels[i] !== labels[i - 1]) || (y > 0 && labels[i] !== labels[i - w])) b[i] = 1;
    }
    return b;
  }

  function numbers(labels, w, h, count) {
    var n = w * h, seed = new Uint8Array(n), x, y, i;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      var l = labels[i];
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        labels[i - 1] !== l || labels[i + 1] !== l || labels[i - w] !== l || labels[i + w] !== l) seed[i] = 1;
    }
    var d = Core.distance(seed, w, h), cc = Core.components(null, w, h, false, labels);
    var bestD = new Float32Array(cc.stats.length + 1), bestI = new Int32Array(cc.stats.length + 1);
    for (i = 0; i < n; i++) { var c = cc.lab[i]; if (d[i] > bestD[c]) { bestD[c] = d[i]; bestI[c] = i; } }
    var minR = Math.max(5, Math.max(w, h) / 160), out = [];
    for (c = 1; c <= cc.stats.length; c++) {
      if (bestD[c] + 1 < minR) continue;
      var p = bestI[c], px = p % w;
      out.push([px, (p - px) / w, labels[p] + 1, bestD[c] + 1]);
    }
    return out;
  }

  function build(rgba, w, h, k, simplify, progress) {
    var n = w * h, scale = Math.max(w, h) / 1000, rgb = Core.rgbFromRgba(rgba, n), i, j, c;
    var t = Math.pow(Math.max(0, Math.min(1, (simplify || 0) / 100)), 1.5);
    var smooth = Core.dtFilter(rgb, w, h, (2.5 + 9 * t) * scale, 0.08 + 0.12 * t, 2 + Math.round(t));
    if (progress) progress(0.25);
    var lab = Core.labImage(smooth, n), rand = rng(7), m = Math.min(n, 60000), sample = new Float32Array(m * 3);
    for (i = 0; i < m; i++) { var p = Math.floor(rand() * n); for (c = 0; c < 3; c++) sample[i * 3 + c] = lab[p * 3 + c]; }
    k = Math.max(1, Math.min(k, m));
    var centers = kmeans(sample, m, k, rand), labels = new Uint8Array(n);
    for (i = 0; i < n; i++) {
      var bi = 0, bd = 1e18;
      for (j = 0; j < k; j++) {
        var ex = lab[i * 3] - centers[j * 3], ey = lab[i * 3 + 1] - centers[j * 3 + 1], ez = lab[i * 3 + 2] - centers[j * 3 + 2];
        var e = ex * ex + ey * ey + ez * ez;
        if (e < bd) { bd = e; bi = j; }
      }
      labels[i] = bi;
    }
    if (progress) progress(0.5);
    labels = modeFilter(labels, w, h, k, Math.max(3, Math.round((3 + 12 * t) * scale)) | 1);
    labels = removeSpecks(labels, w, h, Math.max(6, Math.floor(n * (0.00003 + 0.0012 * t))));
    if (progress) progress(0.75);
    var hist = new Uint32Array(k * 4 * 256), counts = new Uint32Array(k);
    for (i = 0; i < n; i++) {
      var l = labels[i], base = l * 1024;
      counts[l]++;
      hist[base + rgba[i * 4]]++; hist[base + 256 + rgba[i * 4 + 1]]++; hist[base + 512 + rgba[i * 4 + 2]]++;
      var L = Math.round(Core.rgbToLab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])[0] * 2.55);
      hist[base + 768 + Math.max(0, Math.min(255, L))]++;
    }
    function median(base, cnt) {
      var half = cnt / 2, acc = 0;
      for (var v = 0; v < 256; v++) { acc += hist[base + v]; if (acc >= half) return v; }
      return 255;
    }
    var used = [];
    for (j = 0; j < k; j++) if (counts[j]) used.push({ old: j, light: median(j * 1024 + 768, counts[j]) });
    used.sort(function (a, b) { return b.light - a.light; });
    var remap = new Uint8Array(k), swatches = [];
    used.forEach(function (u, idx) {
      remap[u.old] = idx;
      var b = u.old * 1024, cnt = counts[u.old];
      var col = [median(b, cnt), median(b + 256, cnt), median(b + 512, cnt)];
      var hex = '#' + col.map(function (v) { return (v < 16 ? '0' : '') + v.toString(16).toUpperCase(); }).join('');
      swatches.push({ rgb: col, hex: hex, name: colorName(col), percent: cnt / n * 100 });
    });
    var groups = {};
    swatches.forEach(function (s) { (groups[s.name] = groups[s.name] || []).push(s); });
    Object.keys(groups).forEach(function (name) {
      var g = groups[name];
      if (g.length < 2) return;
      var marks = SHADES[g.length] || g.map(function (_, i) { return 'оттенок ' + (i + 1); });
      g.forEach(function (s, i) { if (marks[i]) s.name = name + ' (' + marks[i] + ')'; });
    });
    for (i = 0; i < n; i++) labels[i] = remap[labels[i]];
    return { labels: labels, swatches: swatches, border: borders(labels, w, h), numbers: numbers(labels, w, h, swatches.length), keep: Math.max(0, 1 - (simplify || 0) / 50) };
  }

  function stepCount(pal) { return pal.swatches.length + 2; }

  function stepTitle(pal, step) {
    var last = stepCount(pal) - 1;
    if (step === 0) return ['Схема', 'Раскраска по номерам: номер в области = номер цвета в палитре. Начинай со светлых цветов, тёмные клади в конце'];
    if (step === last) return ['Готово', 'Так выглядит готовая работа. Сравни со своей и при желании добавь блики и тени поверх'];
    var tip = 'Закрась все области этого цвета. Сначала обведи границу аккуратно, потом заполни середину';
    if (step === 1) tip = 'Начинаем с самого светлого. Светлый цвет легко перекрыть тёмным, а наоборот сложно';
    else if (step === last - 1) tip = 'Самый тёмный цвет кладём последним, он делает рисунок объёмным. Не торопись у краёв';
    var name = pal.swatches[step - 1].name;
    return [name.charAt(0).toUpperCase() + name.slice(1), tip];
  }

  function render(pal, w, h, step, rgba) {
    var n = w * h, out = new Uint8ClampedArray(n * 4), labels = pal.labels, border = pal.border, sw = pal.swatches;
    var last = stepCount(pal) - 1, i, p, col, keep = rgba ? pal.keep : 0, px = [0, 0, 0];
    function color(i) {
      var c = sw[labels[i]].rgb;
      if (!keep) return c;
      var q = i * 4;
      px[0] = c[0] + keep * (rgba[q] - c[0]); px[1] = c[1] + keep * (rgba[q + 1] - c[1]); px[2] = c[2] + keep * (rgba[q + 2] - c[2]);
      return px;
    }
    if (step === last || step === 0) {
      for (i = 0; i < n; i++) {
        p = i * 4;
        if (step === 0) { var v = border[i] ? 150 : 255; out[p] = v; out[p + 1] = v; out[p + 2] = v; }
        else { col = color(i); out[p] = col[0]; out[p + 1] = col[1]; out[p + 2] = col[2]; }
        out[p + 3] = 255;
      }
      return out;
    }
    var cur = step - 1, mask = new Uint8Array(n);
    for (i = 0; i < n; i++) if (labels[i] === cur) mask[i] = 255;
    var ring = Core.dilateBox(mask, w, h, 5), cc = sw[cur].rgb;
    var lum = 0.299 * cc[0] + 0.587 * cc[1] + 0.114 * cc[2], edge = lum > 110 ? 40 : 255;
    for (i = 0; i < n; i++) {
      p = i * 4; col = color(i);
      if (mask[i]) { out[p] = col[0]; out[p + 1] = col[1]; out[p + 2] = col[2]; }
      else if (ring[i]) { out[p] = edge; out[p + 1] = edge; out[p + 2] = edge; }
      else {
        var r = col[0] * 0.28 + 214 * 0.72, g = col[1] * 0.28 + 214 * 0.72, b = col[2] * 0.28 + 214 * 0.72;
        if (border[i]) { r = r * 0.6 + 60; g = g * 0.6 + 60; b = b * 0.6 + 60; }
        out[p] = r; out[p + 1] = g; out[p + 2] = b;
      }
      out[p + 3] = 255;
    }
    return out;
  }

  return { build: build, render: render, stepCount: stepCount, stepTitle: stepTitle };
})();

if (typeof module !== 'undefined') module.exports = { Core: Core, Contour: Contour, Colors: Colors };
