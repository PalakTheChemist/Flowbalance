/* FlowBalance — chemistry helpers: formula parsing, molar mass, reaction parsing, balancing, combustion */
(function (FB) {
  'use strict';
  var AW = FB.ATOMIC_WEIGHTS;

  function addInto(out, g, mult) {
    Object.keys(g).forEach(function (k) { out[k] = (out[k] || 0) + g[k] * mult; });
  }

  function parseSeq(s) {
    var i = 0;
    function num() {
      var m = /^\d+(\.\d+)?/.exec(s.slice(i));
      if (m) { i += m[0].length; return parseFloat(m[0]); }
      return 1;
    }
    function group() {
      var out = {};
      while (i < s.length) {
        var ch = s[i];
        if (ch === '(' || ch === '[') {
          i++;
          var g = group();
          if (s[i] !== ')' && s[i] !== ']') throw new Error('Missing closing bracket');
          i++;
          addInto(out, g, num());
        } else if (ch === ')' || ch === ']') {
          break;
        } else if (/[A-Z]/.test(ch)) {
          var el = s[i];
          if (i + 1 < s.length && /[a-z]/.test(s[i + 1]) && AW[s[i] + s[i + 1]] !== undefined) el = s[i] + s[i + 1];
          if (AW[el] === undefined) throw new Error('Unknown element "' + el + '"');
          i += el.length;
          out[el] = (out[el] || 0) + num();
        } else {
          throw new Error('Unexpected "' + ch + '" in formula');
        }
      }
      return out;
    }
    var r = group();
    if (i < s.length) throw new Error('Unbalanced brackets');
    return r;
  }

  /** Parse a chemical formula like "Ca(OH)2" or "CuSO4·5H2O" into {element: count}. Throws on error. */
  function parseFormula(f) {
    if (!f || !String(f).trim()) throw new Error('Empty formula');
    var s = String(f).replace(/\((s|l|g|aq|cr)\)/gi, '').replace(/\s+/g, '');
    var parts = s.split(/[·•*]/);
    var total = {};
    parts.forEach(function (part) {
      if (!part) return;
      var m = /^(\d+(?:\.\d+)?)(.*)$/.exec(part);
      var mult = 1;
      if (m && m[2]) { mult = parseFloat(m[1]); part = m[2]; }
      addInto(total, parseSeq(part), mult);
    });
    if (!Object.keys(total).length) throw new Error('Empty formula');
    return total;
  }

  function molarMass(els) {
    var m = 0;
    Object.keys(els).forEach(function (e) { m += AW[e] * els[e]; });
    return m;
  }

  function tryFormula(f) {
    try { return parseFormula(f); } catch (e) { return null; }
  }

  /** Component info map: id -> {id, name, mw, elements|null} */
  function compInfo(p) {
    var map = {};
    (p.components || []).forEach(function (c) {
      var els = c.formula ? tryFormula(c.formula) : null;
      var mw = Number(c.mw);
      if (!(mw > 0)) mw = els ? molarMass(els) : 0;
      map[c.id] = { id: c.id, name: c.name || c.id, formula: c.formula || '', mw: mw, elements: els };
    });
    return map;
  }

  function parseCoef(str) {
    if (str === undefined || str === '') return 1;
    if (str.indexOf('/') >= 0) {
      var a = str.split('/');
      return parseFloat(a[0]) / parseFloat(a[1]);
    }
    return parseFloat(str);
  }

  function findComp(token, p) {
    var comps = p.components || [];
    var c = comps.find(function (x) { return x.id === token; });
    if (c) return c.id;
    var norm = token.replace(/\((s|l|g|aq|cr)\)/gi, '');
    c = comps.find(function (x) { return x.id === norm; });
    if (c) return c.id;
    c = comps.find(function (x) { return x.formula && x.formula.replace(/\s+/g, '') === norm; });
    if (c) return c.id;
    c = comps.find(function (x) { return x.id.toLowerCase() === norm.toLowerCase() || (x.name || '').toLowerCase() === norm.toLowerCase(); });
    if (c) return c.id;
    // formula equivalence by element counts
    var els = tryFormula(norm);
    if (els) {
      var info = compInfo(p);
      var key = JSON.stringify(sortObj(els));
      var hit = comps.find(function (x) { return info[x.id].elements && JSON.stringify(sortObj(info[x.id].elements)) === key; });
      if (hit) return hit.id;
    }
    return null;
  }

  function sortObj(o) {
    var r = {};
    Object.keys(o).sort().forEach(function (k) { r[k] = o[k]; });
    return r;
  }

  /** Parse "CH4 + 2 O2 -> CO2 + 2 H2O". Returns {stoich, reactants, products, error} */
  function parseReaction(text, p) {
    var res = { stoich: {}, reactants: [], products: [], error: null };
    if (!text || !text.trim()) { res.error = 'Type an equation, e.g. CH4 + 2 O2 -> CO2 + 2 H2O'; return res; }
    var sides = text.split(/<=>|<->|⇌|⟶|->|→|=>|=/);
    if (sides.length !== 2) { res.error = 'Put "->" between reactants and products'; return res; }
    try {
      [0, 1].forEach(function (si) {
        var terms = sides[si].split('+');
        terms.forEach(function (raw) {
          var t = raw.trim();
          if (!t) throw new Error('Missing species next to "+"');
          var m = /^(\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?|\.\d+)?\s*\*?\s*([A-Za-z(\[][^\s]*)$/.exec(t);
          if (!m) throw new Error('Cannot read "' + t + '"');
          var coef = parseCoef(m[1]);
          if (!(coef > 0)) throw new Error('Bad coefficient in "' + t + '"');
          var id = findComp(m[2], p);
          if (!id) throw new Error('"' + m[2] + '" is not in your component list');
          var sign = si === 0 ? -1 : 1;
          res.stoich[id] = (res.stoich[id] || 0) + sign * coef;
          (si === 0 ? res.reactants : res.products).push(id);
        });
      });
    } catch (e) {
      res.error = e.message;
      res.stoich = {};
      return res;
    }
    Object.keys(res.stoich).forEach(function (k) { if (Math.abs(res.stoich[k]) < 1e-12) delete res.stoich[k]; });
    if (!Object.keys(res.stoich).length) res.error = 'Reaction has no net change';
    return res;
  }

  /** Element imbalance of a stoichiometry. Returns {checkable, balanced, diff:{el:val}} */
  function checkBalance(stoich, info) {
    var diff = {};
    var checkable = true;
    Object.keys(stoich).forEach(function (id) {
      var c = info[id];
      if (!c || !c.elements) { checkable = false; return; }
      Object.keys(c.elements).forEach(function (e) { diff[e] = (diff[e] || 0) + stoich[id] * c.elements[e]; });
    });
    var bad = {};
    Object.keys(diff).forEach(function (e) { if (Math.abs(diff[e]) > 1e-9) bad[e] = diff[e]; });
    return { checkable: checkable, balanced: checkable && !Object.keys(bad).length, diff: bad };
  }

  /** Find smallest positive integer coefficients. Returns {coefs: {id: n}} or {error} */
  function balance(reactants, products, info) {
    var species = reactants.concat(products);
    var uniq = species.filter(function (s, i) { return species.indexOf(s) === i; });
    if (uniq.length !== species.length) return { error: 'A species appears twice' };
    var els = [];
    for (var s = 0; s < species.length; s++) {
      var c = info[species[s]];
      if (!c || !c.elements) return { error: species[s] + ' has no formula, so it cannot be auto-balanced' };
      Object.keys(c.elements).forEach(function (e) { if (els.indexOf(e) < 0) els.push(e); });
    }
    var n = species.length;
    var A = els.map(function (e) {
      return species.map(function (sp, j) { var v = info[sp].elements[e] || 0; return j < reactants.length ? -v : v; });
    });
    // RREF
    var rows = A.length, piv = [], r = 0;
    for (var col = 0; col < n && r < rows; col++) {
      var best = r;
      for (var i = r; i < rows; i++) if (Math.abs(A[i][col]) > Math.abs(A[best][col])) best = i;
      if (Math.abs(A[best][col]) < 1e-10) continue;
      var tmp = A[r]; A[r] = A[best]; A[best] = tmp;
      var pv = A[r][col];
      for (var j = 0; j < n; j++) A[r][j] /= pv;
      for (i = 0; i < rows; i++) if (i !== r) {
        var f = A[i][col];
        if (f) for (j = 0; j < n; j++) A[i][j] -= f * A[r][j];
      }
      piv.push(col); r++;
    }
    var free = [];
    for (col = 0; col < n; col++) if (piv.indexOf(col) < 0) free.push(col);
    if (free.length === 0) return { error: 'These species cannot be balanced together' };
    if (free.length > 1) return { error: 'More than one balanced form exists; enter coefficients yourself' };
    var v = new Array(n).fill(0);
    v[free[0]] = 1;
    piv.forEach(function (pc, ri) { v[pc] = -A[ri][free[0]]; });
    var allPos = v.every(function (x) { return x > 1e-12; });
    if (!allPos) {
      var allNeg = v.every(function (x) { return x < -1e-12; });
      if (!allNeg) return { error: 'No balanced form with all species on the sides given' };
      v = v.map(function (x) { return -x; });
    }
    var mn = Math.min.apply(null, v);
    v = v.map(function (x) { return x / mn; });
    for (var mult = 1; mult <= 120; mult++) {
      if (v.every(function (x) { return Math.abs(x * mult - Math.round(x * mult)) < 1e-6; })) {
        var out = {};
        species.forEach(function (sp, k) { out[sp] = Math.round(v[k] * mult); });
        return { coefs: out };
      }
    }
    var out2 = {};
    species.forEach(function (sp, k) { out2[sp] = +v[k].toFixed(4); });
    return { coefs: out2 };
  }

  /** O2 required for complete combustion of one mole of a species (C→CO2, H→H2O, S→SO2). */
  function o2Demand(els) {
    if (!els) return 0;
    var d = (els.C || 0) + (els.H || 0) / 4 + (els.S || 0) - (els.O || 0) / 2;
    return d;
  }

  function isFuel(id, info) {
    var c = info[id];
    if (!c || !c.elements || id === 'O2') return false;
    var els = c.elements;
    var other = Object.keys(els).some(function (e) { return ['C', 'H', 'S', 'O', 'N'].indexOf(e) < 0; });
    if (other) return false;
    return o2Demand(els) > 1e-9 && ((els.C || 0) + (els.H || 0) + (els.S || 0)) > 0;
  }

  /** Build a combustion reaction string for fuel `id`. partial=true burns carbon to CO. */
  function combustionEquation(id, info, partial) {
    var els = info[id].elements;
    var c = els.C || 0, h = els.H || 0, s = els.S || 0, o = els.O || 0, n = els.N || 0;
    var o2 = (partial ? c / 2 : c) + h / 4 + s - o / 2;
    if (o2 <= 1e-9) return null;
    var prods = [];
    var needs = [];
    if (c) { prods.push(fmtCoef(c) + (partial ? 'CO' : 'CO2')); needs.push(partial ? 'CO' : 'CO2'); }
    if (h) { prods.push(fmtCoef(h / 2) + 'H2O'); needs.push('H2O'); }
    if (s) { prods.push(fmtCoef(s) + 'SO2'); needs.push('SO2'); }
    if (n) { prods.push(fmtCoef(n / 2) + 'N2'); needs.push('N2'); }
    return { equation: id + ' + ' + fmtCoef(o2) + 'O2 -> ' + prods.join(' + '), needs: needs.concat(['O2']) };
  }

  function fmtCoef(v) {
    if (Math.abs(v - 1) < 1e-12) return '';
    var r = Math.round(v * 1e6) / 1e6;
    return String(r) + ' ';
  }

  function stoichToString(stoich, info) {
    var l = [], r = [];
    Object.keys(stoich).forEach(function (id) {
      var v = stoich[id];
      var t = (Math.abs(Math.abs(v) - 1) < 1e-12 ? '' : (Math.round(Math.abs(v) * 1e6) / 1e6) + ' ') + id;
      (v < 0 ? l : r).push(t);
    });
    return l.join(' + ') + ' → ' + r.join(' + ');
  }

  /** "C2H6" -> "C<sub>2</sub>H<sub>6</sub>" (escape first) */
  function formulaHTML(s) {
    return FB.esc(s).replace(/([A-Za-z)\]])(\d+(?:\.\d+)?)/g, '$1<sub>$2</sub>');
  }

  FB.chem = {
    parseFormula: parseFormula, molarMass: molarMass, tryFormula: tryFormula, compInfo: compInfo,
    parseReaction: parseReaction, checkBalance: checkBalance, balance: balance, o2Demand: o2Demand,
    isFuel: isFuel, combustionEquation: combustionEquation, stoichToString: stoichToString,
    formulaHTML: formulaHTML, findComp: findComp
  };

  FB.esc = function (s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
})(window.FB);
