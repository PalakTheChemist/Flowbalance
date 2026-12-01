/* FlowBalance — equation builder, degree-of-freedom analysis and numerical solver */
(function (FB) {
  'use strict';

  function behaviorOf(u) {
    if (!u) return 'balance';
    if (u.type === 'custom') return u.behavior || 'balance';
    var t = FB.UNIT_TYPES[u.type];
    return t ? t.behavior : 'balance';
  }
  FB.behaviorOf = behaviorOf;

  function fmtN(v) {
    if (!isFinite(v)) return String(v);
    if (v === 0) return '0';
    var a = Math.abs(v);
    var s;
    if (a >= 1e6 || a < 1e-4) s = v.toExponential(4).replace(/\.?0+e/, 'e');
    else s = String(+v.toPrecision(6));
    return s;
  }
  FB.fmtN = fmtN;

  function topology(p) {
    var ins = {}, outs = {};
    p.units.forEach(function (u) { ins[u.id] = []; outs[u.id] = []; });
    p.streams.forEach(function (s) {
      if (outs[s.from]) outs[s.from].push(s);
      if (ins[s.to]) ins[s.to].push(s);
    });
    return { ins: ins, outs: outs };
  }
  FB.topology = topology;

  function parseReactions(p) {
    var info = FB.chem.compInfo(p);
    var map = {};
    (p.reactions || []).forEach(function (r) {
      var pr = FB.chem.parseReaction(r.equation, p);
      var bal = pr.error ? null : FB.chem.checkBalance(pr.stoich, info);
      map[r.id] = { id: r.id, name: r.name || r.id, equation: r.equation, stoich: pr.stoich, reactants: pr.reactants, products: pr.products, error: pr.error, balance: bal };
    });
    return map;
  }
  FB.parseReactions = parseReactions;

  function unitReactions(u, rx) {
    return (u.reactions || []).map(function (id) { return rx[id]; }).filter(function (r) { return r && !r.error; });
  }

  /** Decide which components are present in each stream. Explicit lists win; "auto" streams inherit from upstream. */
  function resolveStreamComps(p, topo, rx) {
    var all = p.components.map(function (c) { return c.id; });
    var unitById = {};
    p.units.forEach(function (u) { unitById[u.id] = u; });
    var sets = {}, explicit = {};
    p.streams.forEach(function (s) {
      if (Array.isArray(s.components)) {
        explicit[s.id] = true;
        sets[s.id] = new Set(s.components.filter(function (id) { return all.indexOf(id) >= 0; }));
      } else sets[s.id] = new Set();
      var u = unitById[s.from];
      if (!explicit[s.id] && (!u || behaviorOf(u) === 'feed')) all.forEach(function (c) { sets[s.id].add(c); });
    });
    for (var iter = 0; iter < 500; iter++) {
      var changed = false;
      p.units.forEach(function (u) {
        var b = behaviorOf(u);
        if (b === 'feed' || b === 'product') return;
        var ins = topo.ins[u.id], outs = topo.outs[u.id];
        var add = function (s, set) {
          if (explicit[s.id]) return;
          set.forEach(function (c) { if (!sets[s.id].has(c)) { sets[s.id].add(c); changed = true; } });
        };
        if (b === 'pass' && ins.length === outs.length) {
          outs.forEach(function (o, k) { add(o, sets[ins[k].id]); });
          return;
        }
        var inS = new Set();
        ins.forEach(function (s) { sets[s.id].forEach(function (c) { inS.add(c); }); });
        if (b === 'react') unitReactions(u, rx).forEach(function (r) { Object.keys(r.stoich).forEach(function (c) { inS.add(c); }); });
        outs.forEach(function (o) { add(o, inS); });
      });
      if (!changed) break;
    }
    var out = {};
    p.streams.forEach(function (s) { out[s.id] = all.filter(function (c) { return sets[s.id].has(c); }); });
    return out;
  }
  FB.resolveStreamComps = function (p) {
    var topo = topology(p);
    return resolveStreamComps(p, topo, parseReactions(p));
  };

  function sumLabels(list) {
    var parts = [];
    list.forEach(function (t) {
      var c = t[0], lab = t[1];
      if (!c) return;
      parts.push((Math.abs(Math.abs(c) - 1) < 1e-12 ? '' : fmtN(Math.abs(c)) + '·') + lab);
    });
    return parts.length ? parts.join(' + ') : '0';
  }

  /* ------------------------------------------------------------------ */
  /*  Build the equation system                                          */
  /* ------------------------------------------------------------------ */
  function buildSystem(p) {
    var sys = { p: p, vars: [], eqs: [], warnings: [], errors: [], eqErrors: {}, specErrors: {} };
    var method = (p.settings && p.settings.method) || 'extent';
    sys.method = method;
    var info = FB.chem.compInfo(p);
    sys.info = info;
    var topo = topology(p);
    sys.topo = topo;
    var rx = parseReactions(p);
    sys.rx = rx;
    var unitById = {}, streamById = {};
    p.units.forEach(function (u) { unitById[u.id] = u; });
    p.streams.forEach(function (s) { streamById[s.id] = s; });
    sys.unitById = unitById;
    sys.streamById = streamById;

    function warn(msg, ref) { sys.warnings.push({ msg: msg, ref: ref || null }); }
    function addVar(v) { v.index = sys.vars.length; sys.vars.push(v); return v.index; }

    var sc = resolveStreamComps(p, topo, rx);
    sys.streamComps = sc;
    var nIdx = {};
    p.streams.forEach(function (s) {
      nIdx[s.id] = {};
      sc[s.id].forEach(function (c) {
        nIdx[s.id][c] = addVar({ kind: 'n', stream: s.id, comp: c, label: s.name + '.' + c });
      });
      if (!sc[s.id].length) warn('Stream ' + s.name + ' has no components selected.', { type: 'stream', id: s.id });
    });
    function nv(sid, cid) { var m = nIdx[sid]; return m && m[cid] !== undefined ? m[cid] : -1; }
    sys.nIdx = nIdx;
    sys.xiIdx = {};
    sys.alphaIdx = {};

    // how many units use each reaction (for labels)
    var rxnUse = {};
    p.units.forEach(function (u) {
      if (behaviorOf(u) === 'react') (u.reactions || []).forEach(function (r) { rxnUse[r] = (rxnUse[r] || 0) + 1; });
    });

    function fmtLin(lin, c) {
      var L = [], R = [];
      lin.forEach(function (v, k) { (v > 0 ? L : R).push([Math.abs(v), sys.vars[k].label]); });
      var ls = sumLabels(L), rs = sumLabels(R);
      if (c > 0) ls = (L.length ? ls + ' + ' : '') + fmtN(c);
      if (c < 0) rs = (R.length ? rs + ' + ' : '') + fmtN(-c);
      return ls + ' = ' + rs;
    }

    function addLin(terms, constant, meta) {
      var lin = new Map();
      terms.forEach(function (t) {
        var c = t[0], i = t[1];
        if (i < 0 || !c) return;
        lin.set(i, (lin.get(i) || 0) + c);
      });
      lin.forEach(function (v, k) { if (Math.abs(v) < 1e-15) lin.delete(k); });
      var keys = Array.from(lin.keys());
      var coefs = keys.map(function (k) { return lin.get(k); });
      if (!keys.length) {
        if (Math.abs(constant) > 1e-12) {
          var msg = (meta.label || 'An equation') + ' cannot be satisfied: it involves no unknowns present in the streams.';
          warn(msg, meta.ref);
          if (meta.specId) sys.specErrors[meta.specId] = 'This value refers to a component that is not in the stream(s).';
        }
        return null;
      }
      var eq = Object.assign({
        lin: lin, deps: keys, constant: constant,
        f: function (x) { var s = constant; for (var i = 0; i < keys.length; i++) s += coefs[i] * x[keys[i]]; return s; }
      }, meta);
      if (!eq.text) eq.text = fmtLin(lin, constant);
      sys.eqs.push(eq);
      return eq;
    }
    function addNL(f, deps, meta) {
      var d = deps.filter(function (i, k) { return i >= 0 && deps.indexOf(i) === k; });
      var eq = Object.assign({ f: f, deps: d }, meta);
      sys.eqs.push(eq);
      return eq;
    }

    function inTerms(ins, c, coef) { return ins.map(function (s) { return [coef, nv(s.id, c)]; }); }
    function lab(ins, c) {
      var l = ins.filter(function (s) { return nv(s.id, c) >= 0; }).map(function (s) { return s.name + '.' + c; });
      return l.length ? l.join(' + ') : '0';
    }
    function unionComps(streams) {
      var set = new Set();
      streams.forEach(function (s) { sc[s.id].forEach(function (c) { set.add(c); }); });
      return p.components.map(function (c) { return c.id; }).filter(function (c) { return set.has(c); });
    }

    /* ---- unit balances ---- */
    p.units.forEach(function (u) {
      var b = behaviorOf(u);
      var ins = topo.ins[u.id], outs = topo.outs[u.id];
      var ref = { type: 'unit', id: u.id };
      if (b === 'feed') {
        if (!outs.length) warn(u.name + ' is not connected to anything.', ref);
        if (ins.length) warn(u.name + ' is a feed but has a stream going into it.', ref);
        return;
      }
      if (b === 'product') {
        if (!ins.length) warn(u.name + ' is not connected to anything.', ref);
        if (outs.length) warn(u.name + ' is a product but has a stream leaving it.', ref);
        return;
      }
      if (!ins.length && !outs.length) { warn(u.name + ' is not connected to anything.', ref); return; }
      if (!ins.length || !outs.length) {
        warn(u.name + (!ins.length ? ' has no inlet stream' : ' has no outlet stream') + ', so its balances are left out until it is connected.', ref);
        return;
      }
      var comps = unionComps(ins.concat(outs));

      if (b === 'react') {
        var rxs = unitReactions(u, rx);
        (u.reactions || []).forEach(function (rid) {
          if (rx[rid] && rx[rid].error) warn('Reaction ' + rx[rid].name + ' in ' + u.name + ' has an error: ' + rx[rid].error, ref);
        });
        if (method === 'atomic') {
          var elemSet = [];
          var elsOf = {};
          comps.forEach(function (c) {
            var els = info[c] && info[c].elements;
            if (!els) { els = {}; els['[' + c + ']'] = 1; }
            elsOf[c] = els;
            Object.keys(els).forEach(function (e) { if (elemSet.indexOf(e) < 0) elemSet.push(e); });
          });
          elemSet.forEach(function (e) {
            var terms = [], L = [], R = [];
            comps.forEach(function (c) {
              var a = elsOf[c][e] || 0;
              if (!a) return;
              ins.forEach(function (s) { var i = nv(s.id, c); if (i >= 0) { terms.push([a, i]); L.push([a, s.name + '.' + c]); } });
              outs.forEach(function (s) { var i = nv(s.id, c); if (i >= 0) { terms.push([-a, i]); R.push([a, s.name + '.' + c]); } });
            });
            addLin(terms, 0, {
              kind: 'balance', owner: u.id, sub: e, ref: ref,
              label: (e.charAt(0) === '[' ? e.slice(1, -1) + ' (no formula)' : e) + ' atom balance',
              text: 'atoms in: ' + sumLabels(L) + '  =  atoms out: ' + sumLabels(R)
            });
          });
          return;
        }
        if (!rxs.length) warn(u.name + ' has no reactions ticked, so nothing reacts in it.', ref);
        sys.xiIdx[u.id] = {};
        rxs.forEach(function (r) {
          var l = 'ξ_' + r.name + (rxnUse[r.id] > 1 ? '(' + u.name + ')' : '');
          sys.xiIdx[u.id][r.id] = addVar({ kind: 'xi', unit: u.id, rxn: r.id, label: l });
        });
        var species = comps.slice();
        rxs.forEach(function (r) { Object.keys(r.stoich).forEach(function (c) { if (species.indexOf(c) < 0) species.push(c); }); });
        species.forEach(function (c) {
          var terms = inTerms(ins, c, 1).concat(inTerms(outs, c, -1));
          var gen = [], cons = [], ext = [];
          rxs.forEach(function (r) {
            var nu = r.stoich[c] || 0;
            if (!nu) return;
            var xi = sys.xiIdx[u.id][r.id];
            terms.push([nu, xi]);
            (nu > 0 ? gen : cons).push([nu, sys.vars[xi].label]);
            ext.push((nu > 0 ? ' + ' : ' − ') + (Math.abs(Math.abs(nu) - 1) < 1e-12 ? '' : fmtN(Math.abs(nu)) + '·') + sys.vars[xi].label);
          });
          var inL = lab(ins, c), outL = lab(outs, c);
          if (outL === '0' && ext.length && !outs.length) { /* no outlet */ }
          else if (outL === '0' && (gen.length)) warn(c + ' is produced in ' + u.name + ' but is not in any outlet stream.', ref);
          var text;
          if (method === 'molecular') {
            text = 'input ' + inL + ' + generation ' + sumLabels(gen) + ' = output ' + outL + ' + consumption ' + sumLabels(cons);
          } else {
            text = outL + ' = ' + inL + ext.join('');
          }
          addLin(terms, 0, { kind: 'balance', owner: u.id, sub: c, ref: ref, label: c + ' balance', text: text });
        });
        return;
      }

      if (b === 'split') {
        if (ins.length !== 1) warn(u.name + ' should have exactly one inlet (it has ' + ins.length + ').', ref);
        if (outs.length < 2) warn(u.name + ' is a splitter with fewer than two outlets.', ref);
        comps.forEach(function (c) {
          addLin(inTerms(ins, c, 1).concat(inTerms(outs, c, -1)), 0, { kind: 'balance', owner: u.id, sub: c, ref: ref, label: c + ' balance' });
        });
        if (!outs.length) return;
        sys.alphaIdx[u.id] = {};
        outs.forEach(function (o) {
          sys.alphaIdx[u.id][o.id] = addVar({ kind: 'alpha', unit: u.id, stream: o.id, label: 'α_' + o.name });
        });
        var inComps = unionComps(ins);
        outs.slice(0, -1).forEach(function (o) {
          var a = sys.alphaIdx[u.id][o.id];
          comps.forEach(function (c) {
            var io = nv(o.id, c);
            var inIdx = ins.map(function (s) { return nv(s.id, c); }).filter(function (i) { return i >= 0; });
            if (io < 0 && !inIdx.length) return;
            if (io < 0) warn('Splitter ' + u.name + ': outlet ' + o.name + ' is missing ' + c + ', which is in the inlet. Splitter outlets have the inlet composition.', ref);
            addNL(function (x) {
              var sIn = 0;
              for (var k = 0; k < inIdx.length; k++) sIn += x[inIdx[k]];
              return (io >= 0 ? x[io] : 0) - x[a] * sIn;
            }, [io, a].concat(inIdx), {
              kind: 'relation', owner: u.id, ref: ref, label: 'Same composition (' + c + ')',
              text: (io >= 0 ? o.name + '.' + c : '0') + ' = α_' + o.name + ' · (' + lab(ins, c) + ')'
            });
          });
          if (!inComps.length) return;
        });
        addLin(outs.map(function (o) { return [1, sys.alphaIdx[u.id][o.id]]; }), -1, {
          kind: 'relation', owner: u.id, ref: ref, label: 'Split fractions add to 1'
        });
        return;
      }

      if (b === 'pass' && ins.length === outs.length && ins.length > 0) {
        ins.forEach(function (si, k) {
          var so = outs[k];
          unionComps([si, so]).forEach(function (c) {
            addLin([[1, nv(si.id, c)], [-1, nv(so.id, c)]], 0, {
              kind: 'balance', owner: u.id, sub: c, ref: ref, label: c + ' balance (' + si.name + ' → ' + so.name + ')',
              text: lab([so], c) + ' = ' + lab([si], c)
            });
          });
        });
        return;
      }
      if (b === 'pass' && ins.length !== outs.length) warn(u.name + ' should have the same number of inlets and outlets; treating it as a separator.', ref);
      comps.forEach(function (c) {
        addLin(inTerms(ins, c, 1).concat(inTerms(outs, c, -1)), 0, { kind: 'balance', owner: u.id, sub: c, ref: ref, label: c + ' balance' });
      });
    });

    /* ---- helpers for specs ---- */
    function mw(c) {
      var m = info[c] ? info[c].mw : 0;
      return m;
    }
    function needMW(c, label, specId) {
      if (!(mw(c) > 0)) {
        warn(label + ': molar mass of ' + c + ' is unknown. Add a formula or molar mass on the Components page.');
        if (specId) sys.specErrors[specId] = 'Molar mass of ' + c + ' is unknown.';
        return false;
      }
      return true;
    }
    function totalTerms(sid, coef) { return sc[sid].map(function (c) { return [coef, nv(sid, c)]; }); }
    function massTerms(sid, coef) { return sc[sid].map(function (c) { return [coef * mw(c), nv(sid, c)]; }); }
    function num(v) { var x = Number(v); return isFinite(x) ? x : NaN; }
    function streamOK(sid, c, label, specId) {
      if (!streamById[sid]) return false;
      if (c && nv(sid, c) < 0) {
        var msg = c + ' is not a component of ' + streamById[sid].name + '.';
        warn(label + ': ' + msg, { type: 'stream', id: sid });
        if (specId) sys.specErrors[specId] = msg;
        return false;
      }
      return true;
    }

    /* ---- stream specs ---- */
    p.streams.forEach(function (s) {
      (s.specs || []).forEach(function (sp) {
        var v = num(sp.value);
        var ref = { type: 'stream', id: s.id };
        var base = { kind: 'spec', owner: s.id, stream: s.id, ref: ref, specId: sp.id };
        if (!isFinite(v)) { sys.specErrors[sp.id] = 'Enter a number.'; return; }
        var meta = function (label, text) { return Object.assign({}, base, { label: label, text: text }); };
        switch (sp.kind) {
          case 'total':
            addLin(totalTerms(s.id, 1), -v, meta(s.name + ' total molar flow', s.name + '.N = ' + fmtN(v)));
            break;
          case 'totalMass':
            if (sc[s.id].every(function (c) { return needMW(c, s.name + ' mass flow', sp.id); }))
              addLin(massTerms(s.id, 1), -v, meta(s.name + ' total mass flow', s.name + '.M = ' + fmtN(v)));
            break;
          case 'flow':
            if (streamOK(s.id, sp.comp, s.name, sp.id))
              addLin([[1, nv(s.id, sp.comp)]], -v, meta(s.name + ' ' + sp.comp + ' molar flow', s.name + '.' + sp.comp + ' = ' + fmtN(v)));
            break;
          case 'massFlow':
            if (streamOK(s.id, sp.comp, s.name, sp.id) && needMW(sp.comp, s.name, sp.id))
              addLin([[mw(sp.comp), nv(s.id, sp.comp)]], -v, meta(s.name + ' ' + sp.comp + ' mass flow', s.name + '.m.' + sp.comp + ' = ' + fmtN(v)));
            break;
          case 'x':
            if (v === 0 && nv(s.id, sp.comp) < 0) break;
            if (streamOK(s.id, sp.comp, s.name, sp.id))
              addLin([[1, nv(s.id, sp.comp)]].concat(totalTerms(s.id, -v)), 0, meta(s.name + ' mole fraction of ' + sp.comp, s.name + '.x.' + sp.comp + ' = ' + fmtN(v) + '   (' + s.name + '.' + sp.comp + ' = ' + fmtN(v) + '·' + s.name + '.N)'));
            break;
          case 'w':
            if (v === 0 && nv(s.id, sp.comp) < 0) break;
            if (streamOK(s.id, sp.comp, s.name, sp.id) && sc[s.id].every(function (c) { return needMW(c, s.name, sp.id); }))
              addLin([[mw(sp.comp), nv(s.id, sp.comp)]].concat(massTerms(s.id, -v)), 0, meta(s.name + ' mass fraction of ' + sp.comp, s.name + '.w.' + sp.comp + ' = ' + fmtN(v)));
            break;
          case 'ratio':
            if (streamOK(s.id, sp.a, s.name, sp.id) && streamOK(s.id, sp.b, s.name, sp.id))
              addLin([[1, nv(s.id, sp.a)], [-v, nv(s.id, sp.b)]], 0, meta(s.name + ' mole ratio ' + sp.a + '/' + sp.b, s.name + '.' + sp.a + ' = ' + fmtN(v) + '·' + s.name + '.' + sp.b));
            break;
          case 'massRatio':
            if (streamOK(s.id, sp.a, s.name, sp.id) && streamOK(s.id, sp.b, s.name, sp.id) && needMW(sp.a, s.name, sp.id) && needMW(sp.b, s.name, sp.id))
              addLin([[mw(sp.a), nv(s.id, sp.a)], [-v * mw(sp.b), nv(s.id, sp.b)]], 0, meta(s.name + ' mass ratio ' + sp.a + '/' + sp.b, s.name + '.m.' + sp.a + ' = ' + fmtN(v) + '·' + s.name + '.m.' + sp.b));
            break;
          case 'flowRatio':
          case 'massFlowRatio':
            var o = streamById[sp.other];
            if (!o) { sys.specErrors[sp.id] = 'Choose the other stream.'; break; }
            if (sp.kind === 'flowRatio')
              addLin(totalTerms(s.id, 1).concat(totalTerms(o.id, -v)), 0, meta(s.name + '/' + o.name + ' molar flow ratio', s.name + '.N = ' + fmtN(v) + '·' + o.name + '.N'));
            else if (sc[s.id].concat(sc[o.id]).every(function (c) { return needMW(c, s.name, sp.id); }))
              addLin(massTerms(s.id, 1).concat(massTerms(o.id, -v)), 0, meta(s.name + '/' + o.name + ' mass flow ratio', s.name + '.M = ' + fmtN(v) + '·' + o.name + '.M'));
            break;
        }
      });
    });

    /* ---- unit specs ---- */
    p.units.forEach(function (u) {
      var ins = topo.ins[u.id] || [], outs = topo.outs[u.id] || [];
      var ref = { type: 'unit', id: u.id };
      var rxs = unitReactions(u, rx);
      (u.specs || []).forEach(function (sp) {
        var v = num(sp.value);
        var base = { kind: 'spec', owner: u.id, ref: ref, specId: sp.id };
        var meta = function (label, text) { return Object.assign({}, base, { label: u.name + ': ' + label, text: text }); };
        if (!isFinite(v)) { sys.specErrors[sp.id] = 'Enter a number.'; return; }
        var def = FB.SPEC_KINDS[sp.kind];
        if (!def) return;
        if (def.fields.some(function (f) { return f.t !== 'num' && f.t !== 'pressure' && f.t !== 'basis' && !sp[f.k] && !(f.t === 'outlet' && outs.length === 1); })) {
          sys.specErrors[sp.id] = 'Fill in every field.'; return;
        }
        var inL = function (c) { return lab(ins, c); }, outL = function (c) { return lab(outs, c); };
        switch (sp.kind) {
          case 'conversion':
            addLin(inTerms(ins, sp.comp, 1 - v).concat(inTerms(outs, sp.comp, -1)), 0,
              meta('conversion of ' + sp.comp, '(' + inL(sp.comp) + ') − (' + outL(sp.comp) + ') = ' + fmtN(v) + ' · (' + inL(sp.comp) + ')'));
            break;
          case 'extent':
            var xi = sys.xiIdx[u.id] && sys.xiIdx[u.id][sp.reaction];
            if (xi === undefined) {
              sys.specErrors[sp.id] = method === 'atomic' ? 'Extents are not used in the atomic species method.' : 'That reaction is not ticked for this unit.';
              warn(u.name + ': extent spec ignored (' + sys.specErrors[sp.id] + ')', ref);
              break;
            }
            addLin([[1, xi]], -v, meta('extent of ' + (rx[sp.reaction] ? rx[sp.reaction].name : sp.reaction), sys.vars[xi].label + ' = ' + fmtN(v)));
            break;
          case 'yield':
            var P = sp.product, Rr = sp.reactant;
            var t = inTerms(outs, P, 1).concat(inTerms(ins, P, -1));
            if (sp.basis === 'consumed') t = t.concat(inTerms(ins, Rr, -v), inTerms(outs, Rr, v));
            else t = t.concat(inTerms(ins, Rr, -v));
            addLin(t, 0, meta('yield of ' + P + ' from ' + Rr,
              '(' + outL(P) + ') − (' + inL(P) + ') = ' + fmtN(v) + ' · ' + (sp.basis === 'consumed' ? '[(' + inL(Rr) + ') − (' + outL(Rr) + ')]' : '(' + inL(Rr) + ')')));
            break;
          case 'selectivity':
            var D = sp.desired, Un = sp.undesired;
            addLin(inTerms(outs, D, 1).concat(inTerms(ins, D, -1), inTerms(outs, Un, -v), inTerms(ins, Un, v)), 0,
              meta('selectivity ' + D + '/' + Un, '(' + outL(D) + ') − (' + inL(D) + ') = ' + fmtN(v) + ' · [(' + outL(Un) + ') − (' + inL(Un) + ')]'));
            break;
          case 'excessAir':
            var f = 1 + v / 100;
            var terms = inTerms(ins, 'O2', 1);
            var theo = [];
            unionComps(ins).forEach(function (c) {
              if (c === 'O2') return;
              var d = Math.max(0, FB.chem.o2Demand(info[c] && info[c].elements));
              if (d > 0) {
                ins.forEach(function (s) { var i = nv(s.id, c); if (i >= 0) { terms.push([-f * d, i]); theo.push([d, s.name + '.' + c]); } });
              }
            });
            if (!p.components.some(function (c) { return c.id === 'O2'; })) { sys.specErrors[sp.id] = 'Add O2 as a component.'; break; }
            if (!theo.length) { sys.specErrors[sp.id] = 'No fuel found in the inlet streams.'; break; }
            addLin(terms, 0, meta(fmtN(v) + '% excess air', 'O₂ fed (' + inL('O2') + ') = ' + fmtN(f) + ' × theoretical O₂ (' + sumLabels(theo) + ')'));
            break;
          case 'excessReactant':
            var r = rx[sp.reaction];
            if (!r || r.error) { sys.specErrors[sp.id] = 'Choose a valid reaction.'; break; }
            var nA = Math.abs(r.stoich[sp.comp] || 0), nL = Math.abs(r.stoich[sp.limiting] || 0);
            if (!nA || !nL) { sys.specErrors[sp.id] = 'Both species must appear in the reaction.'; break; }
            var k = (1 + v / 100) * nA / nL;
            addLin(inTerms(ins, sp.comp, 1).concat(inTerms(ins, sp.limiting, -k)), 0,
              meta(fmtN(v) + '% excess ' + sp.comp, inL(sp.comp) + ' = ' + fmtN(1 + v / 100) + ' × ' + fmtN(nA / nL) + ' × (' + inL(sp.limiting) + ')'));
            break;
          case 'equilibrium':
            var rr = rx[sp.reaction];
            var o = streamById[sp.stream] || (outs.length === 1 ? outs[0] : null);
            if (!rr || rr.error) { sys.specErrors[sp.id] = 'Choose a valid reaction.'; break; }
            if (!o) { sys.specErrors[sp.id] = 'Choose the outlet stream.'; break; }
            if (!(v > 0)) { sys.specErrors[sp.id] = 'Kp must be positive.'; break; }
            var Pp = Number(sp.pressure) > 0 ? Number(sp.pressure) : 1;
            var spc = Object.keys(rr.stoich);
            var missing = spc.filter(function (c) { return nv(o.id, c) < 0; });
            if (missing.length) { sys.specErrors[sp.id] = missing.join(', ') + ' not in ' + o.name + '.'; break; }
            var idxs = spc.map(function (c) { return nv(o.id, c); });
            var nus = spc.map(function (c) { return rr.stoich[c]; });
            var allIdx = sc[o.id].map(function (c) { return nv(o.id, c); });
            var dnu = nus.reduce(function (a, b) { return a + b; }, 0);
            var lnK = Math.log(v), lnP = Math.log(Pp);
            addNL(function (x) {
              var N = 0;
              for (var q = 0; q < allIdx.length; q++) N += x[allIdx[q]];
              var s = dnu * lnP - lnK;
              for (var j = 0; j < idxs.length; j++) s += nus[j] * Math.log(Math.max(x[idxs[j]] / N, 1e-300));
              return s;
            }, allIdx, Object.assign({}, base, {
              label: u.name + ': equilibrium of ' + rr.name,
              text: 'Π (y·P)^ν = ' + fmtN(v) + ' in ' + o.name + ', P = ' + fmtN(Pp) + ' atm'
            }));
            break;
          case 'splitFraction':
            var a = sys.alphaIdx[u.id] && sys.alphaIdx[u.id][sp.stream];
            if (a === undefined) { sys.specErrors[sp.id] = 'Choose one of this splitter\'s outlets.'; break; }
            addLin([[1, a]], -v, meta('split fraction to ' + streamById[sp.stream].name, 'α_' + streamById[sp.stream].name + ' = ' + fmtN(v)));
            break;
          case 'recovery':
            var oo = streamById[sp.stream] || (outs.length === 1 ? outs[0] : null);
            if (!oo || outs.indexOf(oo) < 0) { sys.specErrors[sp.id] = 'Choose an outlet of this unit.'; break; }
            if (nv(oo.id, sp.comp) < 0) { sys.specErrors[sp.id] = sp.comp + ' is not in ' + oo.name + '.'; break; }
            addLin([[1, nv(oo.id, sp.comp)]].concat(inTerms(ins, sp.comp, -v)), 0,
              meta('fraction of ' + sp.comp + ' to ' + oo.name, oo.name + '.' + sp.comp + ' = ' + fmtN(v) + ' · (' + inL(sp.comp) + ')'));
            break;
        }
      });
    });

    /* ---- process specs ---- */
    var feeds = p.streams.filter(function (s) { return unitById[s.from] && behaviorOf(unitById[s.from]) === 'feed'; });
    var prods = p.streams.filter(function (s) { return unitById[s.to] && behaviorOf(unitById[s.to]) === 'product'; });
    sys.feedStreams = feeds;
    sys.productStreams = prods;
    (p.processSpecs || []).forEach(function (sp) {
      var v = num(sp.value);
      var base = { kind: 'spec', owner: 'process', ref: { type: 'process' }, specId: sp.id };
      if (!isFinite(v)) { sys.specErrors[sp.id] = 'Enter a number.'; return; }
      if (sp.kind === 'overallConversion') {
        if (!sp.comp) { sys.specErrors[sp.id] = 'Choose a component.'; return; }
        addLin(inTerms(feeds, sp.comp, 1 - v).concat(inTerms(prods, sp.comp, -1)), 0, Object.assign({}, base, {
          label: 'Overall conversion of ' + sp.comp,
          text: '(' + lab(feeds, sp.comp) + ') − (' + lab(prods, sp.comp) + ') = ' + fmtN(v) + ' · (' + lab(feeds, sp.comp) + ')'
        }));
      } else if (sp.kind === 'overallYield') {
        if (!sp.product || !sp.reactant) { sys.specErrors[sp.id] = 'Choose both components.'; return; }
        addLin(inTerms(prods, sp.product, 1).concat(inTerms(feeds, sp.product, -1), inTerms(feeds, sp.reactant, -v)), 0, Object.assign({}, base, {
          label: 'Overall yield of ' + sp.product,
          text: '(' + lab(prods, sp.product) + ') − (' + lab(feeds, sp.product) + ') = ' + fmtN(v) + ' · (' + lab(feeds, sp.reactant) + ')'
        }));
      }
    });

    /* ---- custom equations ---- */
    function findStream(name) {
      return p.streams.find(function (s) { return s.name === name || s.id === name; }) ||
        p.streams.find(function (s) { return s.name.toLowerCase() === name.toLowerCase(); });
    }
    function findUnit(name) {
      return p.units.find(function (u) { return u.id === name || u.name === name || u.name.replace(/\s+/g, '') === name; }) ||
        p.units.find(function (u) { return u.id.toLowerCase() === name.toLowerCase() || u.name.replace(/\s+/g, '').toLowerCase() === name.toLowerCase(); });
    }
    function findCompId(name) {
      var c = p.components.find(function (x) { return x.id === name; }) || p.components.find(function (x) { return x.id.toLowerCase() === name.toLowerCase(); });
      return c ? c.id : null;
    }
    function resolveName(name) {
      var parts = name.split('.');
      var s = findStream(parts[0]);
      if (s) {
        var comps = sc[s.id];
        var allN = comps.map(function (c) { return nv(s.id, c); });
        var sumN = function (x) { var t = 0; for (var i = 0; i < allN.length; i++) t += x[allN[i]]; return t; };
        var mws = comps.map(mw);
        var sumM = function (x) { var t = 0; for (var i = 0; i < allN.length; i++) t += mws[i] * x[allN[i]]; return t; };
        var flow = function (cid, mass) {
          var i = nv(s.id, cid);
          if (i < 0) return { fn: function () { return 0; }, deps: [] };
          var m = mass ? mw(cid) : 1;
          return { fn: function (x) { return m * x[i]; }, deps: [i] };
        };
        if (parts.length === 2) {
          var q = parts[1];
          if (['N', 'n', 'F', 'total'].indexOf(q) >= 0) return { fn: sumN, deps: allN };
          if (['M', 'm', 'mass'].indexOf(q) >= 0) return { fn: sumM, deps: allN };
          var cid = findCompId(q);
          if (cid) return flow(cid, false);
          throw new Error('"' + q + '" is not a component (in ' + name + ')');
        }
        if (parts.length === 3) {
          var cid3 = findCompId(parts[2]);
          if (!cid3) throw new Error('"' + parts[2] + '" is not a component (in ' + name + ')');
          var kind = parts[1];
          if (kind === 'n') return flow(cid3, false);
          if (kind === 'm') return flow(cid3, true);
          var i3 = nv(s.id, cid3);
          if (kind === 'x' || kind === 'y') {
            if (i3 < 0) return { fn: function () { return 0; }, deps: [] };
            return { fn: function (x) { return x[i3] / sumN(x); }, deps: allN };
          }
          if (kind === 'w') {
            if (i3 < 0) return { fn: function () { return 0; }, deps: [] };
            var m3 = mw(cid3);
            return { fn: function (x) { return m3 * x[i3] / sumM(x); }, deps: allN };
          }
          throw new Error('Use n, m, x or w in ' + name);
        }
        throw new Error('Add what you mean after ' + parts[0] + ', e.g. ' + parts[0] + '.N');
      }
      var u = findUnit(parts[0]);
      if (u) {
        if (parts[1] === 'xi' || parts[1] === 'ξ') {
          var xm = sys.xiIdx[u.id] || {};
          var rid;
          if (parts[2]) {
            var r = (p.reactions || []).find(function (rr) { return rr.id === parts[2] || rr.name === parts[2]; });
            rid = r && r.id;
          } else if (Object.keys(xm).length === 1) rid = Object.keys(xm)[0];
          if (rid && xm[rid] !== undefined) { var xi = xm[rid]; return { fn: function (x) { return x[xi]; }, deps: [xi] }; }
          throw new Error('No extent ' + name + (method === 'atomic' ? ' (extents are not used in the atomic method)' : ''));
        }
        if (parts[1] === 'alpha' || parts[1] === 'α') {
          var am = sys.alphaIdx[u.id] || {};
          var so = parts[2] && findStream(parts[2]);
          if (so && am[so.id] !== undefined) { var ai = am[so.id]; return { fn: function (x) { return x[ai]; }, deps: [ai] }; }
          throw new Error('No split fraction ' + name);
        }
        throw new Error('After a unit name use .xi.<reaction> or .alpha.<stream>');
      }
      throw new Error('Unknown name "' + name + '"');
    }
    sys.resolveName = resolveName;
    (p.equations || []).forEach(function (e) {
      if (e.enabled === false || !e.text || !e.text.trim()) return;
      try {
        var ast = FB.expr.parse(e.text);
        var c = FB.expr.compile(ast, resolveName);
        if (!c.deps.length) throw new Error('No unknowns in this equation');
        addNL(c.fn, c.deps, { kind: 'custom', owner: 'process', ref: { type: 'equation', id: e.id }, label: 'Custom: ' + e.text, text: e.text, eqId: e.id });
      } catch (err) {
        sys.eqErrors[e.id] = err.message;
      }
    });

    return sys;
  }
  FB.buildSystem = buildSystem;

  /* ------------------------------------------------------------------ */
  /*  Linear algebra                                                     */
  /* ------------------------------------------------------------------ */
  function jacobian(sys, x) {
    var n = x.length;
    return sys.eqs.map(function (eq) {
      var row = new Float64Array(n);
      if (eq.lin) { eq.lin.forEach(function (v, k) { row[k] = v; }); return row; }
      eq.deps.forEach(function (j) {
        var xj = x[j];
        var h = 1e-7 * Math.max(1, Math.abs(xj));
        x[j] = xj + h; var fp = eq.f(x);
        x[j] = xj - h; var fm = eq.f(x);
        x[j] = xj;
        row[j] = (fp - fm) / (2 * h);
      });
      return row;
    });
  }

  /** Orthonormal basis of the (column-restricted, column-scaled) row space via modified Gram–Schmidt. */
  function rowBasis(rows, cols, scale) {
    var basis = [];
    var m = cols.length;
    if (!m) return basis;
    rows.forEach(function (row) {
      var v = new Float64Array(m), nrm = 0;
      for (var j = 0; j < m; j++) { v[j] = row[cols[j]] * (scale ? scale[cols[j]] : 1); nrm += v[j] * v[j]; }
      nrm = Math.sqrt(nrm);
      if (nrm < 1e-300) return;
      for (j = 0; j < m; j++) v[j] /= nrm;
      for (var pass = 0; pass < 2; pass++) {
        for (var b = 0; b < basis.length; b++) {
          var q = basis[b], d = 0;
          for (j = 0; j < m; j++) d += q[j] * v[j];
          if (d) for (j = 0; j < m; j++) v[j] -= d * q[j];
        }
      }
      var nn = 0;
      for (j = 0; j < m; j++) nn += v[j] * v[j];
      nn = Math.sqrt(nn);
      if (nn > 1e-9) { for (j = 0; j < m; j++) v[j] /= nn; basis.push(v); }
    });
    return basis;
  }

  /** Solve min ||J d + r||² + mu²||D d||² by Householder QR. */
  function lstsq(J, r, mu, D) {
    var m = J.length, n = D.length, M = m + n;
    var A = new Array(M), b = new Float64Array(M);
    for (var i = 0; i < m; i++) { A[i] = Float64Array.from(J[i]); b[i] = -r[i]; }
    for (i = 0; i < n; i++) { A[m + i] = new Float64Array(n); A[m + i][i] = mu * D[i]; }
    var diag = new Float64Array(n);
    for (var k = 0; k < n; k++) {
      var nrm = 0;
      for (i = k; i < M; i++) nrm += A[i][k] * A[i][k];
      nrm = Math.sqrt(nrm);
      if (nrm === 0) { diag[k] = 0; continue; }
      var alpha = A[k][k] > 0 ? -nrm : nrm;
      var v0 = A[k][k] - alpha;
      // v = [v0, A[k+1..][k]]
      var vn2 = v0 * v0;
      for (i = k + 1; i < M; i++) vn2 += A[i][k] * A[i][k];
      if (vn2 === 0) { diag[k] = A[k][k]; continue; }
      for (var j = k + 1; j < n; j++) {
        var s = v0 * A[k][j];
        for (i = k + 1; i < M; i++) if (A[i][k] !== 0) s += A[i][k] * A[i][j];
        var f = 2 * s / vn2;
        if (f !== 0) {
          A[k][j] -= f * v0;
          for (i = k + 1; i < M; i++) if (A[i][k] !== 0) A[i][j] -= f * A[i][k];
        }
      }
      var sb = v0 * b[k];
      for (i = k + 1; i < M; i++) if (A[i][k] !== 0) sb += A[i][k] * b[i];
      var fb = 2 * sb / vn2;
      b[k] -= fb * v0;
      for (i = k + 1; i < M; i++) if (A[i][k] !== 0) b[i] -= fb * A[i][k];
      diag[k] = alpha;
    }
    var x = new Float64Array(n);
    for (k = n - 1; k >= 0; k--) {
      var t = b[k];
      for (j = k + 1; j < n; j++) t -= A[k][j] * x[j];
      x[k] = Math.abs(diag[k]) > 1e-300 ? t / diag[k] : 0;
    }
    return x;
  }

  function evalF(sys, x) {
    var r = new Float64Array(sys.eqs.length);
    for (var i = 0; i < sys.eqs.length; i++) r[i] = sys.eqs[i].f(x);
    return r;
  }
  function sq(r) { var s = 0; for (var i = 0; i < r.length; i++) s += r[i] * r[i]; return s; }

  function scaledResiduals(r, J, x, S) {
    var out = new Float64Array(r.length);
    for (var i = 0; i < r.length; i++) {
      var s = 0, row = J[i];
      for (var j = 0; j < x.length; j++) if (row[j]) s += Math.abs(row[j]) * Math.max(Math.abs(x[j]), 1e-6 * S);
      out[i] = Math.abs(r[i]) / Math.max(s, 1e-30);
    }
    return out;
  }
  function maxOf(a) { var m = 0; for (var i = 0; i < a.length; i++) if (a[i] > m || a[i] !== a[i]) m = a[i] !== a[i] ? Infinity : a[i]; return m; }

  function levenbergMarquardt(sys, x0, S) {
    var x = Float64Array.from(x0);
    var r = evalF(sys, x), cost = sq(r);
    if (!isFinite(cost)) return { x: x, r: r, ok: false, scaled: Infinity };
    var mu = 1e-3, D = new Float64Array(x.length);
    var J = null, scaled = Infinity;
    for (var it = 0; it < 150; it++) {
      J = jacobian(sys, x);
      scaled = maxOf(scaledResiduals(r, J, x, S));
      if (scaled < 1e-11) break;
      for (var j = 0; j < x.length; j++) {
        var cn = 0;
        for (var i = 0; i < J.length; i++) cn += J[i][j] * J[i][j];
        D[j] = Math.max(D[j], Math.sqrt(cn), 1e-10);
      }
      var accepted = false;
      for (var inner = 0; inner < 40; inner++) {
        var dx = lstsq(J, r, mu, D);
        var xn = new Float64Array(x.length);
        for (j = 0; j < x.length; j++) xn[j] = x[j] + dx[j];
        var rn = evalF(sys, xn), cn2 = sq(rn);
        if (isFinite(cn2) && cn2 < cost) {
          var rel = (cost - cn2) / cost;
          x = xn; r = rn; cost = cn2;
          mu = Math.max(mu * 0.1, 1e-12);
          accepted = true;
          if (rel < 1e-14) inner = 99;
          break;
        }
        mu *= 10;
        if (mu > 1e14) break;
      }
      if (!accepted) break;
    }
    J = jacobian(sys, x);
    scaled = maxOf(scaledResiduals(r, J, x, S));
    return { x: x, r: r, J: J, ok: scaled < 1e-7, scaled: scaled, cost: cost };
  }

  function flowScale(p) {
    var vals = [];
    var info = FB.chem.compInfo(p);
    p.streams.forEach(function (s) {
      (s.specs || []).forEach(function (sp) {
        var v = Math.abs(Number(sp.value));
        if (!isFinite(v) || !v) return;
        if (sp.kind === 'total' || sp.kind === 'flow') vals.push(v);
        if (sp.kind === 'totalMass') vals.push(v / 30);
        if (sp.kind === 'massFlow') vals.push(v / ((info[sp.comp] && info[sp.comp].mw) || 30));
      });
    });
    return vals.length ? Math.max.apply(null, vals) : 100;
  }

  function initialGuess(sys, S, rand) {
    var x = new Float64Array(sys.vars.length);
    var outsCount = {};
    sys.vars.forEach(function (v, i) {
      var f = rand ? (0.3 + Math.random() * 2) : 1;
      if (v.kind === 'n') x[i] = S * 0.5 * f;
      else if (v.kind === 'xi') x[i] = S * 0.1 * f;
      else if (v.kind === 'alpha') {
        if (!outsCount[v.unit]) outsCount[v.unit] = Object.keys(sys.alphaIdx[v.unit]).length;
        x[i] = rand ? Math.random() : 1 / outsCount[v.unit];
      }
    });
    return x;
  }

  /* ------------------------------------------------------------------ */
  /*  Degree-of-freedom analysis                                        */
  /* ------------------------------------------------------------------ */
  function genericPoint(sys) {
    var x = new Float64Array(sys.vars.length);
    var seed = 12345;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    sys.vars.forEach(function (v, i) {
      if (v.kind === 'alpha') x[i] = 0.2 + 0.6 * rnd();
      else x[i] = 20 + 80 * rnd();
    });
    return x;
  }

  function analyze(sys) {
    var p = sys.p;
    var n = sys.vars.length;
    var xg = genericPoint(sys);
    var J = jacobian(sys, xg);
    var allCols = sys.vars.map(function (v, i) { return i; });
    var rank = rowBasis(J, allCols).length;
    var res = { nVars: n, nEqs: sys.eqs.length, rank: rank, dof: n - rank, redundant: sys.eqs.length - rank, units: [], order: [], stalled: [] };
    res.nBalances = sys.eqs.filter(function (e) { return e.kind === 'balance'; }).length;
    res.nRelations = sys.eqs.filter(function (e) { return e.kind === 'relation'; }).length;
    res.nSpecs = sys.eqs.filter(function (e) { return e.kind === 'spec' || e.kind === 'custom'; }).length;
    if (!n) return res;

    var candidates = [];
    p.units.forEach(function (u) {
      var b = behaviorOf(u);
      if (b === 'feed' || b === 'product') return;
      var streams = (sys.topo.ins[u.id] || []).concat(sys.topo.outs[u.id] || []);
      if (!streams.length) return;
      var local = new Set();
      streams.forEach(function (s) { Object.keys(sys.nIdx[s.id]).forEach(function (c) { local.add(sys.nIdx[s.id][c]); }); });
      Object.keys(sys.xiIdx[u.id] || {}).forEach(function (r) { local.add(sys.xiIdx[u.id][r]); });
      Object.keys(sys.alphaIdx[u.id] || {}).forEach(function (s) { local.add(sys.alphaIdx[u.id][s]); });
      candidates.push({ id: u.id, name: u.name, local: local, own: function (eq) { return eq.owner === u.id; } });
    });
    // overall-system pseudo unit
    var overall = buildOverall(sys);
    if (overall) candidates.push(overall);

    function eqsFor(c, known) {
      var list = [];
      sys.eqs.forEach(function (eq, i) {
        var inside = eq.deps.every(function (d) { return c.local.has(d) || (known && known.has(d)); });
        if (!inside) return;
        if (c.own(eq) || eq.kind === 'spec' || eq.kind === 'custom') list.push(i);
      });
      return list;
    }

    candidates.forEach(function (c) {
      var cols = Array.from(c.local);
      var eqIdx = eqsFor(c, null);
      var rowsAll = c.rows ? c.rows.concat(eqIdx.filter(function (i) { return !c.own(sys.eqs[i]); }).map(function (i) { return J[i]; }))
        : eqIdx.map(function (i) { return J[i]; });
      var balRows = c.rows ? c.rows : eqIdx.filter(function (i) { return c.own(sys.eqs[i]) && sys.eqs[i].kind !== 'spec'; }).map(function (i) { return J[i]; });
      var rAll = rowBasis(rowsAll, cols).length;
      var rBal = rowBasis(balRows, cols).length;
      var row = { id: c.id, name: c.name, unknowns: cols.length, balances: rBal, other: rAll - rBal, dof: cols.length - rAll, overall: !!c.isOverall };
      res.units.push(row);
    });

    // greedy solution order
    var known = new Set(), done = new Set();
    function stepInfo(c) {
      var unknown = Array.from(c.local).filter(function (v) { return !known.has(v); });
      if (!unknown.length) return { unknown: unknown, solvable: [] };
      var eqIdx2 = eqsFor(c, known);
      var rows = (c.rows || []).concat(eqIdx2.map(function (i) { return J[i]; }));
      var basis = rowBasis(rows, unknown);
      var solvable = unknown.filter(function (v, k) {
        var s = 0;
        for (var b = 0; b < basis.length; b++) s += basis[b][k] * basis[b][k];
        return s > 1 - 1e-6;
      });
      return { unknown: unknown, solvable: solvable };
    }
    for (var round = 0; round < 200; round++) {
      var progressed = false;
      // 1) a unit (or the overall process) whose remaining unknowns can all be found
      for (var ci = 0; ci < candidates.length && !progressed; ci++) {
        var c = candidates[ci];
        if (done.has(c.id)) continue;
        var st = stepInfo(c);
        if (!st.unknown.length) { done.add(c.id); continue; }
        if (st.solvable.length === st.unknown.length) {
          res.order.push({ id: c.id, name: c.name, solves: st.unknown.map(function (v) { return sys.vars[v].label; }), overall: !!c.isOverall, partial: false });
          st.unknown.forEach(function (v) { known.add(v); });
          done.add(c.id);
          progressed = true;
        }
      }
      // 2) otherwise, some balances at a unit that pin down part of its unknowns
      for (ci = 0; ci < candidates.length && !progressed; ci++) {
        c = candidates[ci];
        if (done.has(c.id)) continue;
        st = stepInfo(c);
        if (st.solvable.length) {
          res.order.push({ id: c.id, name: c.name, solves: st.solvable.map(function (v) { return sys.vars[v].label; }), overall: !!c.isOverall, partial: true });
          st.solvable.forEach(function (v) { known.add(v); });
          progressed = true;
        }
      }
      if (!progressed) break;
    }
    candidates.forEach(function (c) {
      if (done.has(c.id) || c.isOverall) return;
      var unknown = Array.from(c.local).filter(function (v) { return !known.has(v); });
      if (!unknown.length) return;
      var eqIdx3 = eqsFor(c, known);
      var r3 = rowBasis(eqIdx3.map(function (i) { return J[i]; }), unknown).length;
      res.stalled.push({ id: c.id, name: c.name, dof: unknown.length - r3, unknowns: unknown.length });
    });
    res.knownAfterOrder = known.size;
    return res;
  }

  /** Overall system balances (boundary = feeds + products), used only for analysis. */
  function buildOverall(sys) {
    var p = sys.p;
    var feeds = sys.feedStreams, prods = sys.productStreams;
    if (!feeds.length || !prods.length) return null;
    var boundary = feeds.concat(prods);
    var local = new Set();
    boundary.forEach(function (s) { Object.keys(sys.nIdx[s.id]).forEach(function (c) { local.add(sys.nIdx[s.id][c]); }); });
    var reactUnits = p.units.filter(function (u) { return behaviorOf(u) === 'react'; });
    var n = sys.vars.length;
    var rows = [];
    var info = sys.info;
    function nv(sid, c) { var m = sys.nIdx[sid]; return m && m[c] !== undefined ? m[c] : -1; }
    if (sys.method === 'atomic' && reactUnits.length) {
      var elems = [];
      p.components.forEach(function (c) {
        var els = info[c.id].elements || (function () { var o = {}; o['[' + c.id + ']'] = 1; return o; })();
        Object.keys(els).forEach(function (e) { if (elems.indexOf(e) < 0) elems.push(e); });
      });
      elems.forEach(function (e) {
        var row = new Float64Array(n), any = false;
        p.components.forEach(function (c) {
          var els = info[c.id].elements || (function () { var o = {}; o['[' + c.id + ']'] = 1; return o; })();
          var a = els[e] || 0;
          if (!a) return;
          feeds.forEach(function (s) { var i = nv(s.id, c.id); if (i >= 0) { row[i] += a; any = true; } });
          prods.forEach(function (s) { var i = nv(s.id, c.id); if (i >= 0) { row[i] -= a; any = true; } });
        });
        if (any) rows.push(row);
      });
    } else {
      reactUnits.forEach(function (u) { Object.keys(sys.xiIdx[u.id] || {}).forEach(function (r) { local.add(sys.xiIdx[u.id][r]); }); });
      p.components.forEach(function (c) {
        var row = new Float64Array(n), any = false;
        feeds.forEach(function (s) { var i = nv(s.id, c.id); if (i >= 0) { row[i] += 1; any = true; } });
        prods.forEach(function (s) { var i = nv(s.id, c.id); if (i >= 0) { row[i] -= 1; any = true; } });
        reactUnits.forEach(function (u) {
          Object.keys(sys.xiIdx[u.id] || {}).forEach(function (rid) {
            var nu = sys.rx[rid].stoich[c.id] || 0;
            if (nu) { row[sys.xiIdx[u.id][rid]] += nu; any = true; }
          });
        });
        if (any) rows.push(row);
      });
    }
    return { id: '__overall', name: 'Overall process', local: local, rows: rows, isOverall: true, own: function () { return false; } };
  }

  /* ------------------------------------------------------------------ */
  /*  Solve                                                              */
  /* ------------------------------------------------------------------ */
  function solve(p) {
    var sys = buildSystem(p);
    var an = analyze(sys);
    var out = { sys: sys, analysis: an, status: 'empty', values: null, determined: null };
    var n = sys.vars.length;
    if (!n) return out;
    if (!sys.eqs.length) { out.status = 'underspecified'; out.values = new Float64Array(n); out.determined = new Array(n).fill(false); return out; }
    var S = flowScale(p);
    var best = levenbergMarquardt(sys, initialGuess(sys, S, false), S);
    for (var attempt = 0; attempt < 6 && !best.ok; attempt++) {
      var trial = levenbergMarquardt(sys, initialGuess(sys, S, true), S);
      if (trial.scaled < best.scaled) best = trial;
    }
    var x = best.x;
    // determinacy at the solution
    var colScale = new Float64Array(n);
    sys.vars.forEach(function (v, i) { colScale[i] = v.kind === 'alpha' ? 1 : Math.max(Math.abs(x[i]), 1e-3 * S); });
    var J = best.J || jacobian(sys, x);
    var basis = rowBasis(J, sys.vars.map(function (v, i) { return i; }), colScale);
    var det = new Array(n);
    for (var j = 0; j < n; j++) {
      var s = 0;
      for (var b = 0; b < basis.length; b++) s += basis[b][j] * basis[b][j];
      det[j] = s > 1 - 1e-6;
    }
    for (j = 0; j < n; j++) if (Math.abs(x[j]) < 1e-10 * S) x[j] = 0;
    out.values = x;
    out.determined = det;
    out.rankAtSolution = basis.length;
    out.converged = best.ok;
    var scaled = scaledResiduals(best.r, J, x, S);
    out.residuals = sys.eqs.map(function (eq, i) { return { eq: eq, r: best.r[i], scaled: scaled[i] }; });
    var nDet = det.filter(Boolean).length;
    if (!best.ok) out.status = 'inconsistent';
    else if (nDet === n) out.status = 'solved';
    else out.status = 'underspecified';
    out.nUndetermined = n - nDet;
    out.missing = n - basis.length;
    // only extents undetermined?
    out.onlyExtentsUndetermined = out.status === 'underspecified' && sys.vars.every(function (v, i) { return det[i] || v.kind === 'xi'; });
    out.negatives = [];
    sys.vars.forEach(function (v, i) {
      if (det[i] && v.kind === 'n' && x[i] < -1e-7 * S) out.negatives.push(v.label);
    });
    out.scale = S;
    return out;
  }
  FB.solve = solve;
  FB.analyzeOnly = function (p) { var sys = buildSystem(p); return { sys: sys, analysis: analyze(sys) }; };

  /** Per-stream table from a solve result */
  FB.streamResults = function (res) {
    var sys = res.sys, p = sys.p;
    var out = {};
    p.streams.forEach(function (s) {
      var comps = sys.streamComps[s.id];
      if (!comps) return; // stream added after this result was computed
      var row = { comps: {}, N: 0, M: 0, allDet: true, massOK: true };
      comps.forEach(function (c) {
        var i = sys.nIdx[s.id][c];
        var v = res.values && i < res.values.length ? res.values[i] : NaN;
        var d = res.determined ? res.determined[i] : false;
        row.comps[c] = { n: v, det: d, mw: sys.info[c] ? sys.info[c].mw : 0 };
        if (!d) row.allDet = false;
        row.N += v;
        var m = sys.info[c] ? sys.info[c].mw : 0;
        if (!(m > 0)) row.massOK = false;
        row.M += v * m;
      });
      comps.forEach(function (c) {
        var e = row.comps[c];
        e.m = e.n * e.mw;
        e.x = row.N ? e.n / row.N : 0;
        e.w = row.M ? e.m / row.M : 0;
      });
      out[s.id] = row;
    });
    return out;
  };
})(window.FB);
