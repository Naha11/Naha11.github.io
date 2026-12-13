'use strict';
importScripts('core.js');

var ai = null, cache = { token: null, job: null }, chain = Promise.resolve(), latest = 0, ep = 'wasm';

function adapter() {
  if (!self.navigator.gpu) return Promise.resolve(null);
  return navigator.gpu.requestAdapter().catch(function () { return null; });
}

function open(eps) {
  var opt = { executionProviders: eps, graphOptimizationLevel: 'all' };
  return ort.InferenceSession.create('models/lines.onnx', opt).then(function (net) {
    return ort.InferenceSession.create('models/face.onnx', opt).then(function (det) {
      return ort.InferenceSession.create('models/seg.onnx', opt).catch(function () { return null; }).then(function (seg) { return [net, det, seg]; });
    });
  });
}

function loadAi() {
  if (ai) return ai;
  ai = adapter().then(function (gpu) {
    importScripts(gpu ? 'ort/ort.webgpu.min.js' : 'ort/ort.wasm.min.js');
    ort.env.wasm.wasmPaths = new URL('ort/', self.location.href).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
    ort.env.wasm.proxy = false;
    ep = gpu ? 'webgpu' : 'wasm';
    if (!gpu) return open(['wasm']);
    return open(['webgpu']).catch(function () { ep = 'wasm'; return open(['wasm']); });
  }).then(function (s) { return { net: s[0], det: s[1], seg: s[2] }; });
  ai.catch(function () { ai = null; });
  return ai;
}

function plain(m) {
  var layers = Contour.build(m.rgba, m.w, m.h, m.detail);
  return {
    renders: layers.map(function (_, i) { return Contour.render(layers, m.w, m.h, i); }),
    steps: Contour.STEPS.map(function (t) { return { title: t[0], hint: t[1], focus: null }; }),
    rw: m.w, rh: m.h, ai: false
  };
}

function analyse(m, s) {
  if (cache.token === m.token && cache.job) return cache.job;
  var job = chain.then(function () {
    postMessage({ type: 'progress', kind: 'contour', id: m.id, text: 'Рисую линии…' });
    return Pipeline.maps(ort, s.net, m.rgba, m.w, m.h);
  }).then(function (maps) {
    return Pipeline.faces(ort, s.det, m.rgba, m.w, m.h, maps[2].w, maps[2].h).catch(function () { return []; }).then(function (faces) {
      var seg = s.seg ? Pipeline.seg(ort, s.seg, m.rgba, m.w, m.h).catch(function () { return null; }) : null;
      return Promise.resolve(seg).then(function (sg) { return { maps: maps, faces: faces, seg: sg }; });
    });
  });
  chain = job.catch(function () {});
  cache = { token: m.token, job: job };
  job.catch(function () { if (cache.job === job) cache = { token: null, job: null }; });
  return job;
}

function smart(m) {
  var t0 = Date.now();
  return loadAi().then(function (s) { return analyse(m, s); }).then(function (c) {
    if (m.id !== latest) return null;
    var t1 = Date.now(), fw = c.maps[2].w, fh = c.maps[2].h, steps = Lines.build(c.maps, c.faces, fw, fh, m.detail);
    postMessage({ type: 'log', text: 'ai ' + (t1 - t0) + 'ms build ' + (Date.now() - t1) + 'ms ' + ep + ' threads ' + ort.env.wasm.numThreads });
    return {
      renders: steps.map(function (_, i) { return Lines.render(steps, fw, fh, i); }),
      steps: steps.map(function (s) { return { title: s.title, hint: s.hint, focus: s.focus || null }; }),
      rw: fw, rh: fh, ai: true, faces: c.faces.length, ms: Date.now() - t0,
      zones: c.seg ? {
        seg: c.seg.d.slice(), size: c.seg.size,
        faces: c.faces.map(function (f) {
          var sx = m.w / fw, sy = m.h / fh;
          return { x: f.x * sx, y: f.y * sy, w: f.w * sx, h: f.h * sy, kps: f.kps.map(function (p) { return [p[0] * sx, p[1] * sy]; }) };
        })
      } : null
    };
  });
}

function send(m, r) {
  if (!r || m.id !== latest) return;
  postMessage({ type: 'contour', id: m.id, token: m.token, renders: r.renders, steps: r.steps, rw: r.rw, rh: r.rh, ai: r.ai, faces: r.faces || 0, ms: r.ms || 0, zones: r.zones || null },
    r.renders.map(function (x) { return x.buffer; }));
}

onmessage = function (e) {
  var m = e.data;
  if (m.type === 'contour') {
    latest = m.id;
    smart(m).then(function (r) { send(m, r); }).catch(function (err) {
      if (m.id !== latest) return;
      postMessage({ type: 'log', text: 'ai off: ' + String((err && err.message) || err) });
      try { send(m, plain(m)); } catch (err2) { postMessage({ type: 'error', kind: 'contour', id: m.id, message: String(err2) }); }
    });
    return;
  }
  try {
    var pal = Colors.build(m.rgba, m.w, m.h, m.k, m.simplify, null, m.ai);
    postMessage({ type: 'colors', id: m.id, pal: pal }, [pal.labels.buffer, pal.border.buffer].concat(pal.stepOf ? [pal.stepOf.buffer] : []));
  } catch (err) {
    postMessage({ type: 'error', kind: m.type, id: m.id, message: String((err && err.message) || err) });
  }
};
