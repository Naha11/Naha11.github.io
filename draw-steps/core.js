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

  function resize1(src, w, h, nw, nh) {
    var out = new Float32Array(nw * nh), x, y;
    for (y = 0; y < nh; y++) {
      var sy = Math.min(h - 1, Math.max(0, (y + 0.5) * h / nh - 0.5)), iy = Math.floor(sy), ty = sy - iy, iy2 = Math.min(h - 1, iy + 1);
      for (x = 0; x < nw; x++) {
        var sx = Math.min(w - 1, Math.max(0, (x + 0.5) * w / nw - 0.5)), ix = Math.floor(sx), tx = sx - ix, ix2 = Math.min(w - 1, ix + 1);
        out[y * nw + x] = (src[iy * w + ix] * (1 - tx) + src[iy * w + ix2] * tx) * (1 - ty) + (src[iy2 * w + ix] * (1 - tx) + src[iy2 * w + ix2] * tx) * ty;
      }
    }
    return out;
  }

  function stroke(mask, w, h, width) {
    var d = dilateBox(mask, w, h, width), out = new Float32Array(w * h), x, y;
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

  return {
    rgbToLab: rgbToLab, labImage: labImage, rgbFromRgba: rgbFromRgba, dtFilter: dtFilter, gaussian: gaussian,
    resize3: resize3, resize1: resize1, canny: canny, components: components, dropShort: dropShort, distance: distance,
    dilateR: dilateR, dilateBox: dilateBox, erodeBox: erodeBox, thin: thin, stroke: stroke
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

  var stroke = Core.stroke;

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

var Lines = (function () {
  var TIPS = {
    big: ['Крупные формы', 'Рисуй без нажима, лёгкими линиями. Наметь общий силуэт и самые большие формы, детали пока не нужны'],
    mid: ['Уточнение форм', 'Поправь силуэт и добавь основные изгибы. Сравнивай размеры частей между собой, сетка помогает держать пропорции'],
    guide: ['Разметка лица', 'Синие линии — разметка. Глаза лежат на одной линии, нос и рот на средней линии лица. Между глазами помещается ещё один глаз'],
    eyes: ['Глаза', 'Сначала форма глаза — вытянутая миндалина. Внутри круг радужки, верхнее веко прикрывает его край. Зрачок тёмный, блик оставь белым. Ресницы и бровь в конце'],
    face: ['Нос и губы', 'Нос рисуй намёком: крылья, ноздри и тень под кончиком. У губ сначала линия смыкания, потом верхний и нижний контур'],
    details: ['Волосы и детали', 'Волосы рисуй прядями по направлению роста. Добавь складки одежды и мелкие детали, нажим пока лёгкий'],
    detailsNoFace: ['Детали', 'Добавляй детали от крупных к мелким. Нажим всё ещё лёгкий'],
    final: ['Финальные линии', 'Обведи нужные линии уверенно и чуть сильнее нажимай. Лишние вспомогательные линии сотри ластиком']
  };

  function threshold(D, t) {
    var m = new Uint8Array(D.length);
    for (var i = 0; i < D.length; i++) if (D[i] > t) m[i] = 255;
    return m;
  }

  function ridges(D, w, h, lo, hi, minLen) {
    var sk = Core.thin(threshold(D, lo), w, h), cc = Core.components(sk, w, h, true), mx = new Float32Array(cc.stats.length + 1), i, l;
    for (i = 0; i < sk.length; i++) { l = cc.lab[i]; if (l && D[i] > mx[l]) mx[l] = D[i]; }
    var out = new Uint8Array(w * h);
    for (i = 0; i < sk.length; i++) { l = cc.lab[i]; if (l && mx[l] >= hi && cc.stats[l - 1].area >= minLen) out[i] = 255; }
    return out;
  }

  function ovals(list, w, h) {
    var m = new Uint8Array(w * h);
    list.forEach(function (o) {
      var cx = o.c[0], cy = o.c[1], ux = o.u[0], uy = o.u[1], R = Math.max(o.rx, o.ry);
      var x0 = Math.max(0, Math.floor(cx - R)), y0 = Math.max(0, Math.floor(cy - R)), x1 = Math.min(w, Math.ceil(cx + R)), y1 = Math.min(h, Math.ceil(cy + R));
      for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) {
        var dx = x - cx, dy = y - cy, a = (dx * ux + dy * uy) / o.rx, b = (-dx * uy + dy * ux) / o.ry;
        if (a * a + b * b <= 1) m[y * w + x] = 1;
      }
    });
    return m;
  }

  function bounds(list) {
    return list.reduce(function (a, o) {
      var R = Math.max(o.rx, o.ry);
      return [Math.min(a[0], o.c[0] - R), Math.min(a[1], o.c[1] - R), Math.max(a[2], o.c[0] + R), Math.max(a[3], o.c[1] + R)];
    }, [1e9, 1e9, -1e9, -1e9]);
  }

  function line(m, w, h, a, b) {
    var len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(len * 2));
    for (var i = 0; i <= n; i++) {
      var x = Math.round(a[0] + (b[0] - a[0]) * i / n), y = Math.round(a[1] + (b[1] - a[1]) * i / n);
      if (x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = 255;
    }
  }

  function ellipse(m, w, h, c, rx, ry, ang) {
    var n = Math.ceil((rx + ry) * 4), ca = Math.cos(ang), sa = Math.sin(ang), prev = null;
    for (var i = 0; i <= n; i++) {
      var t = i / n * Math.PI * 2, ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
      var p = [c[0] + ex * ca - ey * sa, c[1] + ex * sa + ey * ca];
      if (prev) line(m, w, h, prev, p);
      prev = p;
    }
  }

  function add(a, b, k) { return [a[0] + b[0] * k, a[1] + b[1] * k]; }

  function faceParts(face, w, h) {
    var e1 = face.kps[0], e2 = face.kps[1], nose = face.kps[2], m1 = face.kps[3], m2 = face.kps[4];
    var d = Math.hypot(e2[0] - e1[0], e2[1] - e1[1]) || face.w * 0.4;
    var u = [(e2[0] - e1[0]) / d, (e2[1] - e1[1]) / d];
    var mid = [(e1[0] + e2[0]) / 2, (e1[1] + e2[1]) / 2], mouth = [(m1[0] + m2[0]) / 2, (m1[1] + m2[1]) / 2];
    var down = [mouth[0] - mid[0], mouth[1] - mid[1]];
    var v = [-u[1], u[0]];
    var eyes = [e1, e2].map(function (e) { return { c: add(e, v, -0.1 * d), rx: 0.42 * d, ry: 0.34 * d, u: u }; });
    var along = function (p) { return (p[0] - mid[0]) * v[0] + (p[1] - mid[1]) * v[1]; };
    var nTop = along(nose) - 0.3 * d, nBot = Math.max(along(m1), along(m2)) + 0.28 * d;
    var across = function (p) { return (p[0] - mid[0]) * u[0] + (p[1] - mid[1]) * u[1]; };
    var nl = Math.min(across(nose), across(m1), across(m2)) - 0.22 * d, nr = Math.max(across(nose), across(m1), across(m2)) + 0.22 * d;
    var nm = { c: add(add(mid, u, (nl + nr) / 2), v, (nTop + nBot) / 2), rx: Math.max(0.4 * d, (nr - nl) / 2), ry: (nBot - nTop) / 2, u: u };
    var g = new Uint8Array(w * h), ang = Math.atan2(u[1], u[0]);
    line(g, w, h, add(mid, u, -1.3 * d), add(mid, u, 1.3 * d));
    line(g, w, h, add(mid, down, -1.2), add(mouth, down, 0.7));
    var nb = add(mid, down, ((nose[0] - mid[0]) * down[0] + (nose[1] - mid[1]) * down[1]) / (down[0] * down[0] + down[1] * down[1] || 1));
    line(g, w, h, add(nb, u, -0.4 * d), add(nb, u, 0.4 * d));
    line(g, w, h, add(m1, u, -0.15 * d), add(m2, u, 0.15 * d));
    var top = add(mid, down, -1.5), chin = add(mouth, down, 0.65);
    var c = [(top[0] + chin[0]) / 2, (top[1] + chin[1]) / 2], ry = Math.hypot(chin[0] - top[0], chin[1] - top[1]) / 2;
    ellipse(g, w, h, c, 1.15 * d, ry, ang);
    var fb = [face.x, face.y, face.x + face.w, face.y + face.h];
    return { eyes: eyes, nm: nm, box: fb, guide: g, d: d };
  }

  function build(maps, faces, w, h, detail) {
    var n = w * h, f = 1.6 * Math.pow(2, (detail - 70) / 60), diag = Math.hypot(w, h), i;
    var r = Math.max(2, Math.round(3.5 * Math.max(w, h) / 1000));
    var C = Core.resize1(maps[0].d, maps[0].w, maps[0].h, w, h), M = Core.resize1(maps[1].d, maps[1].w, maps[1].h, w, h), F = maps[2].d;
    var tF = 0.375 + 0.0015 * (70 - detail);
    var sC = ridges(C, w, h, 0.3, 0.45, Math.max(14, 0.045 * diag / f));
    var sM = ridges(M, w, h, 0.22, 0.45, Math.max(10, 0.02 * diag / f));
    var sF = ridges(F, w, h, 0.216 + 0.0006 * (70 - detail), tF, Math.max(8, 0.016 * diag / f));
    var minPiece = Math.max(5, 0.006 * diag / f);
    var union = new Uint8Array(n), steps = [], parts = (faces || []).map(function (fc) { return faceParts(fc, w, h); });

    function push(tip, sk, src, region, focus) {
      var near = Core.dilateR(union, w, h, r), e = new Uint8Array(n);
      for (i = 0; i < n; i++) if (sk[i] && !near[i] && (!region || region[i])) e[i] = 255;
      e = Core.dropShort(e, w, h, minPiece);
      for (i = 0; i < n; i++) if (e[i]) union[i] = 255;
      var zone = Core.distance(e, w, h), a = new Float32Array(n), zr = r * 0.6 + 0.5;
      for (i = 0; i < n; i++) if (zone[i] <= zr && (!region || region[i])) a[i] = Math.max(0, Math.min(1, (src[i] - 0.1) / 0.4)) * Math.min(1, zr + 0.5 - zone[i]);
      steps.push({ kind: 'lines', title: tip[0], hint: tip[1], mask: e, alpha: a, focus: focus || null });
    }

    if (parts.length) {
      var eyeBoxes = [], nmBoxes = [];
      parts.forEach(function (p) { eyeBoxes = eyeBoxes.concat(p.eyes); nmBoxes.push(p.nm); });
      var eyeMask = ovals(eyeBoxes, w, h), nmMask = ovals(nmBoxes, w, h), outside = new Uint8Array(n);
      for (i = 0; i < n; i++) { if (eyeMask[i]) nmMask[i] = 0; outside[i] = eyeMask[i] || nmMask[i] ? 0 : 1; }
      push(TIPS.big, sC, C, outside);
      push(TIPS.mid, sM, M, outside);
      var g = new Uint8Array(n);
      parts.forEach(function (p) { for (i = 0; i < n; i++) if (p.guide[i]) g[i] = 255; });
      var fu = parts.reduce(function (a, p) { return [Math.min(a[0], p.box[0]), Math.min(a[1], p.box[1]), Math.max(a[2], p.box[2]), Math.max(a[3], p.box[3])]; }, [w, h, 0, 0]);
      steps.push({ kind: 'guide', title: TIPS.guide[0], hint: TIPS.guide[1], mask: g, focus: pad(fu, 0.35, w, h) });
      push(TIPS.eyes, sF, F, eyeMask, pad(bounds(eyeBoxes), 0.3, w, h));
      push(TIPS.face, sF, F, nmMask, pad(fu, 0.15, w, h));
      push(TIPS.details, sF, F);
    } else {
      push(TIPS.big, sC, C);
      push(TIPS.mid, sM, M);
      push(TIPS.detailsNoFace, sF, F);
    }

    var keep = Core.dropShort(threshold(F, tF * 0.85), w, h, Math.max(10, 0.01 * diag / f)), A = new Float32Array(n);
    keep = Core.dilateBox(keep, w, h, 3);
    for (i = 0; i < n; i++) if (keep[i]) A[i] = Math.max(0, Math.min(1, (F[i] - 0.12) / 0.55));
    steps.forEach(function (s) { if (s.alpha) for (i = 0; i < n; i++) if (s.alpha[i] > A[i]) A[i] = s.alpha[i]; });
    steps.push({ kind: 'final', title: TIPS.final[0], hint: TIPS.final[1], alpha: A });
    return steps;
  }

  function pad(b, k, w, h) {
    var dx = (b[2] - b[0]) * k, dy = (b[3] - b[1]) * k;
    var x0 = Math.max(0, b[0] - dx), y0 = Math.max(0, b[1] - dy), x1 = Math.min(w, b[2] + dx), y1 = Math.min(h, b[3] + dy);
    return [x0 / w, y0 / h, x1 / w, y1 / h];
  }

  function render(steps, w, h, step) {
    var n = w * h, width = Math.max(w, h) >= 900 ? 3 : 2, acc = new Float32Array(n * 4), i, cur = steps[step];
    function paint(alpha, col, mul) {
      for (var i = 0; i < n; i++) {
        var a = alpha[i] * mul;
        if (a <= 0) continue;
        var p = i * 4;
        acc[p] = acc[p] * (1 - a) + col[0] * a; acc[p + 1] = acc[p + 1] * (1 - a) + col[1] * a;
        acc[p + 2] = acc[p + 2] * (1 - a) + col[2] * a; acc[p + 3] = acc[p + 3] * (1 - a) + a;
      }
    }
    if (cur.kind === 'final') paint(cur.alpha, [28, 28, 30], 1);
    else {
      var prev = new Float32Array(n), gi = -1;
      for (var k = 0; k < step; k++) {
        if (steps[k].kind === 'guide') { gi = k; continue; }
        var pa = steps[k].alpha;
        for (i = 0; i < n; i++) if (pa[i] > prev[i]) prev[i] = pa[i];
      }
      paint(prev, [140, 140, 145], 0.75);
      if (gi >= 0 && step - gi <= 2) paint(Core.stroke(steps[gi].mask, w, h, width - 1), [40, 140, 255], 0.45);
      if (cur.kind === 'guide') paint(Core.stroke(cur.mask, w, h, width), [20, 120, 255], 1);
      else paint(cur.alpha, [235, 40, 30], 1);
    }
    var out = new Uint8ClampedArray(n * 4);
    for (i = 0; i < n; i++) {
      var p = i * 4, a = acc[p + 3];
      if (a > 1e-4) { out[p] = acc[p] / a; out[p + 1] = acc[p + 1] / a; out[p + 2] = acc[p + 2] / a; out[p + 3] = a * 255; }
    }
    return out;
  }

  return { build: build, render: render, ovals: ovals };
})();

var Faces = (function () {
  function decode(out, scale, minScore) {
    var faces = [];
    [8, 16, 32].forEach(function (st) {
      var cols = 640 / st, cls = out['cls_' + st].data, obj = out['obj_' + st].data, bb = out['bbox_' + st].data, kp = out['kps_' + st].data;
      for (var i = 0; i < cls.length; i++) {
        var sc = Math.sqrt(Math.max(0, Math.min(1, cls[i])) * Math.max(0, Math.min(1, obj[i])));
        if (sc < minScore) continue;
        var r = Math.floor(i / cols), c = i % cols;
        var cx = (c + bb[i * 4]) * st, cy = (r + bb[i * 4 + 1]) * st, bw = Math.exp(bb[i * 4 + 2]) * st, bh = Math.exp(bb[i * 4 + 3]) * st;
        var kps = [];
        for (var j = 0; j < 5; j++) kps.push([(kp[i * 10 + j * 2] + c) * st / scale, (kp[i * 10 + j * 2 + 1] + r) * st / scale]);
        faces.push({ score: sc, x: (cx - bw / 2) / scale, y: (cy - bh / 2) / scale, w: bw / scale, h: bh / scale, kps: kps });
      }
    });
    faces.sort(function (a, b) { return b.score - a.score; });
    var keep = [];
    faces.forEach(function (f) {
      for (var k = 0; k < keep.length; k++) if (iou(f, keep[k]) > 0.3) return;
      keep.push(f);
    });
    return keep;
  }

  function iou(a, b) {
    var x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
    var i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
    return i / (a.w * a.h + b.w * b.h - i || 1);
  }

  function input(rgb, w, h) {
    var scale = 640 / Math.max(w, h), nw = Math.max(1, Math.round(w * scale)), nh = Math.max(1, Math.round(h * scale));
    var sm = Core.resize3(rgb, w, h, nw, nh), x = new Float32Array(3 * 640 * 640), plane = 640 * 640;
    for (var y = 0; y < nh; y++) for (var xx = 0; xx < nw; xx++) {
      var s = (y * nw + xx) * 3, d = y * 640 + xx;
      x[d] = sm[s + 2]; x[plane + d] = sm[s + 1]; x[2 * plane + d] = sm[s];
    }
    return { data: x, scale: scale };
  }

  function refine(rgba, w, h, faces) {
    faces.forEach(function (f) {
      var d = Math.hypot(f.kps[1][0] - f.kps[0][0], f.kps[1][1] - f.kps[0][1]);
      if (!(d > 12)) return;
      var R = Math.round(0.3 * d), b = Math.max(1, Math.round(0.05 * d));
      [0, 1].forEach(function (j) {
        var e = f.kps[j], cx = Math.round(e[0]), cy = Math.round(e[1]);
        var x0 = Math.max(0, cx - R - b), y0 = Math.max(0, cy - R - b), x1 = Math.min(w - 1, cx + R + b), y1 = Math.min(h - 1, cy + R + b);
        var bw = x1 - x0 + 1, bh = y1 - y0 + 1, I = new Float64Array((bw + 1) * (bh + 1)), x, y;
        if (bw < 3 || bh < 3) return;
        for (y = 0; y < bh; y++) {
          var row = 0;
          for (x = 0; x < bw; x++) {
            var p = ((y0 + y) * w + x0 + x) * 4;
            row += 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
            I[(y + 1) * (bw + 1) + x + 1] = I[y * (bw + 1) + x + 1] + row;
          }
        }
        var best = 1e9, bx = cx, by = cy;
        for (y = Math.max(y0 + b, cy - R); y <= Math.min(y1 - b, cy + R); y++) for (x = Math.max(x0 + b, cx - R); x <= Math.min(x1 - b, cx + R); x++) {
          var dd = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) / (R * R);
          if (dd > 1) continue;
          var ax = x - x0 - b, ay = y - y0 - b, bx2 = x - x0 + b + 1, by2 = y - y0 + b + 1;
          var mean = (I[by2 * (bw + 1) + bx2] - I[ay * (bw + 1) + bx2] - I[by2 * (bw + 1) + ax] + I[ay * (bw + 1) + ax]) / ((2 * b + 1) * (2 * b + 1));
          var sc = mean + 40 * dd;
          if (sc < best) { best = sc; bx = x; by = y; }
        }
        e[0] = bx; e[1] = by;
      });
    });
    return faces;
  }

  return { decode: decode, input: input, refine: refine };
})();

var Pipeline = (function () {
  var SIZES = [256, 512, 768];

  function maps(ort, net, rgba, w, h) {
    var rgb = Core.rgbFromRgba(rgba, w * h), out = [];
    return SIZES.reduce(function (p, S) {
      return p.then(function () {
        var k = Math.min(1, S / Math.max(w, h)), nw = Math.max(8, Math.round(w * k / 8) * 8), nh = Math.max(8, Math.round(h * k / 8) * 8);
        var sm = Core.resize3(rgb, w, h, nw, nh), plane = nw * nh, x = new Float32Array(3 * plane), i;
        for (i = 0; i < plane; i++) { x[i] = sm[i * 3] / 255; x[plane + i] = sm[i * 3 + 1] / 255; x[2 * plane + i] = sm[i * 3 + 2] / 255; }
        var feeds = {};
        feeds[net.inputNames[0]] = new ort.Tensor('float32', x, [1, 3, nh, nw]);
        return net.run(feeds).then(function (res) {
          var y = res[net.outputNames[0]].data, d = new Float32Array(plane);
          for (i = 0; i < plane; i++) d[i] = 1 - Math.max(0, Math.min(1, y[i]));
          out.push({ d: d, w: nw, h: nh });
        });
      });
    }, Promise.resolve()).then(function () { return out; });
  }

  function faces(ort, det, rgba, w, h, fw, fh) {
    var inp = Faces.input(Core.rgbFromRgba(rgba, w * h), w, h);
    return det.run({ input: new ort.Tensor('float32', inp.data, [1, 3, 640, 640]) }).then(function (res) {
      var sx = fw / w, sy = fh / h, min = 0.04 * Math.min(w, h);
      return Faces.refine(rgba, w, h, Faces.decode(res, inp.scale, 0.7).filter(function (f) { return f.w >= min; }).slice(0, 3)).map(function (f) {
        return { score: f.score, x: f.x * sx, y: f.y * sy, w: f.w * sx, h: f.h * sy, kps: f.kps.map(function (p) { return [p[0] * sx, p[1] * sy]; }) };
      });
    });
  }

  function seg(ort, net, rgba, w, h) {
    var S = 256, sm = Core.resize3(Core.rgbFromRgba(rgba, w * h), w, h, S, S), x = new Float32Array(S * S * 3), feeds = {};
    for (var i = 0; i < x.length; i++) x[i] = sm[i] / 127.5 - 1;
    feeds[net.inputNames[0]] = new ort.Tensor('float32', x, [1, S, S, 3]);
    return net.run(feeds).then(function (res) { return { d: res[net.outputNames[0]].data, size: S }; });
  }

  return { maps: maps, faces: faces, seg: seg };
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
      if (!any || !fillFrom(labels, unknown, w, h)) break;
    }
    return labels;
  }

  function fillFrom(labels, unknown, w, h) {
    var n = w * h, queue = new Int32Array(n), qh = 0, qt = 0, known = 0, i;
    for (i = 0; i < n; i++) if (!unknown[i]) known++;
    if (!known) return false;
    for (i = 0; i < n; i++) {
      if (unknown[i]) continue;
      var x = i % w, y = (i - x) / w;
      if ((x > 0 && unknown[i - 1]) || (x < w - 1 && unknown[i + 1]) || (y > 0 && unknown[i - w]) || (y < h - 1 && unknown[i + w])) queue[qt++] = i;
    }
    while (qh < qt) {
      var p = queue[qh++], px = p % w, py = (p - px) / w;
      for (var q = 0; q < 4; q++) {
        var j = q === 0 ? (px > 0 ? p - 1 : -1) : q === 1 ? (px < w - 1 ? p + 1 : -1) : q === 2 ? (py > 0 ? p - w : -1) : (py < h - 1 ? p + w : -1);
        if (j >= 0 && unknown[j]) { unknown[j] = 0; labels[j] = labels[p]; queue[qt++] = j; }
      }
    }
    return true;
  }

  function borders(labels, w, h) {
    var b = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var i = y * w + x;
      if ((x > 0 && labels[i] !== labels[i - 1]) || (y > 0 && labels[i] !== labels[i - w])) b[i] = 1;
    }
    return b;
  }

  function numbers(labels, w, h, count, minFor) {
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
      var p = bestI[c], px = p % w;
      if (bestD[c] + 1 < (minFor ? minFor(labels[p]) : minR)) continue;
      out.push([px, (p - px) / w, labels[p] + 1, bestD[c] + 1]);
    }
    return out;
  }

  function swatchesOf(rgba, labels, n, k) {
    var j, i;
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
    return { remap: remap, swatches: swatches };
  }

  function flat(rgba, w, h, k, simplify, progress) {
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
    var sw = swatchesOf(rgba, labels, n, k), remap = sw.remap, swatches = sw.swatches;
    for (i = 0; i < n; i++) labels[i] = remap[labels[i]];
    return { labels: labels, swatches: swatches, border: borders(labels, w, h), numbers: numbers(labels, w, h, swatches.length), keep: Math.max(0, 1 - (simplify || 0) / 50) };
  }


  var SEG_ZONE = [0, 4, 2, 3, 1, 1];
  var KINDS = [
    { z: 0, t: 'Фон', h: 'Начинаем с фона — он лежит позади всего. Закрась области по номерам от светлых к тёмным, у края фигуры можно чуть заходить под неё' },
    { z: 1, t: 'Одежда', h: 'Сначала общий тон одежды, потом тени в складках. Складки веди по форме ткани, светлые места оставь светлыми' },
    { z: 2, t: 'Кожа: шея и руки', h: 'Положи основной тон кожи, потом тени: под подбородком, на сгибах, между пальцами. Переходы делай мягкими' },
    { z: 3, t: 'Лицо', h: 'Тон лица: сначала светлые места (лоб, скулы, спинка носа), потом тени у висков, под носом и под нижней губой. Глаза и губы пока не трогай' },
    { z: 4, t: 'Волосы', h: 'Волосы кладём прядями по направлению роста: сначала средний тон, потом тёмные пряди. Светлые блики оставь' },
    { z: 5, t: 'Брови', h: 'Брови рисуй короткими штрихами по росту волосков: у переносицы гуще и шире, к кончику тоньше' },
    { z: 6, part: 1, t: 'Глаза: белки и светлые места', h: 'Белки не делай чисто белыми, они чуть сероватые и в тени у век. Блик в зрачке оставь незакрашенным' },
    { z: 6, part: 2, t: 'Глаза: радужка, зрачок, ресницы', h: 'Радужка — круг, верхнее веко прикрывает её край. Зрачок — тёмный круг в центре. Линия ресниц самая тёмная. Блик не трогай — с ним глаз оживёт' },
    { z: 7, t: 'Губы', h: 'Верхняя губа обычно темнее нижней. Линия между губами самая тёмная, на нижней губе оставь светлый блик' }
  ];

  function zoneMap(seg, S, w, h) {
    var n = w * h, z = new Uint8Array(n), best = new Float32Array(n).fill(-1e9), plane = new Float32Array(S * S), i;
    for (var c = 0; c < 6; c++) {
      for (i = 0; i < S * S; i++) plane[i] = seg[i * 6 + c];
      var up = Core.resize1(plane, S, S, w, h);
      for (i = 0; i < n; i++) if (up[i] > best[i]) { best[i] = up[i]; z[i] = SEG_ZONE[c]; }
    }
    return z;
  }

  function faceZones(faces, w, h) {
    var eyes = [], brows = [], lips = [], D = 0;
    (faces || []).forEach(function (f) {
      var e0 = f.kps[0], e1 = f.kps[1], m0 = f.kps[3], m1 = f.kps[4];
      var d = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) || f.w * 0.4;
      var u = [(e1[0] - e0[0]) / d, (e1[1] - e0[1]) / d], v = [-u[1], u[0]];
      var mid = [(e0[0] + e1[0]) / 2, (e0[1] + e1[1]) / 2], mo = [(m0[0] + m1[0]) / 2, (m0[1] + m1[1]) / 2];
      if ((mo[0] - mid[0]) * v[0] + (mo[1] - mid[1]) * v[1] < 0) v = [-v[0], -v[1]];
      var at = function (p, a, b) { return [p[0] + u[0] * a + v[0] * b, p[1] + u[1] * a + v[1] * b]; };
      [e0, e1].forEach(function (e, j) {
        eyes.push({ c: at(e, 0, -0.02 * d), rx: 0.26 * d, ry: 0.15 * d, u: u });
        brows.push({ c: at(e, (j ? 1 : -1) * 0.04 * d, -0.37 * d), rx: 0.33 * d, ry: 0.13 * d, u: u });
      });
      lips.push({ c: at(mo, 0, 0.02 * d), rx: Math.hypot(m1[0] - m0[0], m1[1] - m0[1]) / 2 + 0.08 * d, ry: 0.18 * d, u: u });
      D = Math.max(D, d);
    });
    return { any: eyes.length > 0, d: D, eyes: Lines.ovals(eyes, w, h), brows: Lines.ovals(brows, w, h), lips: Lines.ovals(lips, w, h) };
  }

  function zoneMode(K, w, h, z, size) {
    if (size < 3) return;
    var n = w * h, x0 = w, y0 = h, x1 = -1, y1 = -1, keys = {}, i, x, y;
    for (i = 0; i < n; i++) if (K[i] >> 6 === z) {
      x = i % w; y = (i - x) / w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      keys[K[i]] = 1;
    }
    var list = Object.keys(keys).map(Number);
    if (x1 < 0 || list.length < 2) return;
    var bw = x1 - x0 + 1, bh = y1 - y0 + 1, r = size >> 1, best = new Float32Array(bw * bh).fill(-1), out = new Uint16Array(bw * bh), tmp = new Float32Array(bw * bh);
    list.forEach(function (key) {
      var s, t;
      for (y = 0; y < bh; y++) {
        var row = (y + y0) * w + x0;
        s = 0;
        for (x = 0; x <= r && x < bw; x++) if (K[row + x] === key) s++;
        for (x = 0; x < bw; x++) {
          tmp[y * bw + x] = s;
          if (x + r + 1 < bw && K[row + x + r + 1] === key) s++;
          if (x - r >= 0 && K[row + x - r] === key) s--;
        }
      }
      for (x = 0; x < bw; x++) {
        t = 0;
        for (y = 0; y <= r && y < bh; y++) t += tmp[y * bw + x];
        for (y = 0; y < bh; y++) {
          var q = y * bw + x;
          if (t > best[q]) { best[q] = t; out[q] = key; }
          if (y + r + 1 < bh) t += tmp[(y + r + 1) * bw + x];
          if (y - r >= 0) t -= tmp[(y - r) * bw + x];
        }
      }
    });
    for (y = 0; y < bh; y++) for (x = 0; x < bw; x++) {
      i = (y + y0) * w + x + x0;
      if (K[i] >> 6 === z && best[y * bw + x] > 0) K[i] = out[y * bw + x];
    }
  }

  function zoneSpecks(K, w, h, minFor) {
    for (var round = 0; round < 2; round++) {
      var cc = Core.components(null, w, h, false, K), unknown = new Uint8Array(w * h), any = false;
      for (var i = 0; i < K.length; i++) if (cc.stats[cc.lab[i] - 1].area < minFor(K[i] >> 6)) { unknown[i] = 1; any = true; }
      if (!any || !fillFrom(K, unknown, w, h)) break;
    }
  }

  function zoned(rgba, w, h, k, simplify, ai) {
    var n = w * h, scale = Math.max(w, h) / 1000, i, j, c, z;
    var Z = zoneMap(ai.seg, ai.size, w, h), cnt = new Uint32Array(8);
    for (i = 0; i < n; i++) cnt[Z[i]]++;
    if (n - cnt[0] < n * 0.03) return null;
    var tiny = new Uint8Array(n), anyTiny = false;
    for (i = 0; i < n; i++) if (cnt[Z[i]] < n * 0.002) { tiny[i] = 1; anyTiny = true; }
    if (anyTiny && !fillFrom(Z, tiny, w, h)) return null;
    var fz = faceZones(ai.faces, w, h), D = fz.d;
    if (fz.any) for (i = 0; i < n; i++) {
      z = Z[i];
      if (fz.eyes[i] && z >= 2) Z[i] = 6;
      else if (fz.brows[i] && (z === 3 || z === 4)) Z[i] = 5;
      else if (fz.lips[i] && z === 3) Z[i] = 7;
    }
    cnt.fill(0);
    for (i = 0; i < n; i++) cnt[Z[i]]++;
    var t = Math.pow(Math.max(0, Math.min(1, (simplify || 0) / 100)), 1.5);
    var smooth = Core.dtFilter(Core.rgbFromRgba(rgba, n), w, h, (2.5 + 9 * t) * scale, 0.08 + 0.12 * t, 2 + Math.round(t));
    var lab = Core.labImage(smooth, n), raw = Core.labImage(Core.rgbFromRgba(rgba, n), n), rand = rng(7);
    var start = new Uint32Array(9), pos = new Uint32Array(8), idx = new Int32Array(n);
    for (z = 0; z < 8; z++) start[z + 1] = start[z] + cnt[z];
    for (i = 0; i < n; i++) { z = Z[i]; idx[start[z] + pos[z]++] = i; }
    var kz = [0, 0, 0, 0, 0, 2, 5, 3], thrFace = [0, 0, 0, 0, 0, 6, 5, 4], centers = [], czone = [], ccount = [], cid = new Int16Array(n), q, pi, bi, bd, e, nb = start[5];
    var gm = Math.min(nb, 60000), gs = new Float32Array(gm * 3);
    for (i = 0; i < gm; i++) { pi = idx[Math.floor(rand() * nb)]; for (c = 0; c < 3; c++) gs[i * 3 + c] = lab[pi * 3 + c]; }
    var gk = Math.max(1, Math.min(k, gm)), G = kmeans(gs, gm, gk, rand);
    for (j = 0; j < gk; j++) { centers.push([G[j * 3], G[j * 3 + 1], G[j * 3 + 2]]); czone.push(-1); ccount.push(0); }
    for (q = 0; q < nb; q++) {
      pi = idx[q]; bi = 0; bd = 1e18;
      for (j = 0; j < gk; j++) {
        e = (lab[pi * 3] - G[j * 3]) * (lab[pi * 3] - G[j * 3]) + (lab[pi * 3 + 1] - G[j * 3 + 1]) * (lab[pi * 3 + 1] - G[j * 3 + 1]) + (lab[pi * 3 + 2] - G[j * 3 + 2]) * (lab[pi * 3 + 2] - G[j * 3 + 2]);
        if (e < bd) { bd = e; bi = j; }
      }
      cid[pi] = bi; ccount[bi]++;
    }
    var faceCnt = new Uint32Array(gk);
    for (q = start[3]; q < start[4]; q++) faceCnt[cid[idx[q]]]++;
    for (z = 5; z < 8; z++) {
      if (!cnt[z]) continue;
      var m = Math.min(cnt[z], 20000), sample = new Float32Array(m * 3);
      for (i = 0; i < m; i++) { pi = idx[start[z] + Math.floor(rand() * cnt[z])]; for (c = 0; c < 3; c++) sample[i * 3 + c] = raw[pi * 3 + c]; }
      var kk = Math.max(1, Math.min(kz[z], m)), cen = kmeans(sample, m, kk, rand), map = [], major = [];
      for (j = 0; j < gk; j++) if (faceCnt[j] >= cnt[3] * (z === 5 ? 0.15 : 0.03)) major.push(j);
      for (j = 0; j < kk; j++) {
        var cc = [cen[j * 3], cen[j * 3 + 1], cen[j * 3 + 2]], to = -1, best = thrFace[z];
        major.forEach(function (fc) { var d = de2000(cc, centers[fc]); if (d < best) { best = d; to = fc; } });
        if (to >= 0) { map.push([to, 1]); continue; }
        best = 4;
        for (var g = 0; g < gk; g++) { var d = de2000(cc, centers[g]); if (d < best) { best = d; to = g; } }
        if (to >= 0) { map.push([to, 0]); continue; }
        map.push([centers.length, 0]); centers.push(cc); czone.push(z); ccount.push(0);
      }
      for (q = start[z]; q < start[z + 1]; q++) {
        pi = idx[q]; bi = 0; bd = 1e18;
        for (j = 0; j < kk; j++) {
          e = (raw[pi * 3] - cen[j * 3]) * (raw[pi * 3] - cen[j * 3]) + (raw[pi * 3 + 1] - cen[j * 3 + 1]) * (raw[pi * 3 + 1] - cen[j * 3 + 1]) + (raw[pi * 3 + 2] - cen[j * 3 + 2]) * (raw[pi * 3 + 2] - cen[j * 3 + 2]);
          if (e < bd) { bd = e; bi = j; }
        }
        cid[pi] = map[bi][0]; ccount[map[bi][0]]++;
        if (map[bi][1]) Z[pi] = 3;
      }
    }
    var palOf = centers.map(function (_, ci) { return Math.min(ci, 63); }), pal = centers.slice(0, 64);
    var K = new Uint16Array(n);
    for (i = 0; i < n; i++) K[i] = Z[i] * 64 + Math.max(0, palOf[cid[i]]);
    var bigSize = Math.max(3, Math.round((3 + 12 * t) * scale)) | 1, fine = D > 140 ? 3 : 1;
    for (z = 0; z < 8; z++) zoneMode(K, w, h, z, z >= 5 ? fine : bigSize);
    var bigMin = Math.max(6, Math.floor(n * (0.00003 + 0.0012 * t))), fineMin = Math.max(2, Math.floor(D * D * (0.00025 + 0.004 * t)));
    zoneSpecks(K, w, h, function (q) { return q >= 5 ? fineMin : bigMin; });
    var P = new Uint8Array(n);
    for (i = 0; i < n; i++) { Z[i] = K[i] >> 6; P[i] = K[i] & 63; }
    var sw = swatchesOf(rgba, P, n, pal.length), labels = new Uint8Array(n);
    var sl = sw.swatches.map(function (q) { return Core.rgbToLab(q.rgb[0], q.rgb[1], q.rgb[2]); }), to = [], kept = [], merged = false;
    sw.swatches.map(function (_, q) { return q; }).sort(function (a, b) { return sw.swatches[b].percent - sw.swatches[a].percent; }).forEach(function (a) {
      for (var q = 0; q < kept.length; q++) if (de2000(sl[a], sl[kept[q]]) < 2) { to[a] = q; merged = true; return; }
      to[a] = kept.length; kept.push(a);
    });
    if (merged) {
      for (i = 0; i < n; i++) { P[i] = to[sw.remap[P[i]]]; K[i] = Z[i] * 64 + P[i]; }
      sw = swatchesOf(rgba, P, n, kept.length);
    }
    for (i = 0; i < n; i++) labels[i] = sw.remap[P[i]];
    var L = sw.swatches.map(function (s) { return Core.rgbToLab(s.rgb[0], s.rgb[1], s.rgb[2])[0]; });
    var eyeCols = {}, dark = {};
    for (i = 0; i < n; i++) if (Z[i] === 6) eyeCols[labels[i]] = 1;
    var eyeList = Object.keys(eyeCols).map(Number).sort(function (a, b) { return L[a] - L[b]; });
    if (eyeList.length > 1) eyeList.forEach(function (e, q) { if (q === 0 || L[e] < 35) dark[e] = 1; });
    var stepOf = new Uint8Array(n), steps = [{ kind: 'scheme' }], kindOf = function (i) { var q = Z[i]; return q < 6 ? q : q === 6 ? (dark[labels[i]] ? 7 : 6) : 8; };
    var kc = new Uint32Array(9);
    for (i = 0; i < n; i++) kc[kindOf(i)]++;
    var stepFor = new Int16Array(9).fill(-1), prevStep = -1;
    KINDS.forEach(function (kd, q) {
      if (!kc[q]) return;
      if (kd.z < 5 && kc[q] < n * 0.0005 && prevStep > 0) { stepFor[q] = prevStep; return; }
      stepFor[q] = prevStep = steps.length;
      steps.push({ kind: 'zone', title: kd.t, hint: kd.h, z: kd.z, colors: [], x0: w, y0: h, x1: 0, y1: 0 });
    });
    KINDS.forEach(function (kd, q) { if (stepFor[q] < 0) stepFor[q] = Math.max(1, prevStep); });
    var used = steps.map(function () { return {}; });
    for (i = 0; i < n; i++) {
      var si = stepFor[kindOf(i)], st = steps[si];
      stepOf[i] = si; used[si][labels[i]] = 1;
      var x = i % w, y = (i - x) / w;
      if (x < st.x0) st.x0 = x; if (x > st.x1) st.x1 = x; if (y < st.y0) st.y0 = y; if (y > st.y1) st.y1 = y;
    }
    steps.forEach(function (st, si) {
      if (st.kind !== 'zone') return;
      st.colors = Object.keys(used[si]).map(Number).sort(function (a, b) { return a - b; });
      st.focus = st.z >= 3 && st.z !== 4 ? focusBox(st, w, h) : null;
      delete st.x0; delete st.y0; delete st.x1; delete st.y1;
    });
    steps.push({ kind: 'done' });
    var border = new Uint8Array(n);
    for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) {
      i = yy * w + xx;
      if ((xx > 0 && K[i] !== K[i - 1]) || (yy > 0 && K[i] !== K[i - w])) border[i] = 1;
    }
    var nums = numbers(K, w, h, 0, function (key) { return (key >> 6) >= 5 ? Math.max(2.5, D * 0.035) : Math.max(5, Math.max(w, h) / 160); })
      .map(function (nb) { var p = nb[1] * w + nb[0]; return [nb[0], nb[1], labels[p] + 1, nb[3], stepOf[p]]; });
    return { labels: labels, swatches: sw.swatches, border: border, numbers: nums, keep: Math.max(0, 1 - (simplify || 0) / 50), steps: steps, stepOf: stepOf };
  }

  function focusBox(st, w, h) {
    var bw = st.x1 - st.x0 + 1, bh = st.y1 - st.y0 + 1, cx = (st.x0 + st.x1) / 2, cy = (st.y0 + st.y1) / 2;
    var sw = Math.max(bw * 1.7, w * 0.18), sh = Math.max(bh * 1.7, h * 0.18);
    return [Math.max(0, (cx - sw / 2) / w), Math.max(0, (cy - sh / 2) / h), Math.min(1, (cx + sw / 2) / w), Math.min(1, (cy + sh / 2) / h)];
  }

  function build(rgba, w, h, k, simplify, progress, ai) {
    var z = ai && ai.seg ? zoned(rgba, w, h, k, simplify, ai) : null;
    return z || flat(rgba, w, h, k, simplify, progress);
  }

  function stepCount(pal) { return pal.steps ? pal.steps.length : pal.swatches.length + 2; }

  function stepTitle(pal, step) {
    var last = stepCount(pal) - 1;
    if (step === 0) return ['Схема', pal.steps ? 'Раскраска по номерам: номер в области = номер цвета в палитре. Пойдём по частям: фон, одежда, кожа, лицо, волосы, а глаза и губы в конце' : 'Раскраска по номерам: номер в области = номер цвета в палитре. Начинай со светлых цветов, тёмные клади в конце'];
    if (step === last) return ['Готово', 'Так выглядит готовая работа. Сравни со своей и при желании добавь блики и тени поверх'];
    if (pal.steps) {
      var st = pal.steps[step];
      return [st.title, st.hint + '. Цвета: ' + st.colors.map(function (c) { return c + 1; }).join(', ')];
    }
    var tip = 'Закрась все области этого цвета. Сначала обведи границу аккуратно, потом заполни середину';
    if (step === 1) tip = 'Начинаем с самого светлого. Светлый цвет легко перекрыть тёмным, а наоборот сложно';
    else if (step === last - 1) tip = 'Самый тёмный цвет кладём последним, он делает рисунок объёмным. Не торопись у краёв';
    var name = pal.swatches[step - 1].name;
    return [name.charAt(0).toUpperCase() + name.slice(1), tip];
  }

  function renderZoned(pal, w, h, step, rgba) {
    var n = w * h, out = new Uint8ClampedArray(n * 4), labels = pal.labels, border = pal.border, sw = pal.swatches, so = pal.stepOf;
    var keep = rgba ? pal.keep : 0, i, p, mask = new Uint8Array(n);
    for (i = 0; i < n; i++) if (so[i] === step) mask[i] = 1;
    var ring = Core.dilateBox(mask, w, h, Math.max(3, Math.round(3 * Math.max(w, h) / 1000)) | 1);
    for (i = 0; i < n; i++) {
      p = i * 4;
      if (ring[i] && !mask[i]) { out[p] = 255; out[p + 1] = 110; out[p + 2] = 40; }
      else if (so[i] <= step) {
        var c = sw[labels[i]].rgb, q = i * 4;
        out[p] = c[0] + keep * (rgba ? rgba[q] - c[0] : 0); out[p + 1] = c[1] + keep * (rgba ? rgba[q + 1] - c[1] : 0); out[p + 2] = c[2] + keep * (rgba ? rgba[q + 2] - c[2] : 0);
      } else { var v = border[i] ? 175 : 250; out[p] = v; out[p + 1] = v; out[p + 2] = v; }
      out[p + 3] = 255;
    }
    return out;
  }

  function render(pal, w, h, step, rgba) {
    if (pal.steps && step > 0 && step < pal.steps.length - 1) return renderZoned(pal, w, h, step, rgba);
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

if (typeof module !== 'undefined') module.exports = { Core: Core, Contour: Contour, Lines: Lines, Faces: Faces, Pipeline: Pipeline, Colors: Colors };
