/* FlowBalance — SVG flowchart editor */
(function (FB) {
  'use strict';
  var C = FB.canvas = {};
  var svg, wrap, gRoot, gStreams, gNodes, gTemp;
  var view = { x: 40, y: 40, k: 1 };
  C.view = view;
  C.connectMode = false;
  var pendingFrom = null;
  var drag = null;
  var pointers = new Map();
  var lastTopo = null;

  function T(u) { return FB.UNIT_TYPES[u.type] || FB.UNIT_TYPES.custom; }
  function P() { return FB.app.project(); }

  /* ---------------- icons ---------------- */
  function capsule(w, h) { var r = Math.min(w, h) / 2; return '<rect class="ic" x="' + (-w / 2) + '" y="' + (-h / 2) + '" width="' + w + '" height="' + h + '" rx="' + r + '"/>'; }
  function vessel(w, h) { return '<rect class="ic" x="' + (-w / 2) + '" y="' + (-h / 2) + '" width="' + w + '" height="' + h + '" rx="' + (w / 2.6) + '"/>'; }
  function box(w, h, r) { return '<rect class="ic" x="' + (-w / 2) + '" y="' + (-h / 2) + '" width="' + w + '" height="' + h + '" rx="' + (r || 3) + '"/>'; }
  function circ(w) { return '<circle class="ic" r="' + (w / 2) + '"/>'; }
  function agitator(h) { return '<path class="ln" d="M0,' + (-h / 2 - 7) + ' V' + (h / 6) + ' M-11,' + (h / 6 - 4) + ' L0,' + (h / 6) + ' L11,' + (h / 6 - 4) + '"/><rect class="ic-dark" x="-5" y="' + (-h / 2 - 12) + '" width="10" height="6" rx="1"/>'; }
  function flame(s) { s = s || 1; return '<path class="flame" transform="scale(' + s + ')" d="M0,13 C-11,9 -10,-1 -3,-13 C-2,-5 4,-5 5,-11 C13,-1 12,9 0,13 Z"/><path class="flame-in" transform="scale(' + s + ')" d="M0,11 C-5,8 -4,3 0,-2 C3,3 5,7 0,11 Z"/>'; }
  function zig(x1, x2, y, amp, n) {
    var d = 'M' + x1 + ',' + y, step = (x2 - x1) / n;
    for (var i = 1; i <= n; i++) d += ' L' + (x1 + step * (i - 0.5)) + ',' + (y + (i % 2 ? -amp : amp)) + ' L' + (x1 + step * i) + ',' + y;
    return d;
  }
  var ICONS = {
    feed: function (w, h) { return '<path class="ic tag" d="M' + (-w / 2) + ',' + (-h / 2) + ' H' + (w / 2 - 12) + ' L' + (w / 2) + ',0 L' + (w / 2 - 12) + ',' + (h / 2) + ' H' + (-w / 2) + ' Z"/>'; },
    product: function (w, h) { return '<path class="ic tag" d="M' + (-w / 2) + ',' + (-h / 2) + ' H' + (w / 2 - 12) + ' L' + (w / 2) + ',0 L' + (w / 2 - 12) + ',' + (h / 2) + ' H' + (-w / 2) + ' L' + (-w / 2 + 10) + ',0 Z"/>'; },
    mixer: function (w) { return circ(w) + '<path class="ln" d="M-12,-9 L2,0 L-12,9 M-12,0 H11"/><path class="ln" d="M7,-4 L11,0 L7,4"/>'; },
    splitter: function (w) { return circ(w) + '<path class="ln" d="M-12,0 H-2 L11,-9 M-2,0 L11,9 M-2,0 H11"/>'; },
    reactor: function (w, h) { return vessel(w, h) + agitator(h); },
    cstr: function (w, h) { return vessel(w, h) + '<rect class="ln dash" x="' + (-w / 2 + 5) + '" y="' + (-h / 2 + 12) + '" width="' + (w - 10) + '" height="' + (h - 24) + '" rx="6"/>' + agitator(h); },
    pfr: function (w, h) {
      var d = '';
      for (var x = -w / 2 + 16; x < w / 2 - 10; x += 10) d += 'M' + x + ',' + (h / 2 - 6) + ' L' + (x + 8) + ',' + (-h / 2 + 6) + ' ';
      return capsule(w, h) + '<path class="ln thin" d="' + d + '"/>';
    },
    packedbed: function (w, h) {
      var dots = '';
      for (var y = -h / 2 + 22; y < h / 2 - 18; y += 9) for (var x = -w / 2 + 11; x < w / 2 - 6; x += 9) dots += '<circle class="dot" cx="' + (x + ((y / 9) % 2 ? 0 : 4)) + '" cy="' + y + '" r="2.2"/>';
      return capsule(w, h) + '<path class="ln thin" d="M' + (-w / 2) + ',' + (-h / 2 + 16) + ' H' + (w / 2) + ' M' + (-w / 2) + ',' + (h / 2 - 14) + ' H' + (w / 2) + '"/>' + dots;
    },
    fermenter: function (w, h) { return vessel(w, h) + agitator(h) + '<circle class="ln thin" cx="-12" cy="' + (h / 4) + '" r="3"/><circle class="ln thin" cx="13" cy="' + (h / 5) + '" r="2.5"/><circle class="ln thin" cx="-7" cy="' + (h / 3 + 4) + '" r="2"/><circle class="ln thin" cx="9" cy="' + (h / 3 + 3) + '" r="3"/>'; },
    combustor: function (w, h) { return box(w, h, 6) + flame(1.2); },
    furnace: function (w, h) { return '<rect class="ic" x="-8" y="' + (-h / 2 - 2) + '" width="16" height="16"/>' + '<rect class="ic" x="' + (-w / 2) + '" y="' + (-h / 2 + 12) + '" width="' + w + '" height="' + (h - 12) + '" rx="4"/>' + '<g transform="translate(0,' + (h / 2 - 22) + ')">' + flame(1) + '</g>'; },
    boiler: function (w, h) { return '<rect class="ic" x="' + (-w / 2 + 6) + '" y="' + (-h / 2) + '" width="' + (w - 12) + '" height="20" rx="10"/>' + '<rect class="ic" x="' + (-w / 2) + '" y="' + (-h / 2 + 22) + '" width="' + w + '" height="' + (h - 22) + '" rx="4"/>' + '<g transform="translate(0,' + (h / 2 - 20) + ')">' + flame(0.9) + '</g>'; },
    separator: function (w, h) { return box(w, h, 5) + '<path class="ln dash" d="M' + (-w / 2 + 6) + ',0 H' + (w / 2 - 6) + '"/><path class="ln thin" d="M-6,-12 L0,-6 L6,-12 M-6,12 L0,6 L6,12"/>'; },
    column: function (w, h) {
      var d = '';
      var i = 0;
      for (var y = -h / 2 + 18; y < h / 2 - 14; y += 10, i++) d += i % 2 ? 'M' + (-w / 2 + 8) + ',' + y + ' H' + (w / 2) + ' ' : 'M' + (-w / 2) + ',' + y + ' H' + (w / 2 - 8) + ' ';
      return capsule(w, h) + '<path class="ln thin" d="' + d + '"/>';
    },
    flash: function (w, h) { return capsule(w, h) + '<path class="ln" d="M' + (-w / 2) + ',' + (h / 8) + ' q' + (w / 8) + ',-4 ' + (w / 4) + ',0 t' + (w / 4) + ',0 t' + (w / 4) + ',0 t' + (w / 4) + ',0"/><path class="ln thin dash" d="M' + (-w / 2 + 6) + ',' + (-h / 2 + 16) + ' H' + (w / 2 - 6) + '"/>'; },
    packed: function (w, h) {
      var y1 = -h / 2 + 20, y2 = h / 2 - 20;
      return capsule(w, h) + '<path class="ln thin" d="M' + (-w / 2) + ',' + y1 + ' H' + (w / 2) + ' M' + (-w / 2) + ',' + y2 + ' H' + (w / 2) + ' M' + (-w / 2) + ',' + y1 + ' L' + (w / 2) + ',' + y2 + ' M' + (w / 2) + ',' + y1 + ' L' + (-w / 2) + ',' + y2 + '"/>';
    },
    scrubber: function (w, h) {
      var y1 = -h / 2 + 26, y2 = h / 2 - 18;
      return capsule(w, h) + '<path class="ln thin" d="M-10,' + (-h / 2 + 14) + ' H10 M-6,' + (-h / 2 + 14) + ' l-4,6 M0,' + (-h / 2 + 14) + ' v7 M6,' + (-h / 2 + 14) + ' l4,6 M' + (-w / 2) + ',' + y1 + ' H' + (w / 2) + ' M' + (-w / 2) + ',' + y2 + ' H' + (w / 2) + ' M' + (-w / 2) + ',' + y1 + ' L' + (w / 2) + ',' + y2 + ' M' + (w / 2) + ',' + y1 + ' L' + (-w / 2) + ',' + y2 + '"/>';
    },
    extractor: function (w, h) {
      var d = '';
      for (var y = -h / 2 + 20; y < h / 2 - 14; y += 12) d += 'M' + (-w / 2 + 7) + ',' + y + ' H' + (w / 2 - 7) + ' ';
      return capsule(w, h) + '<path class="ln" d="M0,' + (-h / 2 + 10) + ' V' + (h / 2 - 10) + '"/><path class="ln thin" d="' + d + '"/>';
    },
    decanter: function (w, h) { return capsule(w, h) + '<path class="ln dash" d="M' + (-w / 2 + 10) + ',4 H' + (w / 2 - 10) + '"/><path class="ln" d="M' + (w / 4) + ',' + (h / 2) + ' V-2"/>'; },
    evaporator: function (w, h) { return vessel(w, h) + '<path class="ln hot" d="' + zig(-w / 2 + 6, w / 2 - 6, h / 4, 6, 5) + '"/><path class="ln thin" d="M-6,' + (-h / 2 + 18) + ' q3,-5 0,-10 M6,' + (-h / 2 + 18) + ' q3,-5 0,-10"/>'; },
    crystallizer: function (w, h) { return vessel(w, h) + agitator(h) + '<path class="dot" d="M-14,' + (h / 4) + ' l4,-5 l4,5 l-4,5 z M8,' + (h / 4 + 2) + ' l4,-5 l4,5 l-4,5 z M-4,' + (h / 3 + 6) + ' l3,-4 l3,4 l-3,4 z"/>'; },
    dryer: function (w, h) { return '<g transform="rotate(-6)">' + capsule(w, h - 8) + '<path class="ln thin" d="M' + (-w / 2 + 16) + ',' + (-h / 2 + 4) + ' V' + (h / 2 - 4) + ' M' + (w / 2 - 16) + ',' + (-h / 2 + 4) + ' V' + (h / 2 - 4) + '"/><circle class="dot" cx="-10" cy="4" r="2"/><circle class="dot" cx="0" cy="-3" r="2"/><circle class="dot" cx="10" cy="5" r="2"/></g>'; },
    filter: function (w, h) { return box(w, h, 3) + '<path class="ln dash" d="M' + (-w / 2) + ',2 H' + (w / 2) + '"/><path class="dot" d="M' + (-w / 2 + 8) + ',2 h' + (w - 16) + ' l-6,8 h' + (-(w - 28)) + ' z"/>'; },
    centrifuge: function (w) { return circ(w) + '<circle class="ln thin" r="' + (w / 2 - 9) + '"/><path class="ln" d="M-6,-12 A13,13 0 0 1 12,2"/><path class="ln" d="M12,2 l-6,-1 M12,2 l2,-6"/>'; },
    cyclone: function (w, h) { var t = -h / 2 + h * 0.36; return '<path class="ic" d="M' + (-w / 2) + ',' + (-h / 2) + ' H' + (w / 2) + ' V' + t + ' L6,' + (h / 2) + ' H-6 L' + (-w / 2) + ',' + t + ' Z"/><path class="ln thin" d="M-8,' + (-h / 2) + ' V' + (-h / 2 + 18) + ' H8 V' + (-h / 2) + '"/>'; },
    membrane: function (w, h) { return box(w, h, 4) + '<path class="ln dash" d="M' + (-w / 2) + ',' + (h / 2) + ' L' + (w / 2) + ',' + (-h / 2) + '"/>'; },
    adsorber: function (w, h) {
      var dots = '';
      for (var y = -h / 2 + 22; y < h / 2 - 18; y += 8) for (var x = -w / 2 + 10; x < w / 2 - 6; x += 8) dots += '<circle class="dot" cx="' + x + '" cy="' + y + '" r="1.8"/>';
      return capsule(w, h) + dots;
    },
    humidifier: function (w, h) { return capsule(w, h) + '<path class="dot" d="M-8,-10 q4,6 0,9 q-4,-3 0,-9 Z M6,4 q4,6 0,9 q-4,-3 0,-9 Z M-4,16 q4,6 0,9 q-4,-3 0,-9 Z"/>'; },
    condenser: function (w) { return circ(w) + '<path class="ln cold" d="' + zig(-w / 2, w / 2, 0, 7, 4) + '"/>'; },
    heater: function (w) { return circ(w) + '<path class="ln hot" d="M-14,12 L-6,4 L2,10 L12,-10"/><path class="ln hot" d="M12,-10 l-7,1 M12,-10 l0,7"/>'; },
    cooler: function (w) { return circ(w) + '<path class="ln cold" d="M14,-12 L6,-4 L-2,-10 L-12,10"/><path class="ln cold" d="M-12,10 l7,-1 M-12,10 l0,-7"/>'; },
    heatx: function (w) { return circ(w) + '<path class="ln" d="' + zig(-w / 2, w / 2, 0, 9, 3) + '"/>'; },
    pump: function (w) { return circ(w) + '<path class="ln" d="M-8,-12 L14,0 L-8,12"/><path class="ln" d="M' + (-w / 2 + 4) + ',' + (w / 2 + 4) + ' H' + (w / 2 - 4) + '"/>'; },
    compressor: function (w, h) { return '<path class="ic" d="M' + (-w / 2) + ',' + (-h / 2) + ' L' + (w / 2) + ',' + (-h / 4) + ' V' + (h / 4) + ' L' + (-w / 2) + ',' + (h / 2) + ' Z"/>'; },
    turbine: function (w, h) { return '<path class="ic" d="M' + (-w / 2) + ',' + (-h / 4) + ' L' + (w / 2) + ',' + (-h / 2) + ' V' + (h / 2) + ' L' + (-w / 2) + ',' + (h / 4) + ' Z"/>'; },
    valve: function (w, h) { return '<path class="ic" d="M' + (-w / 2) + ',' + (-h / 2) + ' L' + (w / 2) + ',' + (h / 2) + ' V' + (-h / 2) + ' L' + (-w / 2) + ',' + (h / 2) + ' Z"/><path class="ln" d="M0,0 V' + (-h / 2 - 8) + ' M-7,' + (-h / 2 - 8) + ' H7"/>'; },
    custom: function (w, h) { return box(w, h, 10) + '<path class="ln thin dash" d="M' + (-w / 2 + 7) + ',' + (-h / 2 + 7) + ' H' + (w / 2 - 7) + ' V' + (h / 2 - 7) + ' H' + (-w / 2 + 7) + ' Z"/>'; }
  };
  C.iconSVG = function (typeKey, scaleTo) {
    var t = FB.UNIT_TYPES[typeKey] || FB.UNIT_TYPES.custom;
    var fn = ICONS[t.icon] || ICONS.custom;
    var pad = 14;
    var vb = (-t.w / 2 - pad) + ' ' + (-t.h / 2 - pad - 6) + ' ' + (t.w + 2 * pad) + ' ' + (t.h + 2 * pad + 6);
    return '<svg class="unit-icon" viewBox="' + vb + '" width="' + (scaleTo || 40) + '" height="' + (scaleTo || 40) + '" aria-hidden="true">' + fn(t.w, t.h) + '</svg>';
  };

  /* ---------------- geometry ---------------- */
  function spread(i, k, h) {
    if (k <= 1) return 0;
    var gap = Math.min(16, (h - 8) / (k - 1));
    return (i - (k - 1) / 2) * gap;
  }
  function roundedPath(pts, r) {
    var d = 'M' + pts[0][0] + ',' + pts[0][1];
    for (var i = 1; i < pts.length - 1; i++) {
      var p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
      var l1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      var rr = Math.min(r, l1 / 2, l2 / 2);
      if (rr < 0.5) { d += ' L' + p1[0] + ',' + p1[1]; continue; }
      var a = [p1[0] + (p0[0] - p1[0]) * rr / l1, p1[1] + (p0[1] - p1[1]) * rr / l1];
      var b = [p1[0] + (p2[0] - p1[0]) * rr / l2, p1[1] + (p2[1] - p1[1]) * rr / l2];
      d += ' L' + a[0] + ',' + a[1] + ' Q' + p1[0] + ',' + p1[1] + ' ' + b[0] + ',' + b[1];
    }
    var last = pts[pts.length - 1];
    return d + ' L' + last[0] + ',' + last[1];
  }
  /* obstacle boxes for every unit (label underneath included) */
  function unitBoxes(units) {
    var list = [];
    Object.keys(units).forEach(function (id) {
      var u = units[id], t = T(u), b = FB.behaviorOf(u);
      var lab = b === 'feed' || b === 'product' ? 0 : 20;
      list.push({ id: id, x1: u.x - t.w / 2 - 8, x2: u.x + t.w / 2 + 8, y1: u.y - t.h / 2 - 8, y2: u.y + t.h / 2 + 8 + lab });
    });
    return list;
  }
  function segHitsBox(p, q, bx) {
    if (p[1] === q[1]) { // horizontal
      var xa = Math.min(p[0], q[0]), xb = Math.max(p[0], q[0]);
      return p[1] > bx.y1 && p[1] < bx.y2 && xb > bx.x1 && xa < bx.x2;
    }
    var ya = Math.min(p[1], q[1]), yb = Math.max(p[1], q[1]);
    return p[0] > bx.x1 && p[0] < bx.x2 && yb > bx.y1 && ya < bx.y2;
  }
  function pathClear(pts, obs) {
    for (var i = 0; i < pts.length - 1; i++) for (var k = 0; k < obs.length; k++) if (segHitsBox(pts[i], pts[i + 1], obs[k])) return false;
    return true;
  }
  /** Move a horizontal lane up (dir -1) or down (dir +1) until it clears every box spanning [xa, xb]. */
  function findLane(xa, xb, start, dir, obs) {
    var lane = start, lo = Math.min(xa, xb), hi = Math.max(xa, xb);
    for (var guard = 0; guard < 40; guard++) {
      var hit = null;
      for (var k = 0; k < obs.length; k++) {
        var b = obs[k];
        if (b.x2 > lo && b.x1 < hi && lane > b.y1 - 12 && lane < b.y2 + 12) { hit = b; break; }
      }
      if (!hit) return lane;
      lane = dir > 0 ? hit.y2 + 16 : hit.y1 - 16;
    }
    return lane;
  }
  function labelCandidates(pts) {
    var segs = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var p = pts[i], q = pts[i + 1];
      var horiz = p[1] === q[1];
      var len = horiz ? Math.abs(q[0] - p[0]) : Math.abs(q[1] - p[1]);
      segs.push({ p: p, q: q, horiz: horiz, len: len + (horiz ? 0 : -30) });
    }
    segs.sort(function (a, b) { return b.len - a.len; });
    var out = [];
    [0.5, 0.3, 0.7, 0.15, 0.85].forEach(function (f) {
      segs.forEach(function (sg) {
        if (sg.len < 20 && out.length) return;
        out.push({ x: sg.p[0] + (sg.q[0] - sg.p[0]) * f, y: sg.p[1] + (sg.q[1] - sg.p[1]) * f });
      });
    });
    return out;
  }
  function streamGeom(s, units, topo, lanes, boxes) {
    var a = units[s.from], b = units[s.to];
    if (!a || !b) return null;
    var ta = T(a), tb = T(b);
    var outs = topo.outs[a.id], ins = topo.ins[b.id];
    var x1 = a.x + ta.w / 2 + 12, y1 = a.y + spread(outs.indexOf(s), outs.length, ta.h);
    var x2 = b.x - tb.w / 2 - 11, y2 = b.y + spread(ins.indexOf(s), ins.length, tb.h);
    var others = boxes.filter(function (bx) { return bx.id !== a.id && bx.id !== b.id; });
    var pts = null;
    if (x2 - x1 > 34) {
      // forward: straight or one jog, unless that would cross another unit
      var jog = (outs.indexOf(s) - (outs.length - 1) / 2) * 6;
      var tries = Math.abs(y2 - y1) < 1 ? [null] : [(x1 + x2) / 2 + jog, x2 - 22, x1 + 22];
      for (var t = 0; t < tries.length && !pts; t++) {
        var cand = tries[t] === null ? [[x1, y1], [x2, y2]] : [[x1, y1], [Math.round(tries[t]), y1], [Math.round(tries[t]), y2], [x2, y2]];
        if (pathClear(cand, others)) pts = cand;
      }
      if (!pts) {
        // bypass: run in a lane above (preferred) or below the units it skips
        var k = lanes.fwd++;
        var ox = x1 + 16 + k * 6, ix = x2 - 16 - k * 6;
        var up = findLane(ox, ix, Math.min(y1, y2), -1, others) - k * 14;
        var down = findLane(ox, ix, Math.max(y1, y2), 1, others) + k * 14;
        var lane = (Math.min(y1, y2) - up) <= (down - Math.max(y1, y2)) + 10 ? up : down;
        pts = [[x1, y1], [ox, y1], [ox, lane], [ix, lane], [ix, y2], [x2, y2]];
      }
    } else {
      // backward (recycle): drop below everything it passes under, then return
      var kb = lanes.back++;
      var ox2 = x1 + 18 + kb * 6, ix2 = x2 - 18 - kb * 6;
      var start = Math.max(a.y + ta.h / 2, b.y + tb.h / 2) + 34 + kb * 16;
      var below = findLane(ix2, ox2, start, 1, boxes);
      pts = [[x1, y1], [ox2, y1], [ox2, below], [ix2, below], [ix2, y2], [x2, y2]];
    }
    return { d: roundedPath(pts, 9), cands: labelCandidates(pts) };
  }

  /* ---------------- render ---------------- */
  C.init = function (svgEl, wrapEl) {
    svg = svgEl; wrap = wrapEl;
    svg.innerHTML =
      '<defs>' +
      '<marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker>' +
      '<marker id="arr-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="arrowhead sel"/></marker>' +
      '</defs><g id="fb-root"><g class="streams"></g><g class="nodes"></g><g class="temp"></g></g>';
    gRoot = svg.querySelector('#fb-root');
    gStreams = svg.querySelector('.streams');
    gNodes = svg.querySelector('.nodes');
    gTemp = svg.querySelector('.temp');
    bindEvents();
    applyView();
  };

  function applyView() {
    gRoot.setAttribute('transform', 'translate(' + view.x + ',' + view.y + ') scale(' + view.k + ')');
    var g = 24 * view.k, G = 120 * view.k;
    wrap.style.backgroundSize = G + 'px ' + G + 'px, ' + G + 'px ' + G + 'px, ' + g + 'px ' + g + 'px, ' + g + 'px ' + g + 'px';
    wrap.style.backgroundPosition = view.x + 'px ' + view.y + 'px';
  }

  function fmtShort(v) {
    if (!isFinite(v)) return '';
    var a = Math.abs(v);
    if (a === 0) return '0';
    if (a >= 1e5 || a < 1e-3) return v.toExponential(2);
    return String(+v.toPrecision(4));
  }

  C.render = function () {
    if (!svg) return;
    var p = P();
    var units = {};
    p.units.forEach(function (u) { units[u.id] = u; });
    var topo = FB.topology(p);
    lastTopo = topo;
    var sel = FB.app.sel;
    var res = FB.app.result;
    var sr = res && res.values ? FB.streamResults(res) : null;
    var an = res && res.analysis;
    var dofBy = {};
    if (an) an.units.forEach(function (r) { dofBy[r.id] = r.dof; });

    // streams
    var html = '';
    var lanes = { fwd: 0, back: 0 };
    var boxes = unitBoxes(units);
    var placed = boxes.slice();
    var rectHit = function (r) { return placed.some(function (b) { return r.x1 < b.x2 && r.x2 > b.x1 && r.y1 < b.y2 && r.y2 > b.y1; }); };
    p.streams.forEach(function (s) {
      var a = units[s.from], b = units[s.to];
      if (!a || !b) return;
      var g = streamGeom(s, units, topo, lanes, boxes);
      if (!g) return;
      var isSel = sel && sel.type === 'stream' && sel.id === s.id;
      var val = '';
      if (sr && sr[s.id]) {
        var row = sr[s.id];
        if (row.allDet) val = fmtShort(FB.app.displayBasis() === 'mass' && row.massOK ? row.M : row.N);
        else val = '?';
      }
      var given = (s.specs || []).length > 0;
      var label = FB.esc(s.name);
      var wlab = Math.max(26, (s.name.length + (val ? val.length + 1 : 0)) * 6.6 + 14);
      // first label spot that does not sit on a unit or another label
      var pos = g.cands[0];
      for (var c = 0; c < g.cands.length; c++) {
        var q = g.cands[c];
        if (!rectHit({ x1: q.x - wlab / 2 - 3, x2: q.x + wlab / 2 + 3, y1: q.y - 12, y2: q.y + 12 })) { pos = q; break; }
      }
      placed.push({ x1: pos.x - wlab / 2, x2: pos.x + wlab / 2, y1: pos.y - 10, y2: pos.y + 10 });
      html += '<g class="stream' + (isSel ? ' selected' : '') + '" data-stream="' + s.id + '">' +
        '<path class="hit" d="' + g.d + '"/>' +
        '<path class="pipe" d="' + g.d + '" marker-end="url(#' + (isSel ? 'arr-sel' : 'arr') + ')"/>' +
        '<g class="slabel' + (given ? ' given' : '') + '" transform="translate(' + pos.x + ',' + pos.y + ')">' +
        '<rect x="' + (-wlab / 2) + '" y="-10" width="' + wlab + '" height="20" rx="10"/>' +
        '<text y="4" text-anchor="middle"><tspan class="sname">' + label + '</tspan>' + (val ? '<tspan class="sval' + (val === '?' ? ' unk' : '') + '" dx="5">' + FB.esc(val) + '</tspan>' : '') + '</text>' +
        '</g></g>';
    });
    gStreams.innerHTML = html;

    // nodes
    html = '';
    p.units.forEach(function (u) {
      var t = T(u);
      var b = FB.behaviorOf(u);
      var isSel = sel && sel.type === 'unit' && sel.id === u.id;
      var isPending = pendingFrom === u.id;
      var fn = ICONS[t.icon] || ICONS.custom;
      var inner = fn(t.w, t.h);
      var ports = '';
      if (b !== 'feed') ports += '<g class="port in" data-port="in" data-node="' + u.id + '"><circle class="port-hit" cx="' + (-t.w / 2 - 6) + '" r="12"/><circle class="port-dot" cx="' + (-t.w / 2 - 6) + '" r="4"/></g>';
      if (b !== 'product') ports += '<g class="port out" data-port="out" data-node="' + u.id + '"><circle class="port-hit" cx="' + (t.w / 2 + 7) + '" r="12"/><circle class="port-dot" cx="' + (t.w / 2 + 7) + '" r="4.5"/></g>';
      var label = b === 'feed' || b === 'product'
        ? '<text class="tag-label" x="' + (b === 'product' ? 3 : -4) + '" y="4" text-anchor="middle">' + FB.esc(trunc(u.name, 13)) + '</text>'
        : '<text class="nlabel" y="' + (t.h / 2 + 15) + '" text-anchor="middle">' + FB.esc(u.name) + '</text>';
      var badge = '';
      if (dofBy[u.id] !== undefined && FB.app.showDOF()) {
        var d = dofBy[u.id];
        badge = '<g class="dof ' + (d === 0 ? 'zero' : d > 0 ? 'pos' : 'neg') + '" transform="translate(' + (t.w / 2 + 2) + ',' + (-t.h / 2 - 2) + ')"><title>Degrees of freedom at this unit</title><circle r="9"/><text y="3.5" text-anchor="middle">' + d + '</text></g>';
      }
      var selBox = isSel || isPending ? '<rect class="selbox" x="' + (-t.w / 2 - 8) + '" y="' + (-t.h / 2 - 8) + '" width="' + (t.w + 16) + '" height="' + (t.h + 16) + '" rx="8"/>' : '';
      html += '<g class="node b-' + b + (isSel ? ' selected' : '') + (isPending ? ' pending' : '') + '" data-node="' + u.id + '" transform="translate(' + u.x + ',' + u.y + ')">' +
        selBox + '<g class="body">' + inner + '</g>' + label + badge + ports + '</g>';
    });
    gNodes.innerHTML = html;
    var empty = document.getElementById('canvasEmpty');
    if (empty) empty.hidden = p.units.length > 0;
  };
  function trunc(s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  /* ---------------- coordinates ---------------- */
  function toWorld(clientX, clientY) {
    var r = svg.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
  }
  function zoomAt(cx, cy, factor) {
    var r = svg.getBoundingClientRect();
    var px = cx - r.left, py = cy - r.top;
    var k2 = Math.min(3, Math.max(0.25, view.k * factor));
    view.x = px - (px - view.x) * (k2 / view.k);
    view.y = py - (py - view.y) * (k2 / view.k);
    view.k = k2;
    applyView();
  }
  C.zoom = function (f) { var r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
  C.fit = function () {
    var p = P();
    if (!p.units.length) { view.x = 40; view.y = 40; view.k = 1; applyView(); return; }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    p.units.forEach(function (u) {
      var t = T(u);
      minX = Math.min(minX, u.x - t.w / 2 - 30); maxX = Math.max(maxX, u.x + t.w / 2 + 30);
      minY = Math.min(minY, u.y - t.h / 2 - 30); maxY = Math.max(maxY, u.y + t.h / 2 + 70);
    });
    var r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var k = Math.min(1.4, Math.max(0.3, Math.min(r.width / (maxX - minX), r.height / (maxY - minY)) * 0.92));
    view.k = k;
    view.x = r.width / 2 - k * (minX + maxX) / 2;
    view.y = r.height / 2 - k * (minY + maxY) / 2;
    applyView();
  };
  C.centerWorld = function () {
    var r = svg.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  };


  /* ---------------- automatic layout ---------------- */
  C.tidy = function () {
    var p = P();
    if (!p.units.length) return;
    var topo = FB.topology(p);
    var byId = {};
    p.units.forEach(function (u) { byId[u.id] = u; });
    // 1) find recycle (back) edges with a depth-first search from the feeds
    var state = {}, back = {}, order = [];
    function dfs(id) {
      state[id] = 1;
      order.push(id);
      topo.outs[id].forEach(function (s) {
        if (!byId[s.to]) return;
        if (state[s.to] === 1) back[s.id] = true;
        else if (!state[s.to]) dfs(s.to);
      });
      state[id] = 2;
    }
    p.units.filter(function (u) { return FB.behaviorOf(u) === 'feed'; }).forEach(function (u) { if (!state[u.id]) dfs(u.id); });
    p.units.filter(function (u) { return !topo.ins[u.id].length; }).forEach(function (u) { if (!state[u.id]) dfs(u.id); });
    p.units.forEach(function (u) { if (!state[u.id]) dfs(u.id); });
    var fwd = p.streams.filter(function (s) { return !back[s.id] && byId[s.from] && byId[s.to]; });
    // 2) layer = longest forward path from a source
    var layer = {};
    p.units.forEach(function (u) { layer[u.id] = 0; });
    for (var it = 0; it < p.units.length + 1; it++) {
      var changed = false;
      fwd.forEach(function (s) { if (layer[s.to] < layer[s.from] + 1) { layer[s.to] = layer[s.from] + 1; changed = true; } });
      if (!changed) break;
    }
    // pull feeds next to the unit they feed
    p.units.forEach(function (u) {
      if (FB.behaviorOf(u) !== 'feed') return;
      var targets = topo.outs[u.id].map(function (s) { return layer[s.to]; });
      if (targets.length) layer[u.id] = Math.max(0, Math.min.apply(null, targets) - 1);
    });
    // 3) order units inside each layer by the position of what feeds them
    var nL = 0;
    p.units.forEach(function (u) { nL = Math.max(nL, layer[u.id] + 1); });
    var layers = [];
    for (var l = 0; l < nL; l++) layers.push([]);
    order.forEach(function (id) { layers[layer[id]].push(id); });
    var posIn = {};
    function index() { layers.forEach(function (L) { L.forEach(function (id, i) { posIn[id] = i - (L.length - 1) / 2; }); }); }
    index();
    for (var sweep = 0; sweep < 4; sweep++) {
      for (l = 1; l < nL; l++) {
        var key = {};
        layers[l].forEach(function (id) {
          var preds = fwd.filter(function (s) { return s.to === id; });
          if (!preds.length) { key[id] = posIn[id]; return; }
          var sum = 0;
          preds.forEach(function (s) {
            var outs = topo.outs[s.from];
            sum += posIn[s.from] + (outs.indexOf(s) - (outs.length - 1) / 2) * 0.3;
          });
          key[id] = sum / preds.length;
        });
        layers[l].sort(function (a, b) { return key[a] - key[b]; });
      }
      // feeds follow the unit they feed
      for (l = 0; l < nL - 1; l++) {
        layers[l].sort(function (a, b) {
          var ka = topo.outs[a].length ? posIn[topo.outs[a][0].to] : posIn[a];
          var kb = topo.outs[b].length ? posIn[topo.outs[b][0].to] : posIn[b];
          return ka - kb;
        });
      }
      index();
    }
    // 4) coordinates
    FB.app.commit(function () {
      var x = 80;
      layers.forEach(function (L, li) {
        var maxW = 0, maxH = 0;
        L.forEach(function (id) { var t = T(byId[id]); maxW = Math.max(maxW, t.w); maxH = Math.max(maxH, t.h); });
        if (li > 0) {
          var prevW = 0;
          layers[li - 1].forEach(function (id) { prevW = Math.max(prevW, T(byId[id]).w); });
          x += prevW / 2 + maxW / 2 + 110;
        }
        var gap = Math.max(110, maxH + 70);
        L.forEach(function (id, i) {
          byId[id].x = Math.round(x / 10) * 10;
          byId[id].y = Math.round((200 + (i - (L.length - 1) / 2) * gap) / 10) * 10;
        });
      });
    }, { keepInspector: true, noSolve: true });
    setTimeout(C.fit, 20);
  };

  C.setConnectMode = function (on) {
    C.connectMode = on;
    pendingFrom = null;
    wrap.classList.toggle('connect-mode', on);
    FB.ui.updateCanvasHint();
    C.render();
  };

  function unitOf(id) { return P().units.find(function (u) { return u.id === id; }); }

  /* ---------------- events ---------------- */
  function bindEvents() {
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      zoomAt(e.clientX, e.clientY, f);
    }, { passive: false });
    svg.addEventListener('dblclick', function (e) {
      var node = e.target.closest('[data-node]');
      if (node && !e.target.closest('[data-port]')) FB.ui.focusInspectorName();
    });
  }

  function onDown(e) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      drag = { type: 'pinch', d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2 };
      gTemp.innerHTML = '';
      return;
    }
    var t = e.target;
    var port = t.closest('[data-port]');
    var node = t.closest('[data-node]');
    var sl = t.closest('[data-stream]');
    var w = toWorld(e.clientX, e.clientY);
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (port && !C.connectMode) {
      var u = unitOf(port.getAttribute('data-node'));
      var tt = T(u);
      var dir = port.getAttribute('data-port');
      drag = { type: 'link', from: u.id, dir: dir, sx: dir === 'out' ? u.x + tt.w / 2 + 7 : u.x - tt.w / 2 - 6, sy: u.y, moved: false, cx: e.clientX, cy: e.clientY };
      e.preventDefault();
      return;
    }
    if (node) {
      var u2 = unitOf(node.getAttribute('data-node'));
      drag = { type: 'node', id: u2.id, dx: w.x - u2.x, dy: w.y - u2.y, moved: false, cx: e.clientX, cy: e.clientY, before: JSON.stringify(P()) };
      e.preventDefault();
      return;
    }
    if (sl) {
      drag = { type: 'stream', id: sl.getAttribute('data-stream') };
      return;
    }
    drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
  }

  function onMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag) return;
    if (drag.type === 'pinch') {
      if (pointers.size < 2) return;
      var pts = Array.from(pointers.values());
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      var cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
      view.x += cx - drag.cx; view.y += cy - drag.cy;
      zoomAt(cx, cy, d / drag.d);
      drag.d = d; drag.cx = cx; drag.cy = cy;
      return;
    }
    var w = toWorld(e.clientX, e.clientY);
    if (drag.type === 'node') {
      if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 4) return;
      drag.moved = true;
      var u = unitOf(drag.id);
      u.x = Math.round((w.x - drag.dx) / 10) * 10;
      u.y = Math.round((w.y - drag.dy) / 10) * 10;
      C.render();
    } else if (drag.type === 'link') {
      if (Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) > 4) drag.moved = true;
      var x1 = drag.sx, y1 = drag.sy, x2 = w.x, y2 = w.y;
      if (drag.dir === 'in') { var tx = x1, ty = y1; x1 = x2; y1 = y2; x2 = tx; y2 = ty; }
      var dx = Math.max(30, Math.abs(x2 - x1) / 2);
      gTemp.innerHTML = '<path class="pipe temp" d="M' + x1 + ',' + y1 + ' C' + (x1 + dx) + ',' + y1 + ' ' + (x2 - dx) + ',' + y2 + ' ' + x2 + ',' + y2 + '" marker-end="url(#arr-sel)"/>';
      var over = document.elementFromPoint(e.clientX, e.clientY);
      var target = over && over.closest && over.closest('[data-node]');
      svg.querySelectorAll('.node.drop').forEach(function (n) { n.classList.remove('drop'); });
      if (target && target.getAttribute('data-node') !== drag.from) target.classList.add('drop');
    } else if (drag.type === 'pan') {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) drag.moved = true;
      view.x = drag.vx + (e.clientX - drag.sx);
      view.y = drag.vy + (e.clientY - drag.sy);
      applyView();
    }
  }

  function onUp(e) {
    pointers.delete(e.pointerId);
    if (!drag) return;
    var d = drag;
    if (d.type === 'pinch') { if (pointers.size === 0) drag = null; return; }
    drag = null;
    if (d.type === 'node') {
      if (d.moved) {
        FB.app.pushUndo(d.before);
        FB.app.save();
        FB.app.afterChange({ keepInspector: true, noSolve: true });
      } else if (C.connectMode) {
        connectTap(d.id);
      } else {
        FB.app.select({ type: 'unit', id: d.id });
      }
    } else if (d.type === 'link') {
      gTemp.innerHTML = '';
      svg.querySelectorAll('.node.drop').forEach(function (n) { n.classList.remove('drop'); });
      var over = document.elementFromPoint(e.clientX, e.clientY);
      var target = over && over.closest && over.closest('[data-node]');
      var tid = target && target.getAttribute('data-node');
      if (tid && tid !== d.from) {
        if (d.dir === 'out') FB.app.addStream(d.from, tid); else FB.app.addStream(tid, d.from);
      } else if (!tid && d.moved) {
        var w = toWorld(e.clientX, e.clientY);
        FB.app.addTerminalAndStream(d.from, d.dir, Math.round(w.x / 10) * 10, Math.round(w.y / 10) * 10);
      } else if (!d.moved) {
        FB.app.select({ type: 'unit', id: d.from });
      }
    } else if (d.type === 'stream') {
      FB.app.select({ type: 'stream', id: d.id });
    } else if (d.type === 'pan') {
      if (!d.moved) {
        if (C.connectMode && pendingFrom) { pendingFrom = null; C.render(); FB.ui.updateCanvasHint(); }
        else FB.app.select(null);
      }
    }
  }

  function connectTap(id) {
    if (!pendingFrom) {
      var u = unitOf(id);
      if (FB.behaviorOf(u) === 'product') { FB.ui.toast('A product has no outlet. Tap the unit the stream starts from.'); return; }
      pendingFrom = id;
      C.render();
      FB.ui.updateCanvasHint('Now tap the unit the stream goes to.');
    } else if (pendingFrom === id) {
      pendingFrom = null; C.render(); FB.ui.updateCanvasHint();
    } else {
      var from = pendingFrom;
      pendingFrom = null;
      FB.app.addStream(from, id);
      FB.ui.updateCanvasHint();
    }
  }
  C.pendingFrom = function () { return pendingFrom; };
})(window.FB);
