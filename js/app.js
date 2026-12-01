/* FlowBalance — application state, persistence, actions */
(function (FB) {
  'use strict';
  var KEY = 'flowbalance.v1';
  var A = FB.app = {};
  var store = { projects: [], currentId: null, prefs: {} };
  A.sel = null;
  A.result = null;
  var undo = [], redo = [];
  var solveTimer = null;

  A.uid = function (prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  function nextId(list, prefix) {
    var n = 0;
    list.forEach(function (x) { var m = new RegExp('^' + prefix + '(\\d+)$').exec(x.id); if (m) n = Math.max(n, +m[1]); });
    return prefix + (n + 1);
  }
  A.nextId = nextId;

  A.blankProject = function (name, method, flowUnit) {
    return {
      id: A.uid('p'), name: name || 'Untitled problem', description: '',
      settings: { method: method || 'extent', flowUnit: flowUnit || 'kmol/h', basis: 'mol' },
      components: [], reactions: [], units: [], streams: [], processSpecs: [], equations: [], created: Date.now()
    };
  };
  function normalize(p) {
    p.settings = Object.assign({ method: 'extent', flowUnit: 'kmol/h', basis: 'mol' }, p.settings || {});
    ['components', 'reactions', 'units', 'streams', 'processSpecs', 'equations'].forEach(function (k) { if (!Array.isArray(p[k])) p[k] = []; });
    p.units.forEach(function (u) { u.specs = u.specs || []; u.reactions = u.reactions || []; });
    p.streams.forEach(function (s) { s.specs = s.specs || []; if (s.components === undefined) s.components = null; });
    if (!p.id) p.id = A.uid('p');
    return p;
  }
  A.fromExample = function (key) {
    var ex = FB.EXAMPLES.find(function (e) { return e.key === key; });
    var p = normalize(ex.build());
    p.id = A.uid('p');
    p.example = key;
    p.created = Date.now();
    return p;
  };

  A.load = function () {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && Array.isArray(s.projects) && s.projects.length) {
          store = s;
          store.projects.forEach(normalize);
          store.prefs = store.prefs || {};
          if (!store.projects.some(function (p) { return p.id === store.currentId; })) store.currentId = store.projects[0].id;
          return;
        }
      }
    } catch (e) { /* storage unavailable */ }
    var first = A.fromExample('distillation');
    store = { projects: [first], currentId: first.id, prefs: { welcome: true } };
  };
  var saveTimer = null;
  A.save = function () {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* ignore */ }
    }, 150);
  };
  A.store = function () { return store; };
  A.project = function () { return store.projects.find(function (p) { return p.id === store.currentId; }) || store.projects[0]; };
  A.prefs = function () { return store.prefs; };

  A.switchProject = function (id) {
    store.currentId = id;
    A.sel = null; undo = []; redo = [];
    A.result = null;
    A.save();
    FB.ui.renderAll();
    setTimeout(FB.canvas.fit, 30);
    A.solveNow();
  };
  A.addProject = function (p, switchTo) {
    store.projects.push(normalize(p));
    if (switchTo !== false) A.switchProject(p.id); else A.save();
  };
  A.deleteProject = function (id) {
    store.projects = store.projects.filter(function (p) { return p.id !== id; });
    if (!store.projects.length) store.projects.push(A.blankProject('Untitled problem'));
    if (store.currentId === id) A.switchProject(store.projects[0].id); else { A.save(); FB.ui.renderHeader(); }
  };

  /* ---------- undo ---------- */
  A.pushUndo = function (snap) {
    undo.push(snap || JSON.stringify(A.project()));
    if (undo.length > 80) undo.shift();
    redo = [];
    FB.ui.updateUndoButtons();
  };
  function restore(json) {
    var p = normalize(JSON.parse(json));
    var i = store.projects.findIndex(function (x) { return x.id === p.id; });
    if (i >= 0) store.projects[i] = p;
    if (A.sel) {
      var ok = A.sel.type === 'unit' ? p.units.some(function (u) { return u.id === A.sel.id; }) : p.streams.some(function (s) { return s.id === A.sel.id; });
      if (!ok) A.sel = null;
    }
    A.save();
    A.afterChange({});
  }
  A.undo = function () { if (!undo.length) return; redo.push(JSON.stringify(A.project())); restore(undo.pop()); FB.ui.updateUndoButtons(); };
  A.redo = function () { if (!redo.length) return; undo.push(JSON.stringify(A.project())); restore(redo.pop()); FB.ui.updateUndoButtons(); };
  A.canUndo = function () { return undo.length > 0; };
  A.canRedo = function () { return redo.length > 0; };

  /** Apply a change to the current project. opts.keepInspector: don't rebuild the inspector (used while typing). */
  A.commit = function (fn, opts) {
    A.pushUndo();
    fn(A.project());
    A.save();
    A.afterChange(opts || {});
  };
  A.afterChange = function (opts) {
    opts = opts || {};
    FB.canvas.render();
    if (!opts.keepInspector) FB.ui.renderInspector();
    FB.ui.renderHeader();
    if (!opts.keepPage) FB.ui.renderCurrentPage();
    if (!opts.noSolve) A.scheduleSolve();
  };

  /* ---------- solving ---------- */
  A.scheduleSolve = function () {
    clearTimeout(solveTimer);
    FB.ui.setStatusBusy();
    solveTimer = setTimeout(A.solveNow, 220);
  };
  A.solveNow = function () {
    clearTimeout(solveTimer);
    try {
      A.result = FB.solve(A.project());
    } catch (e) {
      console.error(e);
      A.result = null;
      FB.ui.toast('Solver error: ' + e.message);
    }
    FB.canvas.render();
    FB.ui.refreshComputed();
    FB.ui.renderStatus();
    FB.ui.renderCurrentPage(true);
  };
  A.displayBasis = function () { return A.project().settings.basis === 'mass' ? 'mass' : 'mol'; };
  A.showDOF = function () { return store.prefs.showDOF !== false; };

  /* ---------- selection ---------- */
  A.select = function (sel) {
    A.sel = sel;
    FB.canvas.render();
    FB.ui.renderInspector();
    FB.ui.openInspectorOnMobile(!!sel);
  };

  /* ---------- flowchart actions ---------- */
  A.addUnit = function (type, x, y) {
    var t = FB.UNIT_TYPES[type];
    var p = A.project();
    var id = nextId(p.units, 'U');
    if (x === undefined) {
      var c = FB.canvas.centerWorld();
      x = Math.round(c.x / 10) * 10; y = Math.round(c.y / 10) * 10;
      // avoid stacking
      for (var k = 0; k < 20 && p.units.some(function (u) { return Math.abs(u.x - x) < 40 && Math.abs(u.y - y) < 40; }); k++) { x += 30; y += 30; }
    }
    var count = p.units.filter(function (u) { return u.type === type; }).length + 1;
    var name = t.label + (count > 1 || type === 'feed' || type === 'product' ? ' ' + count : '');
    var u = { id: id, type: type, name: name, x: x, y: y, reactions: [], specs: [] };
    if (type === 'custom') u.behavior = 'balance';
    A.commit(function (pp) {
      pp.units.push(u);
      if (t.behavior === 'react') {
        // tick every reaction automatically when it is the only reactor
        var reactors = pp.units.filter(function (x) { return FB.behaviorOf(x) === 'react'; });
        if (reactors.length === 1 && pp.reactions.length) u.reactions = pp.reactions.map(function (r) { return r.id; });
      }
    });
    A.select({ type: 'unit', id: id });
    return u;
  };

  A.addStream = function (from, to) {
    var p = A.project();
    var a = p.units.find(function (u) { return u.id === from; }), b = p.units.find(function (u) { return u.id === to; });
    if (!a || !b) return;
    if (FB.behaviorOf(a) === 'product') { FB.ui.toast('Streams cannot leave a product.'); return; }
    if (FB.behaviorOf(b) === 'feed') { FB.ui.toast('Streams cannot enter a feed.'); return; }
    if (from === to) { FB.ui.toast('A stream needs two different units.'); return; }
    if (FB.behaviorOf(a) === 'feed' && p.streams.some(function (s) { return s.from === from; })) { FB.ui.toast(a.name + ' already has a stream. Add another feed for a second stream.'); return; }
    if (FB.behaviorOf(b) === 'product' && p.streams.some(function (s) { return s.to === to; })) { FB.ui.toast(b.name + ' already has a stream. Add another product.'); return; }
    var id = nextId(p.streams, 'S');
    A.commit(function (pp) {
      pp.streams.push({ id: id, name: uniqueStreamName(pp, id), from: from, to: to, components: null, specs: [] });
    });
    A.select({ type: 'stream', id: id });
    FB.ui.toast('New stream ' + id + ': ' + a.name + ' → ' + b.name + '. Wrong way round? Use ⇄ Reverse in its panel.');
  };
  function uniqueStreamName(p, base) {
    var name = base, k = 1;
    while (p.streams.some(function (s) { return s.name === name; })) name = base + '_' + (k++);
    return name;
  }
  A.addTerminalAndStream = function (unitId, dir, x, y) {
    var p = A.project();
    var u = p.units.find(function (q) { return q.id === unitId; });
    if (!u) return;
    var type = dir === 'out' ? 'product' : 'feed';
    if (dir === 'out' && FB.behaviorOf(u) === 'product') return;
    if (dir === 'in' && FB.behaviorOf(u) === 'feed') return;
    A.pushUndo();
    var uid = nextId(p.units, 'U');
    var count = p.units.filter(function (q) { return q.type === type; }).length + 1;
    p.units.push({ id: uid, type: type, name: FB.UNIT_TYPES[type].label + ' ' + count, x: x + (dir === 'out' ? 30 : -30), y: y, reactions: [], specs: [] });
    var sid = nextId(p.streams, 'S');
    p.streams.push({ id: sid, name: uniqueStreamName(p, sid), from: dir === 'out' ? unitId : uid, to: dir === 'out' ? uid : unitId, components: null, specs: [] });
    A.save();
    A.afterChange({});
    A.select({ type: 'stream', id: sid });
  };

  A.deleteSelection = function () {
    var s = A.sel;
    if (!s) return;
    A.commit(function (p) {
      if (s.type === 'unit') {
        p.units = p.units.filter(function (u) { return u.id !== s.id; });
        p.streams = p.streams.filter(function (st) { return st.from !== s.id && st.to !== s.id; });
      } else if (s.type === 'stream') {
        p.streams = p.streams.filter(function (st) { return st.id !== s.id; });
      }
    });
    A.select(null);
  };

  A.renameComponent = function (oldId, newId) {
    A.commit(function (p) {
      var c = p.components.find(function (x) { return x.id === oldId; });
      if (!c) return;
      c.id = newId;
      var re = new RegExp('(^|[^A-Za-z0-9_])' + oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'g');
      p.reactions.forEach(function (r) { r.equation = r.equation.replace(re, '$1' + newId); });
      p.equations.forEach(function (e) { e.text = e.text.replace(new RegExp('\\.' + oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'g'), '.' + newId); });
      p.streams.forEach(function (s) { if (Array.isArray(s.components)) s.components = s.components.map(function (x) { return x === oldId ? newId : x; }); });
      var fix = function (sp) { ['comp', 'a', 'b', 'product', 'reactant', 'desired', 'undesired', 'limiting'].forEach(function (k) { if (sp[k] === oldId) sp[k] = newId; }); };
      p.streams.forEach(function (s) { s.specs.forEach(fix); });
      p.units.forEach(function (u) { u.specs.forEach(fix); });
      p.processSpecs.forEach(fix);
    });
  };

  A.exportProject = function (p) {
    var blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    download(blob, (p.name || 'problem').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '.flowbalance.json');
  };
  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  A.download = download;
  A.importFile = function (file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var p = JSON.parse(r.result);
        if (!p || !Array.isArray(p.units)) throw new Error('Not a FlowBalance file');
        p.id = A.uid('p');
        A.addProject(p);
        FB.ui.toast('Imported "' + p.name + '"');
      } catch (e) { FB.ui.toast('Could not import: ' + e.message); }
    };
    r.readAsText(file);
  };

  document.addEventListener('DOMContentLoaded', function () {
    A.load();
    FB.ui.init();
    setTimeout(function () { FB.canvas.fit(); A.solveNow(); }, 30);
  });
})(window.FB);
