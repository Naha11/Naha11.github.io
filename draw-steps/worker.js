'use strict';
importScripts('core.js');

onmessage = function (e) {
  var m = e.data;
  try {
    if (m.type === 'contour') {
      var layers = Contour.build(m.rgba, m.w, m.h, m.detail);
      var renders = layers.map(function (_, i) { return Contour.render(layers, m.w, m.h, i); });
      postMessage({ type: 'contour', id: m.id, renders: renders }, renders.map(function (r) { return r.buffer; }));
    } else {
      var pal = Colors.build(m.rgba, m.w, m.h, m.k, m.simplify);
      postMessage({ type: 'colors', id: m.id, pal: pal }, [pal.labels.buffer, pal.border.buffer]);
    }
  } catch (err) {
    postMessage({ type: 'error', kind: m.type, id: m.id, message: String((err && err.message) || err) });
  }
};
