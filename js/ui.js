/* FlowBalance — user interface: header, palette, inspector, pages, modals */
(function (FB) {
  'use strict';
  var UI = FB.ui = {};
  var A = FB.app;
  var esc = FB.esc;
  var fmtN = FB.fmtN;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  var view = 'flowchart';
  var resultsMode = 'n';
  var lastEqInput = null;

  function P() { return A.project(); }
  function units() { return FB.FLOW_UNITS[P().settings.flowUnit] || FB.FLOW_UNITS['kmol/h']; }
  function F(id) { return FB.chem.formulaHTML(id); }
  function unitById(id) { return P().units.find(function (u) { return u.id === id; }); }
  function streamById(id) { return P().streams.find(function (s) { return s.id === id; }); }
  function sys() { return A.result ? A.result.sys : null; }

  /* ---------- number input parsing ---------- */
  function parseVal(str, mode) {
    var s = String(str).trim().replace(/,/g, '');
    if (s === '') return null;
    var pct = /%$/.test(s);
    if (pct) s = s.slice(0, -1).trim();
    if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return NaN;
    var v = parseFloat(s);
    if (pct && mode !== 'pct') v /= 100;
    return v;
  }
  var FRACTION_KINDS = { conversion: 1, splitFraction: 1, recovery: 1, overallConversion: 1, x: 1, w: 1 };
  var PCT_KINDS = { excessAir: 1, excessReactant: 1 };

  /* ================= init ================= */
  UI.init = function () {
    renderPalette();
    FB.canvas.init($('#canvas'), $('#canvasWrap'));
    bindHeader();
    bindCanvasToolbar();
    bindInspector();
    bindPages();
    bindKeys();
    UI.renderAll();
  };
  UI.renderAll = function () {
    UI.renderHeader();
    FB.canvas.render();
    UI.renderInspector();
    UI.renderCurrentPage();
    UI.renderStatus();
    UI.updateUndoButtons();
    UI.updateCanvasHint();
  };

  /* ================= header ================= */
  function bindHeader() {
    $('#projectBtn').addEventListener('click', openProblems);
    $('#methodSelect').addEventListener('change', function (e) {
      var v = e.target.value;
      A.commit(function (p) { p.settings.method = v; });
      UI.toast('Method: ' + FB.METHODS[v].label);
    });
    $('#flowUnitSelect').addEventListener('change', function (e) {
      var v = e.target.value;
      A.commit(function (p) { p.settings.flowUnit = v; });
    });
    $('#statusChip').addEventListener('click', function () { UI.showView('analysis'); });
    $$('#tabs [data-view]').forEach(function (b) {
      b.addEventListener('click', function () { UI.showView(b.getAttribute('data-view')); });
    });
    var fu = $('#flowUnitSelect');
    fu.innerHTML = Object.keys(FB.FLOW_UNITS).map(function (k) { return '<option value="' + k + '">' + esc(FB.FLOW_UNITS[k].mol) + ' · ' + esc(FB.FLOW_UNITS[k].mass) + '</option>'; }).join('');
    $('#methodSelect').innerHTML = Object.keys(FB.METHODS).map(function (k) { return '<option value="' + k + '">' + esc(FB.METHODS[k].label) + '</option>'; }).join('');
  }
  UI.renderHeader = function () {
    var p = P();
    $('#projectName').textContent = p.name;
    $('#methodSelect').value = p.settings.method;
    $('#flowUnitSelect').value = p.settings.flowUnit;
    var bt = $('#basisTool');
    if (bt) { bt.textContent = p.settings.basis === 'mass' ? units().mass : units().mol; bt.title = 'Stream labels show ' + (p.settings.basis === 'mass' ? 'mass' : 'molar') + ' totals. Click to switch.'; }
    var reactive = p.units.some(function (u) { return FB.behaviorOf(u) === 'react'; });
    var badge = $('#systemBadge');
    badge.textContent = reactive ? 'Reactive' : 'Non-reactive';
    badge.className = 'sys-badge ' + (reactive ? 'reactive' : 'nonreactive');
    $('#methodWrap').classList.toggle('muted-method', !reactive);
    $('#methodWrap').title = reactive ? FB.METHODS[p.settings.method].desc : 'The method only matters for units with reactions.';
  };
  UI.setStatusBusy = function () { $('#statusChip').classList.add('busy'); };
  UI.renderStatus = function () {
    var chip = $('#statusChip');
    chip.classList.remove('busy');
    var r = A.result;
    var cls = 'idle', main = 'Add units and streams', sub = '';
    if (r && r.status !== 'empty') {
      var an = r.analysis;
      sub = 'DOF ' + an.dof;
      if (r.status === 'solved') { cls = 'ok'; main = 'Solved'; sub = 'DOF 0'; }
      else if (r.status === 'underspecified') {
        cls = 'warn';
        if (r.onlyExtentsUndetermined) main = 'Flows solved; extents not unique';
        else main = r.missing + ' more spec' + (r.missing === 1 ? '' : 's') + ' needed';
      } else if (r.status === 'inconsistent') {
        cls = 'bad';
        main = an.redundant > 0 ? 'Specs conflict (over-specified)' : 'No consistent solution';
      }
    }
    chip.className = 'status-chip ' + cls;
    chip.innerHTML = '<span class="st-dot"></span><span class="st-main">' + esc(main) + '</span>' + (sub ? '<span class="st-sub">' + esc(sub) + '</span>' : '');
    var tabR = $('#tabs [data-view="results"]');
    tabR.classList.toggle('has-dot', !!(r && r.status === 'solved'));
  };

  /* ================= views ================= */
  UI.showView = function (v) {
    view = v;
    $$('#tabs [data-view]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === v); b.setAttribute('aria-selected', b.getAttribute('data-view') === v); });
    $$('main > .view').forEach(function (s) { s.classList.toggle('active', s.id === 'view-' + v); });
    UI.renderCurrentPage();
    if (v === 'flowchart') { FB.canvas.render(); }
    window.scrollTo(0, 0);
  };
  UI.renderCurrentPage = function (fromSolve) {
    if (view === 'flowchart') return;
    var host = $('#view-' + view);
    if (fromSolve && (view === 'components' || view === 'reactions' || view === 'equations')) { UI.refreshComputed(); return; }
    var fn = PAGES[view];
    if (fn) { host.innerHTML = '<div class="page-inner">' + fn() + '</div>'; UI.refreshComputed(); }
  };

  /* ================= palette ================= */
  function renderPalette() {
    var html = '<div class="pal-search"><input id="palSearch" type="search" placeholder="Search units" aria-label="Search units"></div><div class="pal-list">';
    FB.UNIT_CATEGORIES.forEach(function (cat) {
      var items = FB.UNIT_TYPES_LIST.filter(function (t) { return t.cat === cat; });
      html += '<div class="pal-cat" data-cat="' + esc(cat) + '"><h3>' + esc(cat) + '</h3><div class="pal-grid">';
      items.forEach(function (t) {
        html += '<button class="pal-item" draggable="true" data-type="' + t.key + '" title="' + esc(t.desc) + '">' + FB.canvas.iconSVG(t.key, 34) + '<span>' + esc(t.label) + '</span></button>';
      });
      html += '</div></div>';
    });
    html += '</div>';
    var pal = $('#palette');
    pal.innerHTML = html;
    pal.addEventListener('click', function (e) {
      var b = e.target.closest('.pal-item');
      if (!b) return;
      A.addUnit(b.getAttribute('data-type'));
      $('#palette').classList.remove('open');
    });
    pal.addEventListener('dragstart', function (e) {
      var b = e.target.closest('.pal-item');
      if (b) e.dataTransfer.setData('text/flowbalance-unit', b.getAttribute('data-type'));
    });
    $('#palSearch').addEventListener('input', function (e) {
      var q = e.target.value.trim().toLowerCase();
      $$('.pal-item', pal).forEach(function (b) {
        var t = FB.UNIT_TYPES[b.getAttribute('data-type')];
        b.hidden = q && (t.label + ' ' + t.desc + ' ' + t.cat).toLowerCase().indexOf(q) < 0;
      });
      $$('.pal-cat', pal).forEach(function (c) { c.hidden = !$$('.pal-item', c).some(function (b) { return !b.hidden; }); });
    });
    var wrap = $('#canvasWrap');
    wrap.addEventListener('dragover', function (e) { e.preventDefault(); });
    wrap.addEventListener('drop', function (e) {
      var type = e.dataTransfer.getData('text/flowbalance-unit');
      if (!type) return;
      e.preventDefault();
      var r = $('#canvas').getBoundingClientRect(), v = FB.canvas.view;
      var x = (e.clientX - r.left - v.x) / v.k, y = (e.clientY - r.top - v.y) / v.k;
      A.addUnit(type, Math.round(x / 10) * 10, Math.round(y / 10) * 10);
    });
  }

  /* ================= canvas toolbar ================= */
  function bindCanvasToolbar() {
    $('#canvasToolbar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tool]');
      if (!b) return;
      var t = b.getAttribute('data-tool');
      if (t === 'undo') A.undo();
      else if (t === 'redo') A.redo();
      else if (t === 'zoomin') FB.canvas.zoom(1.2);
      else if (t === 'zoomout') FB.canvas.zoom(1 / 1.2);
      else if (t === 'fit') FB.canvas.fit();
      else if (t === 'tidy') { FB.canvas.tidy(); UI.toast('Rearranged. Ctrl+Z (or Undo) puts it back.'); }
      else if (t === 'connect') { FB.canvas.setConnectMode(!FB.canvas.connectMode); b.classList.toggle('on', FB.canvas.connectMode); b.setAttribute('aria-pressed', FB.canvas.connectMode); }
      else if (t === 'delete') A.deleteSelection();
      else if (t === 'palette') $('#palette').classList.toggle('open');
      else if (t === 'details') { UI.openInspectorOnMobile(true); }
      else if (t === 'basis') { A.commit(function (p) { p.settings.basis = p.settings.basis === 'mass' ? 'mol' : 'mass'; }, { keepInspector: true, noSolve: true }); }
      else if (t === 'dof') { A.prefs().showDOF = !A.showDOF(); A.save(); b.classList.toggle('on', A.showDOF()); FB.canvas.render(); }
    });
    $('[data-tool="dof"]').classList.toggle('on', A.showDOF());
    $('#paletteClose').addEventListener('click', function () { $('#palette').classList.remove('open'); });
  }
  UI.updateUndoButtons = function () {
    var u = $('[data-tool="undo"]'), r = $('[data-tool="redo"]');
    if (u) u.disabled = !A.canUndo();
    if (r) r.disabled = !A.canRedo();
  };
  UI.updateCanvasHint = function (msg) {
    var h = $('#canvasHint');
    if (!h) return;
    if (msg) { h.textContent = msg; return; }
    if (FB.canvas.connectMode) h.textContent = FB.canvas.pendingFrom() ? 'Now tap the unit the stream goes to.' : 'Connect mode: tap the unit a stream starts from, then the unit it goes to.';
    else h.textContent = 'Drag from a unit\'s right-hand dot to another unit to draw a stream. Drop on empty space to create a product.';
  };

  /* ================= inspector ================= */
  UI.openInspectorOnMobile = function (open) {
    $('#inspector').classList.toggle('open', !!open);
  };
  UI.focusInspectorName = function () {
    var i = $('#inspector [data-action="unit-name"], #inspector [data-action="stream-name"]');
    if (i) { UI.openInspectorOnMobile(true); i.focus(); i.select(); }
  };
  UI.renderInspector = function () {
    var body = $('#inspectorBody');
    var sel = A.sel;
    var html;
    if (sel && sel.type === 'unit' && unitById(sel.id)) html = unitInspector(unitById(sel.id));
    else if (sel && sel.type === 'stream' && streamById(sel.id)) html = streamInspector(streamById(sel.id));
    else html = overviewInspector();
    body.innerHTML = html;
    UI.refreshComputed();
  };

  function overviewInspector() {
    var p = P();
    var html = '';
    if (A.prefs().welcome && p.example) {
      html += '<div class="welcome"><p><strong>Welcome.</strong> This is a worked example. Click any stream or unit to see its known values; the solver fills in the rest as you type.</p>' +
        '<p>Open <em>Problems</em> (top left) for more examples or to start a blank flowchart.</p><button class="btn small" data-action="dismiss-welcome">Got it</button></div>';
    }
    html += '<section class="insp-sec"><label class="lbl" for="projNameIn">Problem name</label><input id="projNameIn" class="txt" data-action="proj-name" value="' + esc(p.name) + '">' +
      '<label class="lbl" for="projDesc">Problem statement</label><textarea id="projDesc" class="txt" rows="5" data-action="proj-desc" placeholder="Paste the problem statement here to keep it next to your flowchart.">' + esc(p.description || '') + '</textarea></section>';
    html += '<section class="insp-sec"><h3>Getting a solution</h3><ol class="steps">' +
      '<li class="' + (p.components.length ? 'done' : '') + '"><a href="#" data-goto="components">Add the components</a> (' + p.components.length + ')</li>' +
      '<li class="' + (p.units.length > 1 ? 'done' : '') + '">Add units from the left and draw streams between them</li>' +
      '<li class="' + (p.reactions.length || !p.units.some(function (u) { return FB.behaviorOf(u) === 'react'; }) ? 'done' : '') + '"><a href="#" data-goto="reactions">Write the reactions</a>, if any, and tick them on each reactor</li>' +
      '<li>Click each stream and unit and type the known values</li>' +
      '<li>Watch the status at the top until it says <em>Solved</em>, then open <a href="#" data-goto="results">Results</a></li></ol></section>';
    var r = A.result;
    if (r && r.analysis && r.analysis.nVars) {
      html += '<section class="insp-sec"><h3>Degrees of freedom</h3>' + dofSentence(r) + '<p><a href="#" data-goto="analysis">See the full analysis</a></p></section>';
    }
    html += warningsBlock();
    return html;
  }

  function dofSentence(r) {
    var an = r.analysis;
    var s = '<p class="dof-line"><span class="num">' + an.nVars + '</span> unknowns − <span class="num">' + an.rank + '</span> independent equations = <strong class="num">' + an.dof + '</strong> degrees of freedom.</p>';
    if (r.status === 'solved') s += '<p class="ok-text">The problem is fully specified and every unknown has been found.</p>';
    else if (r.status === 'underspecified') {
      if (r.onlyExtentsUndetermined) s += '<p class="warn-text">All stream flows are determined, but the extents are not unique: some reactions are linear combinations of others.</p>';
      else s += '<p class="warn-text">Give ' + r.missing + ' more independent known value' + (r.missing === 1 ? '' : 's') + ' (a flow, a fraction, a conversion…). Values that can already be found are shown.</p>';
    } else if (r.status === 'inconsistent') s += '<p class="bad-text">The known values contradict each other' + (an.redundant > 0 ? ' — ' + an.redundant + ' equation' + (an.redundant === 1 ? ' is' : 's are') + ' more than the problem needs' : '') + '. Check the analysis page for the equations that cannot be met.</p>';
    return s;
  }

  function warningsBlock() {
    var s = sys();
    if (!s || !s.warnings.length) return '';
    var seen = {};
    var list = s.warnings.filter(function (w) { if (seen[w.msg]) return false; seen[w.msg] = 1; return true; });
    return '<section class="insp-sec"><h3>Check these</h3><ul class="warn-list">' + list.slice(0, 12).map(function (w) { return '<li>' + esc(w.msg) + '</li>'; }).join('') + '</ul></section>';
  }

  function unitTypeOptions(current) {
    return FB.UNIT_CATEGORIES.map(function (cat) {
      return '<optgroup label="' + esc(cat) + '">' + FB.UNIT_TYPES_LIST.filter(function (t) { return t.cat === cat; }).map(function (t) {
        return '<option value="' + t.key + '"' + (t.key === current ? ' selected' : '') + '>' + esc(t.label) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }

  function unitInspector(u) {
    var p = P();
    var t = FB.UNIT_TYPES[u.type] || FB.UNIT_TYPES.custom;
    var b = FB.behaviorOf(u);
    var topo = FB.topology(p);
    var ins = topo.ins[u.id], outs = topo.outs[u.id];
    var html = '<div class="insp-head">' + FB.canvas.iconSVG(u.type, 44) +
      '<div class="grow"><input class="txt name-in" data-action="unit-name" aria-label="Unit name" value="' + esc(u.name) + '">' +
      '<div class="head-meta"><select class="sel small" data-action="unit-type" aria-label="Unit type">' + unitTypeOptions(u.type) + '</select><span class="ref" title="Use this name in custom equations">ref ' + esc(u.id) + '</span></div></div>' +
      '<button class="icon-btn close-insp" data-action="close" aria-label="Close">×</button></div>';
    html += '<p class="insp-desc">' + esc(t.desc) + '</p>';
    if (u.type === 'custom') {
      html += '<section class="insp-sec"><label class="lbl">Behaves like</label><select class="sel" data-action="unit-behavior">' +
        Object.keys(FB.BEHAVIORS).map(function (k) { return '<option value="' + k + '"' + ((u.behavior || 'balance') === k ? ' selected' : '') + '>' + esc(FB.BEHAVIORS[k].label) + ' — ' + esc(FB.BEHAVIORS[k].desc) + '</option>'; }).join('') + '</select></section>';
    }
    if (b !== 'feed' && b !== 'product') {
      html += '<section class="insp-sec"><h3>Streams</h3><div class="conn"><span class="conn-l">In</span>' + (ins.length ? ins.map(chipStream).join('') : '<span class="muted">none yet</span>') + '</div>' +
        '<div class="conn"><span class="conn-l">Out</span>' + (outs.length ? outs.map(chipStream).join('') : '<span class="muted">none yet</span>') + '</div>' +
        (b === 'pass' && ins.length > 1 ? '<p class="hint">Inlet 1 → outlet 1, inlet 2 → outlet 2, in the order shown.</p>' : '') + '</section>';
    } else {
      var st = b === 'feed' ? outs[0] : ins[0];
      html += '<section class="insp-sec">' + (st ? '<p>Stream: ' + chipStream(st) + '</p><p class="hint">Known values belong to the stream. Click it to enter them.</p>' : '<p class="hint">Drag from the dot on this ' + (b === 'feed' ? 'feed to the unit it enters' : 'product\'s left side to the unit it leaves') + '.</p>') + '</section>';
    }
    if (b === 'react') html += reactionsBlock(u);
    if (b !== 'feed' && b !== 'product') {
      var ctx = specCtx(u, ins, outs);
      var kinds = Object.keys(FB.SPEC_KINDS).filter(function (k) {
        var d = FB.SPEC_KINDS[k];
        return d.scope === 'unit' && d.behaviors.indexOf(b) >= 0 && (!d.methods || d.methods.indexOf(p.settings.method) >= 0);
      });
      html += '<section class="insp-sec"><h3>Known conditions at this unit</h3>' +
        (u.specs.length ? u.specs.map(function (sp) { return specRow(sp, ctx); }).join('') : '<p class="muted">None yet. Stream values (flows, fractions) go on the streams.</p>') +
        (kinds.length ? '<select class="sel add-spec" data-action="add-unit-spec" aria-label="Add a condition"><option value="">+ Add a condition…</option>' + kinds.map(function (k) { return '<option value="' + k + '">' + esc(FB.SPEC_KINDS[k].label) + '</option>'; }).join('') + '</select>' : '') + '</section>';
      html += '<section class="insp-sec" id="unitComputed"></section>';
    }
    html += '<div class="insp-foot"><button class="btn danger-ghost" data-action="delete-unit">Delete unit</button></div>';
    return html;
  }

  function chipStream(s) { return '<button class="chip" data-action="goto-stream" data-id="' + s.id + '">' + esc(s.name) + '</button>'; }

  function reactionsBlock(u) {
    var p = P();
    var method = p.settings.method;
    var t = FB.UNIT_TYPES[u.type] || {};
    var rx = FB.parseReactions(p);
    var html = '<section class="insp-sec"><h3>Reactions in this unit</h3>';
    if (method === 'atomic') html += '<p class="hint">Atomic method: balances are written per element, so the reactions below only decide which products can appear.</p>';
    if (p.reactions.length) {
      html += '<div class="rx-list">' + p.reactions.map(function (r) {
        var on = (u.reactions || []).indexOf(r.id) >= 0;
        var pr = rx[r.id];
        var bad = pr.error ? '<span class="bad-text small"> — ' + esc(pr.error) + '</span>' : (pr.balance && pr.balance.checkable && !pr.balance.balanced ? '<span class="warn-text small"> — not balanced</span>' : '');
        return '<label class="check"><input type="checkbox" data-action="rxn-toggle" data-id="' + r.id + '"' + (on ? ' checked' : '') + '><span><b>' + esc(r.name) + '</b> ' + esc(pr.error ? r.equation : FB.chem.stoichToString(pr.stoich)) + bad + '</span></label>';
      }).join('') + '</div>';
    } else html += '<p class="muted">No reactions yet.</p>';
    html += '<div class="quick-rxn"><input class="txt" data-role="quick-rxn" placeholder="e.g. CH4 + 2 O2 -> CO2 + 2 H2O" aria-label="New reaction"><button class="btn small" data-action="quick-rxn-add">Add</button></div>';
    if (t.combustion || p.components.some(function (c) { return c.id === 'O2'; })) {
      html += '<div class="combust"><button class="btn small ghost" data-action="combust-gen">Add combustion reactions for the fuels entering</button>' +
        '<label class="check inline"><input type="checkbox" data-role="combust-co"> also burning to CO</label></div>';
    }
    return html + '</section>';
  }

  function specCtx(u, ins, outs) {
    var p = P();
    var sc = FB.resolveStreamComps(p);
    var set = new Set();
    ins.concat(outs).forEach(function (s) { (sc[s.id] || []).forEach(function (c) { set.add(c); }); });
    var rx = FB.parseReactions(p);
    (u.reactions || []).forEach(function (r) { if (rx[r] && !rx[r].error) Object.keys(rx[r].stoich).forEach(function (c) { set.add(c); }); });
    var comps = p.components.map(function (c) { return c.id; }).filter(function (c) { return set.has(c); });
    return {
      comps: comps.length ? comps : p.components.map(function (c) { return c.id; }),
      reactions: (u.reactions || []).map(function (id) { return p.reactions.find(function (r) { return r.id === id; }); }).filter(Boolean),
      outlets: outs, streams: p.streams
    };
  }

  function fieldInput(sp, f, ctx) {
    var v = sp[f.k];
    var opts;
    switch (f.t) {
      case 'comp':
        opts = ctx.comps.map(function (c) { return '<option value="' + esc(c) + '"' + (c === v ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
        if (v && ctx.comps.indexOf(v) < 0) opts = '<option value="' + esc(v) + '" selected>' + esc(v) + '</option>' + opts;
        return '<select class="sel" data-action="spec-field" data-k="' + f.k + '">' + (v ? '' : '<option value="">Choose…</option>') + opts + '</select>';
      case 'reaction':
        opts = ctx.reactions.map(function (r) { return '<option value="' + r.id + '"' + (r.id === v ? ' selected' : '') + '>' + esc(r.name) + ': ' + esc(r.equation) + '</option>'; }).join('');
        return '<select class="sel" data-action="spec-field" data-k="' + f.k + '">' + (v ? '' : '<option value="">Choose…</option>') + opts + '</select>';
      case 'outlet':
      case 'stream':
        var list = f.t === 'outlet' ? ctx.outlets : ctx.streams.filter(function (s) { return s.id !== ctx.self; });
        opts = list.map(function (s) { return '<option value="' + s.id + '"' + (s.id === v ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
        return '<select class="sel" data-action="spec-field" data-k="' + f.k + '">' + (v ? '' : '<option value="">Choose…</option>') + opts + '</select>';
      case 'basis':
        return '<select class="sel" data-action="spec-field" data-k="' + f.k + '"><option value="fed"' + (v !== 'consumed' ? ' selected' : '') + '>fed</option><option value="consumed"' + (v === 'consumed' ? ' selected' : '') + '>consumed</option></select>';
      default:
        return '<input class="txt num-in" inputmode="decimal" data-action="spec-field" data-k="' + f.k + '" value="' + (v === undefined || v === null || v === '' ? '' : esc(v)) + '" placeholder="' + (f.t === 'pressure' ? '1' : 'value') + '">';
    }
  }

  function specRow(sp, ctx) {
    var def = FB.SPEC_KINDS[sp.kind];
    if (!def) return '';
    return '<div class="spec" data-spec="' + sp.id + '"><div class="spec-head"><span class="spec-title">' + esc(def.label) + '</span><button class="icon-btn" data-action="del-spec" aria-label="Remove condition">×</button></div>' +
      '<div class="spec-fields">' + def.fields.map(function (f) { return '<label class="fld"><span>' + esc(f.l) + '</span>' + fieldInput(sp, f, ctx) + '</label>'; }).join('') + '</div>' +
      (def.help ? '<p class="hint">' + esc(def.help) + '</p>' : '') + '<p class="spec-err" data-spec-err="' + sp.id + '"></p></div>';
  }

  function newSpec(kind, ctx, extra) {
    var def = FB.SPEC_KINDS[kind];
    var sp = { id: A.uid('sp'), kind: kind, value: '' };
    var reactants = [];
    ctx.reactions.forEach(function (r) {
      var pr = FB.chem.parseReaction(r.equation, P());
      reactants = reactants.concat(pr.reactants || []);
    });
    def.fields.forEach(function (f, i) {
      if (f.t === 'comp') {
        var pref = (f.k === 'comp' || f.k === 'reactant' || f.k === 'limiting') && reactants.length ? reactants : ctx.comps;
        sp[f.k] = pref[f.k === 'b' || f.k === 'limiting' || f.k === 'undesired' ? Math.min(1, pref.length - 1) : 0] || '';
      }
      if (f.t === 'reaction') sp[f.k] = ctx.reactions[0] ? ctx.reactions[0].id : '';
      if (f.t === 'outlet') sp[f.k] = ctx.outlets[0] ? ctx.outlets[0].id : '';
      if (f.t === 'stream') { var o = ctx.streams.find(function (s) { return s.id !== ctx.self; }); sp[f.k] = o ? o.id : ''; }
      if (f.t === 'basis') sp[f.k] = 'fed';
      if (f.t === 'pressure') sp[f.k] = 1;
    });
    if (kind === 'yield') { var prods = ctx.comps.filter(function (c) { return reactants.indexOf(c) < 0; }); if (prods[0]) sp.product = prods[0]; }
    if (kind === 'selectivity') { var pr2 = ctx.comps.filter(function (c) { return reactants.indexOf(c) < 0; }); sp.desired = pr2[0] || ''; sp.undesired = pr2[1] || pr2[0] || ''; }
    return Object.assign(sp, extra || {});
  }

  function streamInspector(s) {
    var p = P();
    var a = unitById(s.from), b = unitById(s.to);
    var sc = FB.resolveStreamComps(p)[s.id] || [];
    var auto = !Array.isArray(s.components);
    var u = units();
    var html = '<div class="insp-head"><span class="stream-glyph" aria-hidden="true"></span><div class="grow"><input class="txt name-in" data-action="stream-name" aria-label="Stream name" value="' + esc(s.name) + '">' +
      '<div class="head-meta">from <button class="link" data-action="goto-unit" data-id="' + (a ? a.id : '') + '">' + esc(a ? a.name : '?') + '</button> to <button class="link" data-action="goto-unit" data-id="' + (b ? b.id : '') + '">' + esc(b ? b.name : '?') + '</button>' +
      '<button class="btn small ghost rev-btn" data-action="reverse-stream" title="Swap where this stream starts and ends">⇄ Reverse</button></div></div>' +
      '<button class="icon-btn close-insp" data-action="close" aria-label="Close">×</button></div>';

    // components present
    html += '<section class="insp-sec"><h3>Components in this stream</h3>' +
      '<div class="seg"><button class="' + (auto ? 'on' : '') + '" data-action="comp-mode" data-mode="auto">Automatic</button><button class="' + (!auto ? 'on' : '') + '" data-action="comp-mode" data-mode="pick">Choose</button></div>';
    if (auto) {
      html += '<p class="hint">' + (a && FB.behaviorOf(a) === 'feed' ? 'A feed starts with every component. Choose the ones actually present.' : 'Inherited from upstream.') + '</p>' +
        '<div class="chips">' + (sc.length ? sc.map(function (c) { return '<span class="chip static">' + F(c) + '</span>'; }).join('') : '<span class="muted">none</span>') + '</div>';
    } else {
      html += '<div class="checks">' + p.components.map(function (c) {
        return '<label class="check inline"><input type="checkbox" data-action="comp-toggle" data-id="' + esc(c.id) + '"' + (s.components.indexOf(c.id) >= 0 ? ' checked' : '') + '>' + F(c.id) + '</label>';
      }).join('') + '</div>';
    }
    if (!p.components.length) html += '<p class="warn-text">No components yet. <a href="#" data-goto="components">Add components</a> first.</p>';
    html += '</section>';

    // known-values grid
    if (sc.length) {
      var spec = function (kind, comp) { return (s.specs || []).find(function (x) { return x.kind === kind && (comp ? x.comp === comp : true); }); };
      var cell = function (kind, comp) {
        var sp = spec(kind, comp);
        var val = sp ? sp.value : '';
        return '<td><input class="cell' + (sp ? ' given' : '') + '" inputmode="decimal" data-action="grid" data-kind="' + kind + '"' + (comp ? ' data-comp="' + esc(comp) + '"' : '') +
          ' data-calc="' + s.id + '|' + kind + '|' + esc(comp || '') + '" value="' + esc(val) + '" aria-label="' + kind + ' ' + esc(comp || 'total') + '"></td>';
      };
      html += '<section class="insp-sec"><h3>Known values</h3><p class="hint">Type what the problem gives you. Leave the rest blank; solved values appear in green.</p>' +
        '<div class="grid-wrap"><table class="grid"><colgroup><col class="c0"><col><col><col><col></colgroup><thead><tr><th></th><th>Molar flow<small>' + esc(u.mol) + '</small></th><th>Mole fraction</th><th>Mass flow<small>' + esc(u.mass) + '</small></th><th>Mass fraction</th></tr></thead><tbody>' +
        sc.map(function (c) { return '<tr><th scope="row">' + F(c) + '</th>' + cell('flow', c) + cell('x', c) + cell('massFlow', c) + cell('w', c) + '</tr>'; }).join('') +
        '<tr class="total"><th scope="row">Total</th>' + cell('total') + '<td class="na">1</td>' + cell('totalMass') + '<td class="na">1</td></tr></tbody></table></div>' +
        '<p class="spec-err" data-grid-err="' + s.id + '"></p>';
      if (sc.indexOf('O2') >= 0 && sc.indexOf('N2') >= 0) html += '<button class="btn small ghost" data-action="set-air">Make this air (21% O₂, 79% N₂)</button>';
      html += '</section>';
    }

    var others = (s.specs || []).filter(function (x) { return FB.SPEC_KINDS[x.kind]; });
    var ctx = { comps: sc, reactions: [], outlets: [], streams: p.streams, self: s.id };
    var kinds = Object.keys(FB.SPEC_KINDS).filter(function (k) { return FB.SPEC_KINDS[k].scope === 'stream'; });
    html += '<section class="insp-sec"><h3>Other conditions on this stream</h3>' + others.map(function (sp) { return specRow(sp, ctx); }).join('') +
      '<select class="sel add-spec" data-action="add-stream-spec" aria-label="Add a condition"><option value="">+ Add a ratio…</option>' + kinds.map(function (k) { return '<option value="' + k + '">' + esc(FB.SPEC_KINDS[k].label) + '</option>'; }).join('') + '</select></section>';
    html += '<div class="insp-foot"><button class="btn danger-ghost" data-action="delete-stream">Delete stream</button></div>';
    return html;
  }

  function findSpec(id) {
    var p = P();
    var hit = null;
    p.streams.forEach(function (s) { s.specs.forEach(function (sp) { if (sp.id === id) hit = { sp: sp, list: s.specs, owner: s }; }); });
    p.units.forEach(function (u) { u.specs.forEach(function (sp) { if (sp.id === id) hit = { sp: sp, list: u.specs, owner: u }; }); });
    p.processSpecs.forEach(function (sp) { if (sp.id === id) hit = { sp: sp, list: p.processSpecs, owner: null }; });
    return hit;
  }

  function bindInspector() {
    var insp = $('#inspector');
    insp.addEventListener('change', function (e) { handleChange(e, insp); });
    insp.addEventListener('click', function (e) { handleClick(e); });
    insp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches('input.txt, input.cell')) {
        if (e.target.getAttribute('data-role') === 'quick-rxn') { var b = $('[data-action="quick-rxn-add"]', insp); if (b) b.click(); return; }
        e.target.blur();
      }
    });
  }

  function handleChange(e) {
    var el = e.target;
    var act = el.getAttribute('data-action');
    if (!act) return;
    var sel = A.sel;
    var u = sel && sel.type === 'unit' ? unitById(sel.id) : null;
    var s = sel && sel.type === 'stream' ? streamById(sel.id) : null;
    switch (act) {
      case 'proj-name': A.commit(function (p) { p.name = el.value.trim() || 'Untitled problem'; }, { keepInspector: true }); break;
      case 'proj-desc': A.commit(function (p) { p.description = el.value; }, { keepInspector: true, noSolve: true }); break;
      case 'unit-name':
        if (!el.value.trim()) { el.value = u.name; break; }
        A.commit(function () { u.name = el.value.trim(); }, { keepInspector: true });
        break;
      case 'unit-type': A.commit(function () { u.type = el.value; if (el.value === 'custom' && !u.behavior) u.behavior = 'balance'; }); break;
      case 'unit-behavior': A.commit(function () { u.behavior = el.value; }); break;
      case 'rxn-toggle':
        var rid = el.getAttribute('data-id');
        A.commit(function () {
          u.reactions = u.reactions || [];
          if (el.checked) { if (u.reactions.indexOf(rid) < 0) u.reactions.push(rid); }
          else u.reactions = u.reactions.filter(function (x) { return x !== rid; });
        });
        break;
      case 'add-unit-spec':
      case 'add-stream-spec':
        var kind = el.value;
        if (!kind) return;
        if (u) {
          var topo = FB.topology(P());
          var ctx = specCtx(u, topo.ins[u.id], topo.outs[u.id]);
          A.commit(function () { u.specs.push(newSpec(kind, ctx)); });
        } else if (s) {
          var sc = FB.resolveStreamComps(P())[s.id] || [];
          A.commit(function () { s.specs.push(newSpec(kind, { comps: sc, reactions: [], outlets: [], streams: P().streams, self: s.id })); });
        }
        break;
      case 'spec-field':
        var row = el.closest('[data-spec]');
        var hit = findSpec(row.getAttribute('data-spec'));
        if (!hit) return;
        var k = el.getAttribute('data-k');
        var val = el.value;
        if (el.tagName === 'INPUT') {
          var mode = PCT_KINDS[hit.sp.kind] ? 'pct' : 'frac';
          var v = parseVal(val, (k === 'value' && FRACTION_KINDS[hit.sp.kind]) ? 'frac' : mode);
          if (v !== null && isNaN(v)) { UI.toast('Enter a number, e.g. 0.8 or 80%'); el.value = hit.sp[k] === undefined ? '' : hit.sp[k]; return; }
          if (k === 'value' && FRACTION_KINDS[hit.sp.kind] && v > 1) UI.toast('That fraction is above 1. Type 0.8 or 80% for eighty percent.');
          A.commit(function () { hit.sp[k] = v === null ? '' : v; }, { keepInspector: true, keepPage: true });
          el.value = v === null ? '' : v;
        } else {
          A.commit(function () { hit.sp[k] = val; }, { keepInspector: false, keepPage: true });
        }
        break;
      case 'grid':
        var gk = el.getAttribute('data-kind'), comp = el.getAttribute('data-comp');
        var gv = parseVal(el.value, gk === 'x' || gk === 'w' ? 'frac' : 'raw');
        if (gv !== null && isNaN(gv)) { UI.toast('Enter a number'); el.value = ''; return; }
        if ((gk === 'x' || gk === 'w') && gv !== null && (gv < 0 || gv > 1)) UI.toast('Fractions are between 0 and 1 (or 0%–100%).');
        A.commit(function () {
          var ex = s.specs.find(function (x) { return x.kind === gk && (comp ? x.comp === comp : !x.comp); });
          if (gv === null) { s.specs = s.specs.filter(function (x) { return x !== ex; }); }
          else if (ex) ex.value = gv;
          else { var o = { id: A.uid('sp'), kind: gk, value: gv }; if (comp) o.comp = comp; s.specs.push(o); }
        }, { keepInspector: true });
        el.value = gv === null ? '' : gv;
        el.classList.toggle('given', gv !== null);
        break;
      case 'stream-name':
        var nm = el.value.trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nm)) { UI.toast('Stream names use letters, digits and _ (no spaces), so they work in equations.'); el.value = s.name; break; }
        if (P().streams.some(function (x) { return x !== s && x.name === nm; })) { UI.toast('Another stream is already called ' + nm + '.'); el.value = s.name; break; }
        A.commit(function () { s.name = nm; }, { keepInspector: true });
        break;
      case 'comp-toggle':
        var cid = el.getAttribute('data-id');
        A.commit(function () {
          if (el.checked) { if (s.components.indexOf(cid) < 0) s.components.push(cid); }
          else s.components = s.components.filter(function (x) { return x !== cid; });
          var order = P().components.map(function (c) { return c.id; });
          s.components.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
        });
        break;
    }
  }

  function handleClick(e) {
    var g = e.target.closest('[data-goto]');
    if (g) { e.preventDefault(); UI.showView(g.getAttribute('data-goto')); return; }
    var el = e.target.closest('[data-action]');
    if (!el || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'button')) return;
    var act = el.getAttribute('data-action');
    var sel = A.sel;
    var u = sel && sel.type === 'unit' ? unitById(sel.id) : null;
    var s = sel && sel.type === 'stream' ? streamById(sel.id) : null;
    switch (act) {
      case 'close': A.select(null); UI.openInspectorOnMobile(false); break;
      case 'dismiss-welcome': A.prefs().welcome = false; A.save(); UI.renderInspector(); break;
      case 'goto-stream': A.select({ type: 'stream', id: el.getAttribute('data-id') }); break;
      case 'goto-unit': A.select({ type: 'unit', id: el.getAttribute('data-id') }); break;
      case 'del-spec':
        var id = el.closest('[data-spec]').getAttribute('data-spec');
        var hit = findSpec(id);
        if (hit) A.commit(function () { var i = hit.list.indexOf(hit.sp); if (i >= 0) hit.list.splice(i, 1); }, { keepPage: false });
        break;
      case 'delete-unit': A.deleteSelection(); break;
      case 'reverse-stream':
        var fa = unitById(s.from), fb = unitById(s.to);
        if (FB.behaviorOf(fb) === 'product' || FB.behaviorOf(fa) === 'feed') { UI.toast('A stream cannot leave a product or enter a feed, so this one cannot be reversed.'); break; }
        A.commit(function () { var t = s.from; s.from = s.to; s.to = t; });
        UI.toast(s.name + ' now runs ' + fb.name + ' → ' + fa.name);
        break;
      case 'delete-stream': A.deleteSelection(); break;
      case 'comp-mode':
        var mode = el.getAttribute('data-mode');
        A.commit(function () {
          if (mode === 'auto') s.components = null;
          else s.components = (FB.resolveStreamComps(P())[s.id] || []).slice();
        });
        break;
      case 'set-air':
        A.commit(function () {
          s.components = ['O2', 'N2'].filter(function (c) { return P().components.some(function (x) { return x.id === c; }); });
          s.specs = s.specs.filter(function (x) { return !(x.kind === 'x' || x.kind === 'w' || x.kind === 'flow' && (x.comp === 'O2' || x.comp === 'N2')); });
          s.specs.push({ id: A.uid('sp'), kind: 'x', comp: 'O2', value: 0.21 });
        });
        UI.toast('Air: 21 mol% O₂, 79 mol% N₂');
        break;
      case 'quick-rxn-add':
        var inp = $('[data-role="quick-rxn"]', $('#inspector'));
        addReactionText(inp.value, u, inp);
        break;
      case 'combust-gen':
        generateCombustion(u, $('[data-role="combust-co"]', $('#inspector')).checked);
        break;
    }
  }

  function addReactionText(text, u, inp) {
    if (!text || !text.trim()) { UI.toast('Type a reaction first'); return; }
    var pr = FB.chem.parseReaction(text, P());
    if (pr.error) { UI.toast(pr.error); return; }
    var p = P();
    var id = A.nextId(p.reactions, 'R');
    A.commit(function (pp) {
      pp.reactions.push({ id: id, name: id, equation: text.trim() });
      if (u) u.reactions.push(id);
    });
    if (inp) inp.value = '';
    var bal = FB.chem.checkBalance(pr.stoich, FB.chem.compInfo(P()));
    if (bal.checkable && !bal.balanced) UI.toast('Added ' + id + ', but it is not balanced. Fix it on the Reactions page.');
    else UI.toast('Added ' + id);
  }

  function generateCombustion(u, alsoCO) {
    var p = P();
    var info = FB.chem.compInfo(p);
    var topo = FB.topology(p);
    var sc = FB.resolveStreamComps(p);
    var fuels = [];
    topo.ins[u.id].forEach(function (s) { (sc[s.id] || []).forEach(function (c) { if (FB.chem.isFuel(c, info) && fuels.indexOf(c) < 0) fuels.push(c); }); });
    if (!fuels.length) { UI.toast('No fuel found in the streams entering ' + u.name + '. Connect the fuel stream first.'); return; }
    var added = [];
    A.commit(function (pp) {
      fuels.forEach(function (f) {
        [false, true].forEach(function (partial) {
          if (partial && !alsoCO) return;
          var ce = FB.chem.combustionEquation(f, info, partial);
          if (!ce) return;
          if (partial && !(info[f].elements.C)) return;
          ce.needs.forEach(function (n) {
            if (!pp.components.some(function (c) { return c.id === n; })) {
              var row = FB.COMPONENT_LIBRARY.find(function (r) { return r[0] === n; });
              pp.components.push({ id: n, name: row ? row[1] : n, formula: row ? row[2] : n });
            }
          });
          var exist = pp.reactions.find(function (r) { return r.equation.replace(/\s+/g, '') === ce.equation.replace(/\s+/g, ''); });
          var rid = exist ? exist.id : A.nextId(pp.reactions, 'R');
          if (!exist) pp.reactions.push({ id: rid, name: rid, equation: ce.equation });
          if (u.reactions.indexOf(rid) < 0) u.reactions.push(rid);
          added.push(ce.equation);
        });
      });
    });
    UI.toast('Added: ' + added.join('; ') + '. For complete combustion, also add a conversion of 100% for each fuel.');
  }

  /* ---------- computed values in inspector & pages ---------- */
  UI.refreshComputed = function () {
    var r = A.result;
    var S = r && r.sys;
    var sr = r && r.values ? FB.streamResults(r) : null;
    // grid placeholders
    $$('[data-calc]').forEach(function (inp) {
      var parts = inp.getAttribute('data-calc').split('|');
      var row = sr && sr[parts[0]];
      var txt = '';
      var known = false;
      if (row) {
        var kind = parts[1], c = parts[2];
        var e = c ? row.comps[c] : null;
        if (kind === 'flow' && e) { known = e.det; txt = fmtN(e.n); }
        else if (kind === 'x' && e) { known = row.allDet; txt = fmtN(e.x); }
        else if (kind === 'massFlow' && e) { known = e.det && e.mw > 0; txt = fmtN(e.m); }
        else if (kind === 'w' && e) { known = row.allDet && row.massOK; txt = fmtN(e.w); }
        else if (kind === 'total') { known = row.allDet; txt = fmtN(row.N); }
        else if (kind === 'totalMass') { known = row.allDet && row.massOK; txt = fmtN(row.M); }
      }
      inp.placeholder = known ? txt : (r && r.status !== 'empty' ? '?' : '');
      inp.classList.toggle('has-calc', known);
    });
    // spec errors
    $$('[data-spec-err]').forEach(function (el) {
      var id = el.getAttribute('data-spec-err');
      el.textContent = S && S.specErrors[id] ? S.specErrors[id] : '';
    });
    $$('[data-grid-err]').forEach(function (el) {
      var st = streamById(el.getAttribute('data-grid-err'));
      var msgs = [];
      if (S && st) st.specs.forEach(function (sp) { if (S.specErrors[sp.id] && ['flow', 'x', 'w', 'massFlow', 'total', 'totalMass'].indexOf(sp.kind) >= 0) msgs.push(S.specErrors[sp.id]); });
      el.textContent = msgs.join(' ');
    });
    $$('[data-eq-err]').forEach(function (el) {
      var id = el.getAttribute('data-eq-err');
      var msg = S && S.eqErrors[id];
      el.textContent = msg || '';
      el.className = msg ? 'spec-err' : 'spec-ok';
      if (!msg && S) {
        var eq = S.eqs.find(function (x) { return x.eqId === id; });
        var res = eq && r.residuals && r.residuals.find(function (q) { return q.eq === eq; });
        if (res && r.converged) el.textContent = 'Satisfied';
        else if (res && !r.converged) { el.textContent = 'Residual ' + fmtN(res.r); el.className = 'warn-text small'; }
      }
    });
    var uc = $('#unitComputed');
    if (uc && A.sel && A.sel.type === 'unit') uc.innerHTML = unitComputedHTML(unitById(A.sel.id));
    var rxStat = $$('[data-rx-status]');
    if (rxStat.length) {
      var rx = FB.parseReactions(P());
      rxStat.forEach(function (el) { el.innerHTML = reactionStatus(rx[el.getAttribute('data-rx-status')]); });
    }
  };

  function unitComputedHTML(u) {
    if (!u) return '';
    var r = A.result;
    if (!r || !r.values) return '';
    var S = r.sys;
    var html = '';
    var dofRow = r.analysis.units.find(function (x) { return x.id === u.id; });
    if (dofRow) {
      html += '<h3>Degree-of-freedom count here</h3><table class="mini"><tr><td>Unknowns on its streams' + (Object.keys(S.xiIdx[u.id] || {}).length ? ' (incl. extents)' : '') + (Object.keys(S.alphaIdx[u.id] || {}).length ? ' (incl. split fractions)' : '') + '</td><td class="num">' + dofRow.unknowns + '</td></tr>' +
        '<tr><td>Independent balances</td><td class="num">− ' + dofRow.balances + '</td></tr><tr><td>Other known values / relations</td><td class="num">− ' + dofRow.other + '</td></tr>' +
        '<tr class="sum"><td>Degrees of freedom</td><td class="num">' + dofRow.dof + '</td></tr></table>';
    }
    var rows = [];
    var xi = S.xiIdx[u.id] || {};
    Object.keys(xi).forEach(function (rid) {
      var i = xi[rid];
      rows.push([S.vars[i].label, r.determined[i] ? fmtN(r.values[i]) : '?']);
    });
    var al = S.alphaIdx[u.id] || {};
    Object.keys(al).forEach(function (sid) {
      var i = al[sid];
      if (!S.streamById[sid]) return;
      rows.push(['Fraction to ' + S.streamById[sid].name, r.determined[i] ? fmtN(r.values[i]) : '?']);
    });
    if (FB.behaviorOf(u) === 'react') {
      var ins = S.topo.ins[u.id] || [], outs = S.topo.outs[u.id] || [];
      var reactants = new Set();
      (u.reactions || []).forEach(function (rid) { var rr = S.rx[rid]; if (rr && !rr.error) Object.keys(rr.stoich).forEach(function (c) { if (rr.stoich[c] < 0) reactants.add(c); }); });
      reactants.forEach(function (c) {
        var tot = function (list) {
          var v = 0, det = true;
          list.forEach(function (s) { var i = S.nIdx[s.id][c]; if (i !== undefined) { v += r.values[i]; det = det && r.determined[i]; } });
          return { v: v, det: det };
        };
        var a = tot(ins), b = tot(outs);
        if (a.det && b.det && a.v > 0) rows.push(['Conversion of ' + c, fmtN((a.v - b.v) / a.v)]);
      });
    }
    if (rows.length) html += '<h3>Calculated here</h3><table class="mini">' + rows.map(function (x) { return '<tr><td>' + esc(x[0]) + '</td><td class="num calc">' + esc(x[1]) + '</td></tr>'; }).join('') + '</table>';
    return html;
  }

  /* ================= pages ================= */
  var PAGES = {};

  PAGES.components = function () {
    var p = P();
    var used = usage();
    var info = FB.chem.compInfo(p);
    var html = '<header class="page-head"><h1>Components</h1><p>Every chemical species in the problem. The molar mass comes from the formula; type one yourself for mixtures or pseudo-components such as "Solids".</p></header>';
    html += '<div class="card"><table class="tbl comp-tbl"><thead><tr><th>Name in equations</th><th>Full name</th><th>Formula</th><th>Molar mass<small>g/mol</small></th><th>Used in</th><th></th></tr></thead><tbody>';
    if (!p.components.length) html += '<tr><td colspan="6" class="empty">No components yet. Add some from the list below.</td></tr>';
    p.components.forEach(function (c) {
      var ci = info[c.id];
      var fErr = c.formula && !ci.elements;
      html += '<tr data-comp="' + esc(c.id) + '"><td><input class="txt mono-id" data-action="comp-id" value="' + esc(c.id) + '" aria-label="ID"></td>' +
        '<td><input class="txt" data-action="comp-name" value="' + esc(c.name || '') + '" aria-label="Name"></td>' +
        '<td><input class="txt' + (fErr ? ' err' : '') + '" data-action="comp-formula" value="' + esc(c.formula || '') + '" placeholder="none" aria-label="Formula">' + (fErr ? '<span class="bad-text small">Unreadable formula</span>' : '') + '</td>' +
        '<td><input class="txt num-in" inputmode="decimal" data-action="comp-mw" value="' + (c.mw ? esc(c.mw) : '') + '" placeholder="' + (ci.mw ? fmtN(ci.mw) : 'required') + '" aria-label="Molar mass"></td>' +
        '<td class="muted small">' + (used[c.id] ? esc(used[c.id].join(', ')) : '—') + '</td>' +
        '<td><button class="icon-btn" data-action="comp-del" aria-label="Delete ' + esc(c.id) + '">×</button></td></tr>';
    });
    html += '</tbody></table></div>';
    html += '<div class="two-col"><div class="card"><h2>Add from the library</h2><input id="libSearch" class="txt" type="search" placeholder="Search by name or formula, e.g. methane or CH4"><div class="lib" id="libList">' + libList('') + '</div></div>' +
      '<div class="card"><h2>Add your own</h2><form id="customComp" class="form-grid">' +
      '<label class="fld"><span>Name in equations</span><input class="txt" name="id" required placeholder="e.g. Fuel_oil"></label>' +
      '<label class="fld"><span>Full name</span><input class="txt" name="name" placeholder="optional"></label>' +
      '<label class="fld"><span>Formula</span><input class="txt" name="formula" placeholder="e.g. C12H26 (optional)"></label>' +
      '<label class="fld"><span>Molar mass (g/mol)</span><input class="txt" name="mw" inputmode="decimal" placeholder="needed if no formula"></label>' +
      '<button class="btn" type="submit">Add component</button></form>' +
      '<p class="hint">Without a formula, a component cannot be used in atomic balances or auto-balancing, but works everywhere else.</p></div></div>';
    return html;
  };
  function libList(q) {
    var p = P();
    q = q.toLowerCase();
    return FB.COMPONENT_LIBRARY.filter(function (r) {
      return !q || r[0].toLowerCase().indexOf(q) >= 0 || r[1].toLowerCase().indexOf(q) >= 0 || r[2].toLowerCase().indexOf(q) >= 0;
    }).map(function (r) {
      var have = p.components.some(function (c) { return c.id === r[0]; });
      return '<button class="lib-item' + (have ? ' have' : '') + '" data-action="lib-add" data-id="' + esc(r[0]) + '"' + (have ? ' disabled' : '') + '><b>' + F(r[0]) + '</b><span>' + esc(r[1]) + '</span></button>';
    }).join('') || '<p class="muted">Nothing matches. Add it as your own component.</p>';
  }
  function usage() {
    var p = P();
    var map = {};
    var add = function (c, w) { if (!c) return; map[c] = map[c] || []; if (map[c].indexOf(w) < 0) map[c].push(w); };
    var sc = FB.resolveStreamComps(p);
    p.streams.forEach(function (s) { (sc[s.id] || []).forEach(function (c) { add(c, s.name); }); });
    var rx = FB.parseReactions(p);
    p.reactions.forEach(function (r) { Object.keys(rx[r.id].stoich || {}).forEach(function (c) { add(c, r.name); }); });
    return map;
  }

  function reactionStatus(pr) {
    if (!pr) return '';
    if (pr.error) return '<span class="bad-text">' + esc(pr.error) + '</span>';
    var b = pr.balance;
    var s = '<span class="rx-pretty">' + esc(FB.chem.stoichToString(pr.stoich)) + '</span> ';
    if (!b.checkable) return s + '<span class="muted">Balance not checked (a species has no formula).</span>';
    if (b.balanced) return s + '<span class="ok-text">Balanced</span>';
    return s + '<span class="warn-text">Not balanced: ' + Object.keys(b.diff).map(function (e) { return e + ' ' + (b.diff[e] > 0 ? '+' : '') + fmtN(b.diff[e]); }).join(', ') + '</span>';
  }

  PAGES.reactions = function () {
    var p = P();
    var rx = FB.parseReactions(p);
    var info = FB.chem.compInfo(p);
    var html = '<header class="page-head"><h1>Reactions</h1><p>Write each reaction with component names, e.g. <code>C2H6 + 3.5 O2 -> 2 CO2 + 3 H2O</code>. Fractions like <code>7/2 O2</code> work too. Then tick the reactions on each reactor.</p></header>';
    if (!p.components.length) html += '<div class="card"><p class="warn-text">Add components first; reactions can only use species from your component list.</p></div>';
    html += '<div class="rx-cards">';
    p.reactions.forEach(function (r) {
      var usedIn = p.units.filter(function (u) { return (u.reactions || []).indexOf(r.id) >= 0; }).map(function (u) { return u.name; });
      html += '<div class="card rx-card" data-rxn="' + r.id + '"><div class="rx-row"><input class="txt rx-name" data-action="rx-name" value="' + esc(r.name) + '" aria-label="Reaction name">' +
        '<input class="txt rx-eq" data-action="rx-eq" value="' + esc(r.equation) + '" aria-label="Equation" spellcheck="false"></div>' +
        '<div class="rx-status" data-rx-status="' + r.id + '">' + reactionStatus(rx[r.id]) + '</div>' +
        '<div class="rx-foot"><span class="muted small">' + (usedIn.length ? 'Used in ' + esc(usedIn.join(', ')) : 'Not used in any unit yet') + '</span>' +
        '<span><button class="btn small ghost" data-action="rx-balance">Balance coefficients</button> <button class="btn small danger-ghost" data-action="rx-del">Delete</button></span></div></div>';
    });
    html += '</div>';
    html += '<div class="two-col"><div class="card"><h2>New reaction</h2><div class="quick-rxn"><input class="txt" id="newRxn" placeholder="e.g. N2 + 3 H2 -> 2 NH3" spellcheck="false"><button class="btn" data-action="rx-add">Add reaction</button></div><p class="hint">Coefficients you leave out count as 1. Use "Balance coefficients" to fill them in from the formulas.</p></div>';
    var fuels = p.components.filter(function (c) { return FB.chem.isFuel(c.id, info); });
    html += '<div class="card"><h2>Combustion reactions</h2>' + (fuels.length ?
      '<div class="quick-rxn"><select class="sel" id="fuelSel">' + fuels.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.id) + ' — ' + esc(c.name) + '</option>'; }).join('') + '</select>' +
      '<button class="btn small" data-action="rx-comb" data-partial="0">To CO₂</button><button class="btn small ghost" data-action="rx-comb" data-partial="1">To CO</button></div><p class="hint">Missing products (CO₂, H₂O, SO₂…) are added to your components.</p>'
      : '<p class="muted">Add a fuel (anything with C, H or S) to generate its combustion reaction.</p>') + '</div></div>';
    return html;
  };

  PAGES.equations = function () {
    var p = P();
    var html = '<header class="page-head"><h1>Process conditions and custom equations</h1><p>Use these for anything that is not a single stream or unit value: overall conversion of the whole process, or your own relation between any variables.</p></header>';
    var ctx = { comps: p.components.map(function (c) { return c.id; }), reactions: [], outlets: [], streams: p.streams };
    html += '<div class="card"><h2>Whole-process conditions</h2>' + (p.processSpecs.length ? p.processSpecs.map(function (sp) { return specRow(sp, ctx); }).join('') : '<p class="muted">None.</p>') +
      '<select class="sel add-spec" data-action="add-proc-spec"><option value="">+ Add a whole-process condition…</option>' +
      Object.keys(FB.SPEC_KINDS).filter(function (k) { return FB.SPEC_KINDS[k].scope === 'process'; }).map(function (k) { return '<option value="' + k + '">' + esc(FB.SPEC_KINDS[k].label) + '</option>'; }).join('') + '</select></div>';
    html += '<div class="card"><h2>Custom equations</h2><div class="eq-list">';
    p.equations.forEach(function (e) {
      html += '<div class="eq-row" data-eq="' + e.id + '"><label class="check inline" title="Use this equation"><input type="checkbox" data-action="eq-enabled"' + (e.enabled !== false ? ' checked' : '') + '></label>' +
        '<input class="txt eq-text" data-action="eq-text" value="' + esc(e.text) + '" spellcheck="false" aria-label="Equation" placeholder="e.g. S5.N = 0.1 * S1.N"><button class="icon-btn" data-action="eq-del" aria-label="Delete equation">×</button>' +
        '<p data-eq-err="' + e.id + '" class="spec-ok"></p></div>';
    });
    html += '</div><button class="btn" data-action="eq-add">+ Add equation</button></div>';
    // reference
    var s0 = p.streams[0] ? p.streams[0].name : 'S1';
    var c0 = p.components[0] ? p.components[0].id : 'CH4';
    html += '<div class="card"><h2>How to write variables</h2><table class="tbl ref-tbl"><tbody>' +
      '<tr><td><code>' + esc(s0) + '.N</code></td><td>total molar flow of stream ' + esc(s0) + '</td></tr>' +
      '<tr><td><code>' + esc(s0) + '.M</code></td><td>total mass flow</td></tr>' +
      '<tr><td><code>' + esc(s0) + '.' + esc(c0) + '</code></td><td>molar flow of ' + esc(c0) + ' in ' + esc(s0) + '</td></tr>' +
      '<tr><td><code>' + esc(s0) + '.m.' + esc(c0) + '</code></td><td>mass flow of ' + esc(c0) + '</td></tr>' +
      '<tr><td><code>' + esc(s0) + '.x.' + esc(c0) + '</code></td><td>mole fraction (<code>.w.</code> for mass fraction)</td></tr>' +
      '<tr><td><code>U3.xi.R1</code></td><td>extent of reaction R1 in unit U3 (unit ref or name without spaces)</td></tr>' +
      '<tr><td><code>U5.alpha.S6</code></td><td>fraction of a splitter\'s feed sent to S6</td></tr>' +
      '<tr><td><code>+ − * / ^ ( )</code></td><td>arithmetic; <code>ln exp sqrt abs min max</code> also work; <code>5%</code> means 0.05</td></tr></tbody></table>' +
      '<h3>Click to insert into the last equation you edited</h3><div class="chips var-chips">';
    var sc = FB.resolveStreamComps(p);
    p.streams.forEach(function (s) {
      html += '<span class="var-group"><button class="chip" data-insert="' + esc(s.name) + '.N">' + esc(s.name) + '.N</button>' + (sc[s.id] || []).map(function (c) { return '<button class="chip" data-insert="' + esc(s.name + '.' + c) + '">' + esc(s.name + '.' + c) + '</button>'; }).join('') + '</span>';
    });
    var S = sys();
    if (S) Object.keys(S.xiIdx).forEach(function (uid) { Object.keys(S.xiIdx[uid]).forEach(function (rid) { var t = uid + '.xi.' + rid; html += '<button class="chip" data-insert="' + esc(t) + '">' + esc(t) + '</button>'; }); });
    html += '</div></div>';
    return html;
  };

  PAGES.results = function () {
    var p = P();
    var r = A.result;
    var u = units();
    var html = '<header class="page-head"><h1>Results</h1>';
    if (!r || r.status === 'empty') return html + '<p>Draw a flowchart and enter known values; results appear here as soon as they can be found.</p></header>';
    html += '<div class="banner ' + (r.status === 'solved' ? 'ok' : r.status === 'underspecified' ? 'warn' : 'bad') + '">' + dofSentence(r) + '</div></header>';
    if (r.negatives.length) html += '<div class="banner warn"><p>Negative flows: ' + esc(r.negatives.join(', ')) + '. The specs are consistent mathematically but not physically. Check the known values.</p></div>';
    var sr = FB.streamResults(r);
    var comps = p.components.map(function (c) { return c.id; });
    var modes = [['n', 'Molar flow (' + u.mol + ')'], ['x', 'Mole fraction'], ['m', 'Mass flow (' + u.mass + ')'], ['w', 'Mass fraction']];
    html += '<div class="res-tools"><div class="seg" role="tablist">' + modes.map(function (m) { return '<button class="' + (resultsMode === m[0] ? 'on' : '') + '" data-action="res-mode" data-mode="' + m[0] + '">' + esc(m[1]) + '</button>'; }).join('') + '</div>' +
      '<span class="grow"></span><button class="btn small ghost" data-action="res-csv">Download CSV</button><button class="btn small ghost" data-action="res-print">Print</button></div>';
    var given = givenMap(p);
    html += '<div class="card scroll-x"><table class="tbl res-tbl"><thead><tr><th>Stream</th><th>From → to</th>' + comps.map(function (c) { return '<th class="num">' + F(c) + '</th>'; }).join('') + '<th class="num">Total</th></tr></thead><tbody>';
    p.streams.forEach(function (s) {
      var row = sr[s.id];
      if (!row) return;
      var a = unitById(s.from), b = unitById(s.to);
      html += '<tr><th scope="row"><button class="link" data-action="res-goto" data-id="' + s.id + '">' + esc(s.name) + '</button></th><td class="muted small">' + esc((a ? a.name : '?') + ' → ' + (b ? b.name : '?')) + '</td>';
      comps.forEach(function (c) {
        var e = row.comps[c];
        if (!e) { html += '<td class="num absent">–</td>'; return; }
        var det, v;
        if (resultsMode === 'n') { det = e.det; v = e.n; }
        else if (resultsMode === 'm') { det = e.det && e.mw > 0; v = e.m; }
        else if (resultsMode === 'x') { det = row.allDet; v = e.x; }
        else { det = row.allDet && row.massOK; v = e.w; }
        var g = given[s.id + '|' + c + '|' + resultsMode];
        html += '<td class="num' + (g ? ' given' : det ? ' calc' : ' unk') + '">' + (det ? fmtN(v) : '?') + '</td>';
      });
      var tot = resultsMode === 'n' ? (row.allDet ? fmtN(row.N) : '?') : resultsMode === 'm' ? (row.allDet && row.massOK ? fmtN(row.M) : '?') : (row.allDet ? '1' : '?');
      var gt = given[s.id + '||' + resultsMode];
      html += '<td class="num total' + (gt ? ' given' : '') + '">' + tot + '</td></tr>';
    });
    html += '</tbody></table><p class="legend"><span class="sw given"></span>given <span class="sw calc"></span>calculated <span class="sw unk">?</span>not determined yet <span class="sw">–</span>not in the stream</p></div>';
    // units
    var S = r.sys;
    var urows = '';
    p.units.forEach(function (un) {
      var bits = [];
      Object.keys(S.xiIdx[un.id] || {}).forEach(function (rid) { var i = S.xiIdx[un.id][rid]; bits.push(esc(S.vars[i].label) + ' = <b>' + (r.determined[i] ? fmtN(r.values[i]) : '?') + '</b>'); });
      Object.keys(S.alphaIdx[un.id] || {}).forEach(function (sid) { var i = S.alphaIdx[un.id][sid]; bits.push('to ' + esc(S.streamById[sid].name) + ': <b>' + (r.determined[i] ? fmtN(r.values[i]) : '?') + '</b>'); });
      if (FB.behaviorOf(un) === 'react') {
        var ins = S.topo.ins[un.id] || [], outs = S.topo.outs[un.id] || [];
        var reac = new Set();
        (un.reactions || []).forEach(function (rid) { var rr = S.rx[rid]; if (rr && !rr.error) Object.keys(rr.stoich).forEach(function (c) { if (rr.stoich[c] < 0) reac.add(c); }); });
        reac.forEach(function (c) {
          var tin = 0, tout = 0, det = true;
          ins.forEach(function (s) { var i = S.nIdx[s.id][c]; if (i !== undefined) { tin += r.values[i]; det = det && r.determined[i]; } });
          outs.forEach(function (s) { var i = S.nIdx[s.id][c]; if (i !== undefined) { tout += r.values[i]; det = det && r.determined[i]; } });
          if (tin > 0) bits.push('conversion of ' + esc(c) + ' = <b>' + (det ? fmtN((tin - tout) / tin) : '?') + '</b>');
        });
      }
      if (bits.length) urows += '<tr><th scope="row">' + esc(un.name) + '</th><td>' + bits.join('; ') + '</td></tr>';
    });
    if (urows) html += '<div class="card"><h2>Unit results</h2><table class="tbl"><tbody>' + urows + '</tbody></table></div>';
    return html;
  };
  function givenMap(p) {
    var g = {};
    p.streams.forEach(function (s) {
      s.specs.forEach(function (sp) {
        var m = { flow: 'n', x: 'x', massFlow: 'm', w: 'w', total: 'n', totalMass: 'm' }[sp.kind];
        if (m) g[s.id + '|' + (sp.comp || '') + '|' + m] = true;
      });
    });
    return g;
  }

  PAGES.analysis = function () {
    var p = P();
    var r = A.result;
    var html = '<header class="page-head"><h1>Degree-of-freedom analysis</h1><p>What a hand solution would do: count unknowns and independent equations for each unit and for the whole process, then find an order to solve them in.</p></header>';
    html += '<div class="card"><h2>Balance method for reactive units</h2><div class="methods">' + Object.keys(FB.METHODS).map(function (k) {
      var m = FB.METHODS[k];
      return '<label class="method-opt' + (p.settings.method === k ? ' on' : '') + '"><input type="radio" name="method" data-action="set-method" value="' + k + '"' + (p.settings.method === k ? ' checked' : '') + '><span><b>' + esc(m.label) + '</b><small>' + esc(m.desc) + '</small></span></label>';
    }).join('') + '</div><p class="hint">All three methods give the same flows. They differ in which unknowns and equations you count, which is what the table below shows.</p></div>';
    if (!r || r.status === 'empty') return html + '<div class="card"><p class="muted">Nothing to analyse yet.</p></div>';
    var an = r.analysis;
    html += '<div class="card"><h2>Whole flowchart</h2>' + dofSentence(r) +
      '<table class="mini wide"><tr><td>Unknown variables (component flows' + (Object.keys(r.sys.xiIdx).length ? ', extents' : '') + (Object.keys(r.sys.alphaIdx).length ? ', split fractions' : '') + ')</td><td class="num">' + an.nVars + '</td></tr>' +
      '<tr><td>Material balances written</td><td class="num">' + an.nBalances + '</td></tr>' +
      '<tr><td>Splitter relations</td><td class="num">' + an.nRelations + '</td></tr>' +
      '<tr><td>Known values and conditions</td><td class="num">' + an.nSpecs + '</td></tr>' +
      '<tr><td>Independent equations (rank)</td><td class="num">' + an.rank + '</td></tr>' +
      (an.redundant > 0 ? '<tr><td>Redundant or conflicting equations</td><td class="num">' + an.redundant + '</td></tr>' : '') + '</table></div>';
    html += '<div class="card scroll-x"><h2>Unit by unit</h2><table class="tbl dof-tbl"><thead><tr><th>System</th><th class="num">Unknowns</th><th class="num">Independent balances</th><th class="num">Other equations</th><th class="num">DOF</th></tr></thead><tbody>' +
      an.units.map(function (x) {
        return '<tr' + (x.overall ? ' class="overall"' : '') + '><th scope="row">' + esc(x.name) + '</th><td class="num">' + x.unknowns + '</td><td class="num">' + x.balances + '</td><td class="num">' + x.other + '</td><td class="num"><span class="dof-pill ' + (x.dof === 0 ? 'zero' : x.dof > 0 ? 'pos' : 'neg') + '">' + x.dof + '</span></td></tr>';
      }).join('') + '</tbody></table><p class="hint">A unit with 0 degrees of freedom can be solved on its own. The overall process uses only feed and product streams' + (p.settings.method !== 'atomic' ? ' plus every extent' : '') + '.</p></div>';
    html += '<div class="card"><h2>Suggested solution order</h2>';
    if (an.order.length) {
      html += '<ol class="order">' + an.order.map(function (o) {
        return '<li><b>' + esc(o.name) + '</b>' + (o.partial ? ' <span class="muted">(part of its balances)</span>' : '') + ' — gives ' + esc(o.solves.slice(0, 8).join(', ')) + (o.solves.length > 8 ? ' and ' + (o.solves.length - 8) + ' more' : '') + '</li>';
      }).join('') + '</ol>';
    }
    if (an.stalled.length) html += '<p class="warn-text">Still open after these steps: ' + an.stalled.map(function (s) { return esc(s.name) + ' (DOF ' + s.dof + ')'; }).join(', ') + '. ' + (an.dof === 0 ? 'These must be solved simultaneously.' : 'They need more known values.') + '</p>';
    else if (an.order.length) html += '<p class="ok-text">Every unknown is reached by this sequence.</p>';
    if (!an.order.length && !an.stalled.length) html += '<p class="muted">No steps.</p>';
    html += '</div>';
    if (r.status === 'inconsistent') {
      var worst = r.residuals.filter(function (q) { return q.scaled > 1e-7; }).sort(function (a, b) { return b.scaled - a.scaled; }).slice(0, 6);
      html += '<div class="card"><h2>Equations that cannot all be met</h2><ul class="eq-show">' + worst.map(function (q) { return '<li><b>' + esc(q.eq.label) + '</b><code>' + esc(q.eq.text || '') + '</code><span class="bad-text small">off by ' + fmtN(q.r) + '</span></li>'; }).join('') + '</ul><p class="hint">Remove one of the conflicting known values, or check that fractions add up to 1.</p></div>';
    }
    // equations by group
    var S = r.sys;
    var groups = [];
    p.units.forEach(function (u) {
      var eqs = S.eqs.filter(function (e) { return e.owner === u.id; });
      if (eqs.length) groups.push([u.name, eqs]);
    });
    p.streams.forEach(function (s) {
      var eqs = S.eqs.filter(function (e) { return e.owner === s.id; });
      if (eqs.length) groups.push(['Stream ' + s.name, eqs]);
    });
    var pe = S.eqs.filter(function (e) { return e.owner === 'process'; });
    if (pe.length) groups.push(['Whole process', pe]);
    var kindLabel = { balance: 'balance', relation: 'splitter', spec: 'given', custom: 'custom' };
    html += '<div class="card"><h2>Every equation, as the solver sees it</h2>' + groups.map(function (g) {
      return '<details><summary>' + esc(g[0]) + ' <span class="muted">(' + g[1].length + ')</span></summary><ul class="eq-show">' + g[1].map(function (e) {
        return '<li><span class="kind k-' + e.kind + '">' + kindLabel[e.kind] + '</span><b>' + esc(e.label) + '</b><code>' + esc(e.text || '') + '</code></li>';
      }).join('') + '</ul></details>';
    }).join('') + '</div>';
    var w = warningsBlock();
    if (w) html += '<div class="card">' + w + '</div>';
    return html;
  };

  PAGES.help = function () {
    return '<header class="page-head"><h1>How to use FlowBalance</h1><p>A flowchart editor and solver for material-balance problems, reactive or not.</p></header>' +
      '<div class="card prose"><h2>Solving a problem</h2><ol>' +
      '<li><b>Components.</b> Add every species on the Components page. Pick from the library or define your own with a formula or molar mass.</li>' +
      '<li><b>Flowchart.</b> Click a unit in the left panel to add it (or drag it onto the canvas). Every stream from outside the process starts at a <i>Feed</i>; every stream that leaves ends at a <i>Product</i>.</li>' +
      '<li><b>Streams.</b> Drag from the dot on a unit\'s right side to the unit the stream enters. Dropping on empty canvas creates a product. Dragging from the left dot creates a feed. On a touch screen, use <i>Connect</i> and tap the two units.</li>' +
      '<li><b>Reactions.</b> Write them on the Reactions page or straight from a reactor\'s panel, then tick the ones that occur in each reactor. Combustors can generate combustion reactions for you.</li>' +
      '<li><b>Known values.</b> Click a stream and type what you know in the grid: molar or mass flows, mole or mass fractions, or totals. Unit conditions (conversion, yield, selectivity, % excess air, split fractions, recoveries, equilibrium) go on the unit. Whole-process conditions and your own equations go on the Equations page.</li>' +
      '<li><b>Results.</b> The status at the top tells you how many more values you need. When it says Solved, every flow is on the Results page and in green in each stream\'s grid.</li></ol></div>' +
      '<div class="card prose"><h2>Which components are in a stream</h2><p>Each stream starts in <i>Automatic</i> mode: it carries whatever enters the unit it leaves (plus reaction products for reactors). Feeds start with every component. Switch to <i>Choose</i> to set the list yourself, for example a vapor stream that carries only water.</p></div>' +
      '<div class="card prose"><h2>Methods</h2><p><b>Extent of reaction:</b> one unknown ξ per reaction; each species balance is n<sub>out</sub> = n<sub>in</sub> + Σ ν ξ. <b>Molecular species balance:</b> input + generation = output + consumption for every species, with generation and consumption tied to the reactions. <b>Atomic species balance:</b> one balance per element, no reaction terms. The method changes the degree-of-freedom count, not the answer.</p></div>' +
      '<div class="card prose"><h2>Entering numbers</h2><p>Fractions and conversions accept 0.25 or 25%. % excess air is entered as a percentage (50 for 50%). Flow units are labels: pick the pair you want at the top; masses use g/mol, which equals kg/kmol and lb/lb-mol.</p></div>' +
      '<div class="card prose"><h2>Shortcuts</h2><p><kbd>Delete</kbd> removes the selected unit or stream. <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> redoes. Scroll or pinch to zoom; drag empty canvas to pan. Double-click a unit to rename it.</p></div>' +
      '<div class="card prose"><h2>Your work</h2><p>Problems are saved in this browser automatically. Use <i>Problems</i> → Export to keep a file or move it to another computer.</p></div>';
  };

  function bindPages() {
    var main = $('main');
    main.addEventListener('change', function (e) {
      var el = e.target;
      var act = el.getAttribute('data-action');
      if (!act || el.closest('#inspector')) return;
      var p = P();
      var tr, cid, c;
      switch (act) {
        case 'comp-id':
          tr = el.closest('[data-comp]'); cid = tr.getAttribute('data-comp');
          var nid = el.value.trim();
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nid)) { UI.toast('Use letters, digits and _ only (e.g. CaOH2).'); el.value = cid; return; }
          if (nid !== cid && p.components.some(function (x) { return x.id === nid; })) { UI.toast(nid + ' already exists.'); el.value = cid; return; }
          if (nid !== cid) A.renameComponent(cid, nid);
          break;
        case 'comp-name':
        case 'comp-formula':
        case 'comp-mw':
          tr = el.closest('[data-comp]'); cid = tr.getAttribute('data-comp');
          c = p.components.find(function (x) { return x.id === cid; });
          A.commit(function () {
            if (act === 'comp-name') c.name = el.value;
            if (act === 'comp-formula') c.formula = el.value.trim();
            if (act === 'comp-mw') { var v = parseFloat(el.value); if (v > 0) c.mw = v; else delete c.mw; }
          });
          break;
        case 'rx-name':
        case 'rx-eq':
          var rid = el.closest('[data-rxn]').getAttribute('data-rxn');
          var r = p.reactions.find(function (x) { return x.id === rid; });
          A.commit(function () { if (act === 'rx-name') r.name = el.value.trim() || r.id; else r.equation = el.value; }, { keepPage: true });
          UI.refreshComputed();
          break;
        case 'add-proc-spec':
          if (!el.value) return;
          var kind = el.value;
          A.commit(function (pp) { pp.processSpecs.push(newSpec(kind, { comps: pp.components.map(function (x) { return x.id; }), reactions: [], outlets: [], streams: pp.streams })); });
          break;
        case 'spec-field':
          var row = el.closest('[data-spec]');
          var hit = findSpec(row.getAttribute('data-spec'));
          if (!hit) return;
          var k = el.getAttribute('data-k');
          if (el.tagName === 'INPUT') {
            var v2 = parseVal(el.value, FRACTION_KINDS[hit.sp.kind] ? 'frac' : 'raw');
            if (v2 !== null && isNaN(v2)) { UI.toast('Enter a number'); return; }
            A.commit(function () { hit.sp[k] = v2 === null ? '' : v2; }, { keepPage: true });
            el.value = v2 === null ? '' : v2;
          } else A.commit(function () { hit.sp[k] = el.value; }, { keepPage: true });
          break;
        case 'eq-text':
        case 'eq-enabled':
          var eid = el.closest('[data-eq]').getAttribute('data-eq');
          var eq = p.equations.find(function (x) { return x.id === eid; });
          A.commit(function () { if (act === 'eq-text') eq.text = el.value; else eq.enabled = el.checked; }, { keepPage: true });
          break;
        case 'set-method':
          A.commit(function (pp) { pp.settings.method = el.value; });
          break;
      }
    });
    main.addEventListener('focusin', function (e) { if (e.target.classList && e.target.classList.contains('eq-text')) lastEqInput = e.target; });
    main.addEventListener('input', function (e) {
      if (e.target.id === 'libSearch') $('#libList').innerHTML = libList(e.target.value);
    });
    main.addEventListener('submit', function (e) {
      if (e.target.id !== 'customComp') return;
      e.preventDefault();
      var f = e.target;
      var id = f.id.value.trim(), formula = f.formula.value.trim(), mw = parseFloat(f.mw.value);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) { UI.toast('Name in equations: letters, digits and _ only.'); return; }
      if (P().components.some(function (x) { return x.id === id; })) { UI.toast(id + ' already exists.'); return; }
      if (formula && !FB.chem.tryFormula(formula)) { UI.toast('Could not read that formula.'); return; }
      if (!formula && !(mw > 0)) { UI.toast('Give a formula or a molar mass.'); return; }
      A.commit(function (p) { var c = { id: id, name: f.name.value.trim() || id, formula: formula }; if (mw > 0) c.mw = mw; p.components.push(c); });
      UI.toast('Added ' + id);
    });
    main.addEventListener('click', function (e) {
      if (e.target.closest('#inspector')) return;
      var g = e.target.closest('[data-goto]');
      if (g) { e.preventDefault(); UI.showView(g.getAttribute('data-goto')); return; }
      var ins = e.target.closest('[data-insert]');
      if (ins) {
        var t = ins.getAttribute('data-insert');
        var target = lastEqInput && document.body.contains(lastEqInput) ? lastEqInput : $('.eq-text');
        if (!target) { UI.toast('Add an equation first.'); return; }
        var pos = target.selectionStart === null || target.selectionStart === undefined ? target.value.length : target.selectionStart;
        target.value = target.value.slice(0, pos) + t + target.value.slice(target.selectionEnd || pos);
        target.focus();
        target.setSelectionRange(pos + t.length, pos + t.length);
        target.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      var el = e.target.closest('[data-action]');
      if (!el || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'radio')) return;
      var act = el.getAttribute('data-action');
      var p = P();
      switch (act) {
        case 'lib-add':
          var row = FB.COMPONENT_LIBRARY.find(function (r) { return r[0] === el.getAttribute('data-id'); });
          A.commit(function (pp) { pp.components.push({ id: row[0], name: row[1], formula: row[2] }); });
          var q = $('#libSearch');
          if (q && q.value) { $('#libList').innerHTML = libList(q.value); }
          break;
        case 'comp-del':
          var cid = el.closest('[data-comp]').getAttribute('data-comp');
          var used = usage()[cid];
          if (used && !confirm(cid + ' is used in ' + used.join(', ') + '. Delete it anyway?')) return;
          A.commit(function (pp) {
            pp.components = pp.components.filter(function (x) { return x.id !== cid; });
            pp.streams.forEach(function (s) { if (Array.isArray(s.components)) s.components = s.components.filter(function (x) { return x !== cid; }); s.specs = s.specs.filter(function (sp) { return sp.comp !== cid; }); });
          });
          break;
        case 'rx-add':
          addReactionText($('#newRxn').value, null, $('#newRxn'));
          break;
        case 'rx-del':
          var rid = el.closest('[data-rxn]').getAttribute('data-rxn');
          A.commit(function (pp) {
            pp.reactions = pp.reactions.filter(function (r) { return r.id !== rid; });
            pp.units.forEach(function (u) { u.reactions = (u.reactions || []).filter(function (x) { return x !== rid; }); });
          });
          break;
        case 'rx-balance':
          var rid2 = el.closest('[data-rxn]').getAttribute('data-rxn');
          var r = p.reactions.find(function (x) { return x.id === rid2; });
          var pr = FB.chem.parseReaction(r.equation, p);
          if (pr.error) { UI.toast(pr.error); return; }
          var b = FB.chem.balance(pr.reactants, pr.products, FB.chem.compInfo(p));
          if (b.error) { UI.toast(b.error); return; }
          var side = function (ids) { return ids.map(function (id) { return (b.coefs[id] === 1 ? '' : b.coefs[id] + ' ') + id; }).join(' + '); };
          A.commit(function () { r.equation = side(pr.reactants) + ' -> ' + side(pr.products); });
          break;
        case 'rx-comb':
          var fuel = $('#fuelSel').value;
          var partial = el.getAttribute('data-partial') === '1';
          var info = FB.chem.compInfo(p);
          var ce = FB.chem.combustionEquation(fuel, info, partial);
          if (!ce) { UI.toast('No combustion reaction for ' + fuel); return; }
          A.commit(function (pp) {
            ce.needs.forEach(function (n) {
              if (!pp.components.some(function (c) { return c.id === n; })) {
                var lr = FB.COMPONENT_LIBRARY.find(function (x) { return x[0] === n; });
                pp.components.push({ id: n, name: lr ? lr[1] : n, formula: lr ? lr[2] : n });
              }
            });
            pp.reactions.push({ id: A.nextId(pp.reactions, 'R'), name: A.nextId(pp.reactions, 'R'), equation: ce.equation });
          });
          UI.toast('Added ' + ce.equation);
          break;
        case 'del-spec':
          var hit = findSpec(el.closest('[data-spec]').getAttribute('data-spec'));
          if (hit) A.commit(function () { hit.list.splice(hit.list.indexOf(hit.sp), 1); });
          break;
        case 'eq-add':
          A.commit(function (pp) { pp.equations.push({ id: A.uid('eq'), text: '', enabled: true }); });
          var all = $$('.eq-text');
          if (all.length) { all[all.length - 1].focus(); lastEqInput = all[all.length - 1]; }
          break;
        case 'eq-del':
          var eid = el.closest('[data-eq]').getAttribute('data-eq');
          A.commit(function (pp) { pp.equations = pp.equations.filter(function (x) { return x.id !== eid; }); });
          break;
        case 'res-mode':
          resultsMode = el.getAttribute('data-mode');
          UI.renderCurrentPage();
          break;
        case 'res-csv': exportCSV(); break;
        case 'res-print': window.print(); break;
        case 'res-goto':
          UI.showView('flowchart');
          A.select({ type: 'stream', id: el.getAttribute('data-id') });
          break;
      }
    });
  }

  function exportCSV() {
    var p = P();
    var r = A.result;
    if (!r || !r.values) return;
    var sr = FB.streamResults(r);
    var u = units();
    var comps = p.components.map(function (c) { return c.id; });
    var lines = [];
    var q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; };
    lines.push(['Stream', 'Component', 'Molar flow (' + u.mol + ')', 'Mole fraction', 'Mass flow (' + u.mass + ')', 'Mass fraction', 'Determined'].map(q).join(','));
    p.streams.forEach(function (s) {
      var row = sr[s.id];
      if (!row) return;
      comps.forEach(function (c) {
        var e = row.comps[c];
        if (!e) return;
        lines.push([s.name, c, e.n, e.x, e.m, e.w, e.det ? 'yes' : 'no'].map(function (v, i) { return i < 2 || i === 6 ? q(v) : (isFinite(v) ? +v.toPrecision(10) : ''); }).join(','));
      });
      lines.push([s.name, 'TOTAL', row.N, 1, row.M, 1, row.allDet ? 'yes' : 'no'].map(function (v, i) { return i < 2 || i === 6 ? q(v) : (isFinite(v) ? +(+v).toPrecision(10) : ''); }).join(','));
    });
    A.download(new Blob([lines.join('\n')], { type: 'text/csv' }), (p.name || 'results').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '-results.csv');
  }

  /* ================= problems modal ================= */
  function openProblems() {
    var st = A.store();
    var cur = P();
    var html = '<div class="modal-head"><h2>Problems</h2><button class="icon-btn" data-m="close" aria-label="Close">×</button></div><div class="modal-body">' +
      '<p class="hint">Each problem is a separate flowchart with its own components, reactions and method. Switch between them at any time; everything is saved in this browser.</p>' +
      '<ul class="proj-list">' + st.projects.map(function (p) {
        var reactive = p.units.some(function (u) { return FB.behaviorOf(u) === 'react'; });
        return '<li class="' + (p.id === cur.id ? 'current' : '') + '"><button class="proj-open" data-m="open" data-id="' + p.id + '"><b>' + esc(p.name) + '</b><small>' + (reactive ? 'Reactive' : 'Non-reactive') + ', ' + p.units.length + ' units, ' + p.streams.length + ' streams</small></button>' +
          '<span class="proj-acts"><button class="btn small ghost" data-m="rename" data-id="' + p.id + '">Rename</button><button class="btn small ghost" data-m="dup" data-id="' + p.id + '">Duplicate</button><button class="btn small ghost" data-m="export" data-id="' + p.id + '">Export</button><button class="btn small danger-ghost" data-m="del" data-id="' + p.id + '">Delete</button></span></li>';
      }).join('') + '</ul>' +
      '<h3>Start a new problem</h3><form class="new-proj" data-m-form="new"><input class="txt" name="name" placeholder="Problem name, e.g. HW 4.32" required>' +
      '<select class="sel" name="method">' + Object.keys(FB.METHODS).map(function (k) { return '<option value="' + k + '">' + esc(FB.METHODS[k].label) + '</option>'; }).join('') + '</select>' +
      '<select class="sel" name="flow">' + Object.keys(FB.FLOW_UNITS).map(function (k) { return '<option value="' + k + '">' + esc(FB.FLOW_UNITS[k].mol) + '</option>'; }).join('') + '</select>' +
      '<button class="btn" type="submit">Create blank flowchart</button></form>' +
      '<h3>Worked examples</h3><div class="ex-grid">' + FB.EXAMPLES.map(function (ex) {
        return '<button class="ex-card" data-m="example" data-key="' + ex.key + '"><span class="ex-tag">' + esc(ex.tag) + '</span><b>' + esc(ex.title) + '</b><small>' + esc(ex.blurb) + '</small></button>';
      }).join('') + '</div>' +
      '<h3>Open a saved file</h3><label class="btn ghost file-btn">Import .json file<input type="file" accept=".json,application/json" data-m-file="import" hidden></label></div>';
    UI.openModal(html, function (act, el, form) {
      var id = el && el.getAttribute('data-id');
      var p = id && st.projects.find(function (x) { return x.id === id; });
      if (act === 'open') { A.switchProject(id); UI.closeModal(); }
      else if (act === 'rename') { var n = prompt('Rename problem', p.name); if (n && n.trim()) { p.name = n.trim(); A.save(); UI.renderHeader(); openProblems(); } }
      else if (act === 'dup') { var c = JSON.parse(JSON.stringify(p)); c.id = A.uid('p'); c.name = p.name + ' (copy)'; A.addProject(c, false); openProblems(); }
      else if (act === 'export') A.exportProject(p);
      else if (act === 'del') { if (confirm('Delete "' + p.name + '"? This cannot be undone.')) { A.deleteProject(id); openProblems(); } }
      else if (act === 'example') { A.addProject(A.fromExample(el.getAttribute('data-key'))); UI.closeModal(); UI.showView('flowchart'); }
      else if (act === 'new') {
        var np = A.blankProject(form.name.value.trim(), form.method.value, form.flow.value);
        A.addProject(np); UI.closeModal(); UI.showView('components');
        UI.toast('New problem. Start by adding its components.');
      } else if (act === 'import') { if (el.files[0]) { A.importFile(el.files[0]); UI.closeModal(); } }
    });
  }

  var modalHandler = null;
  UI.openModal = function (html, handler) {
    var m = $('#modal');
    m.innerHTML = '<div class="modal-box" role="dialog" aria-modal="true">' + html + '</div>';
    m.hidden = false;
    modalHandler = handler;
    var first = m.querySelector('button, input');
    if (first) first.focus();
  };
  UI.closeModal = function () { var m = $('#modal'); m.hidden = true; m.innerHTML = ''; modalHandler = null; };
  document.addEventListener('click', function (e) {
    var m = $('#modal');
    if (!m || m.hidden) return;
    if (e.target === m) { UI.closeModal(); return; }
    var b = e.target.closest('[data-m]');
    if (!b) return;
    var act = b.getAttribute('data-m');
    if (act === 'close') { UI.closeModal(); return; }
    if (modalHandler) modalHandler(act, b);
  });
  document.addEventListener('submit', function (e) {
    var f = e.target.closest('[data-m-form]');
    if (!f) return;
    e.preventDefault();
    if (modalHandler) modalHandler(f.getAttribute('data-m-form'), null, f);
  });
  document.addEventListener('change', function (e) {
    var f = e.target.closest('[data-m-file]');
    if (f && modalHandler) modalHandler(f.getAttribute('data-m-file'), f);
  });

  /* ================= keys & toast ================= */
  function bindKeys() {
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
      if (e.key === 'Escape') {
        if (!$('#modal').hidden) { UI.closeModal(); return; }
        if (FB.canvas.connectMode) { FB.canvas.setConnectMode(false); $('[data-tool="connect"]').classList.remove('on'); return; }
        if (!typing) A.select(null);
      }
      if (typing) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && A.sel && view === 'flowchart') { e.preventDefault(); A.deleteSelection(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) A.redo(); else A.undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); A.redo(); }
    });
  }
  var toastTimer;
  UI.toast = function (msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3600);
  };
})(window.FB);
