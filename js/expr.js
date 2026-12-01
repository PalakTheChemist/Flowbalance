/* FlowBalance — small expression parser for custom equations */
(function (FB) {
  'use strict';

  var FUNCS = {
    ln: Math.log, log: Math.log, log10: Math.log10, exp: Math.exp, sqrt: Math.sqrt, abs: Math.abs,
    min: Math.min, max: Math.max, pow: Math.pow, sin: Math.sin, cos: Math.cos
  };

  function tokenize(src) {
    var toks = [], i = 0;
    while (i < src.length) {
      var ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      var m;
      var rest = src.slice(i);
      if ((m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest))) {
        var v = parseFloat(m[0]);
        i += m[0].length;
        if (src[i] === '%') { v /= 100; i++; }
        toks.push({ t: 'num', v: v });
        continue;
      }
      if ((m = /^[A-Za-z_Ͱ-Ͽ][A-Za-z0-9_Ͱ-Ͽ]*(\.[A-Za-z0-9_Ͱ-Ͽ]+)*/.exec(rest))) {
        toks.push({ t: 'id', v: m[0] });
        i += m[0].length;
        continue;
      }
      if ('+-*/^(),='.indexOf(ch) >= 0) { toks.push({ t: ch }); i++; continue; }
      if (ch === '·' || ch === '×') { toks.push({ t: '*' }); i++; continue; }
      if (ch === '−') { toks.push({ t: '-' }); i++; continue; }
      throw new Error('Unexpected character "' + ch + '"');
    }
    return toks;
  }

  function parse(src) {
    var toks = tokenize(src), p = 0;
    function peek() { return toks[p] ? toks[p].t : null; }
    function eat(t) { if (peek() !== t) throw new Error('Expected "' + t + '"'); return toks[p++]; }
    function expr() {
      var a = term();
      while (peek() === '+' || peek() === '-') { var op = toks[p++].t; a = { t: 'bin', op: op, a: a, b: term() }; }
      return a;
    }
    function term() {
      var a = unary();
      for (;;) {
        if (peek() === '*' || peek() === '/') { var op = toks[p++].t; a = { t: 'bin', op: op, a: a, b: unary() }; }
        else if (peek() === 'id' || peek() === '(') { a = { t: 'bin', op: '*', a: a, b: power() }; } // implicit: 2 S1.N
        else break;
      }
      return a;
    }
    function unary() {
      if (peek() === '-') { p++; return { t: 'neg', a: unary() }; }
      if (peek() === '+') { p++; return unary(); }
      return power();
    }
    function power() {
      var a = primary();
      if (peek() === '^') { p++; return { t: 'bin', op: '^', a: a, b: unary() }; }
      return a;
    }
    function primary() {
      var tk = toks[p];
      if (!tk) throw new Error('Equation ends too early');
      if (tk.t === 'num') { p++; return { t: 'num', v: tk.v }; }
      if (tk.t === 'id') {
        p++;
        if (peek() === '(' && FUNCS[tk.v.toLowerCase()]) {
          p++;
          var args = [];
          if (peek() !== ')') { args.push(expr()); while (peek() === ',') { p++; args.push(expr()); } }
          eat(')');
          return { t: 'call', fn: tk.v.toLowerCase(), args: args };
        }
        return { t: 'var', name: tk.v };
      }
      if (tk.t === '(') { p++; var e = expr(); eat(')'); return e; }
      throw new Error('Unexpected "' + tk.t + '"');
    }
    var eqIdx = toks.findIndex(function (t) { return t.t === '='; });
    var ast;
    if (eqIdx >= 0) {
      if (toks.slice(eqIdx + 1).some(function (t) { return t.t === '='; })) throw new Error('Use only one "="');
      var all = toks;
      toks = all.slice(0, eqIdx); p = 0;
      if (!toks.length) throw new Error('Nothing on the left of "="');
      var lhs = expr();
      if (p < toks.length) throw new Error('Could not read the left side');
      toks = all.slice(eqIdx + 1); p = 0;
      if (!toks.length) throw new Error('Nothing on the right of "="');
      var rhs = expr();
      if (p < toks.length) throw new Error('Could not read the right side');
      ast = { t: 'bin', op: '-', a: lhs, b: rhs };
    } else {
      ast = expr();
      if (p < toks.length) throw new Error('Could not read the expression');
    }
    return ast;
  }

  function names(ast, out) {
    out = out || [];
    if (!ast) return out;
    if (ast.t === 'var' && out.indexOf(ast.name) < 0) out.push(ast.name);
    if (ast.a) names(ast.a, out);
    if (ast.b) names(ast.b, out);
    if (ast.args) ast.args.forEach(function (a) { names(a, out); });
    return out;
  }

  /** compile(ast, resolve) where resolve(name) -> {fn(x), deps[]}. Returns {fn, deps} */
  function compile(ast, resolve) {
    var deps = [];
    function addDeps(d) { d.forEach(function (i) { if (deps.indexOf(i) < 0) deps.push(i); }); }
    function c(n) {
      switch (n.t) {
        case 'num': var v = n.v; return function () { return v; };
        case 'var': var r = resolve(n.name); addDeps(r.deps); return r.fn;
        case 'neg': var fa = c(n.a); return function (x) { return -fa(x); };
        case 'call':
          var f = FUNCS[n.fn], as = n.args.map(c);
          return function (x) { return f.apply(null, as.map(function (g) { return g(x); })); };
        case 'bin':
          var A = c(n.a), B = c(n.b);
          switch (n.op) {
            case '+': return function (x) { return A(x) + B(x); };
            case '-': return function (x) { return A(x) - B(x); };
            case '*': return function (x) { return A(x) * B(x); };
            case '/': return function (x) { return A(x) / B(x); };
            case '^': return function (x) { return Math.pow(A(x), B(x)); };
          }
      }
      throw new Error('Bad expression');
    }
    var fn = c(ast);
    return { fn: fn, deps: deps };
  }

  FB.expr = { parse: parse, compile: compile, names: names, tokenize: tokenize };
})(window.FB);
