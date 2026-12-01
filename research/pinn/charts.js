/* ------------------------------------------------------------------ *
 *  D3 charts for the physics-informed-neural-network page.
 *  Every figure the matplotlib version rendered as a PNG/GIF is drawn
 *  here from the raw numbers in window.VIZ_DATA. Theme-aware, responsive.
 * ------------------------------------------------------------------ */
(function () {
  "use strict";
  var D = window.VIZ_DATA || {};
  var REDUCE = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- palette (read live from CSS custom properties) ---------- */
  function pal() {
    var s = getComputedStyle(document.documentElement);
    var g = function (n, f) { return (s.getPropertyValue(n) || f).trim(); };
    return {
      ink: g("--ink", "#17211e"),
      soft: g("--ink-soft", "#4e5b57"),
      faint: g("--ink-faint", "#838f8a"),
      line: g("--line", "#d8e0dc"),
      surface: g("--surface", "#fff"),
      paper: g("--paper", "#f3f5f4"),
      physics: g("--physics", "#146b79"),
      data: g("--data", "#b0403f"),
      gold: g("--gold", "#94691c"),
      truth: g("--ink-soft", "#3b4a55")
    };
  }
  var FONT = "'IBM Plex Sans', system-ui, sans-serif";
  var MONO = "'IBM Plex Mono', ui-monospace, monospace";

  /* ---------- tiny helpers ---------- */
  function el(tag, attrs, parent) {
    var ns = "http://www.w3.org/2000/svg";
    var svgTags = { svg: 1, g: 1, path: 1, rect: 1, circle: 1, ellipse: 1, line: 1, text: 1, clipPath: 1, defs: 1, image: 1, animate: 1, animateMotion: 1, animateTransform: 1, mpath: 1 };
    var n = svgTags[tag] ? document.createElementNS(ns, tag) : document.createElement(tag);
    for (var k in (attrs || {})) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "html") n.innerHTML = attrs[k];
      else if (k === "style") n.setAttribute("style", attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    if (parent) parent.appendChild(n);
    return n;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function fmt(v, d) { return (+v).toFixed(d == null ? 3 : d); }

  /* ---------- animation helpers ---------- */
  var EASE_OUT = "cubic-bezier(.22,1,.36,1)";
  var played = {};                    // data-viz names that have animated once
  var CURRENT_VIZ = null;             // set by renderAll while a handler runs
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function whenVisible(node, fn) {
    if (REDUCE || !("IntersectionObserver" in window)) { fn(false); return; }
    var r = node.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) { fn(true); return; }
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { io.disconnect(); fn(true); } });
    }, { threshold: 0.12 });
    io.observe(node);
  }

  /* draw a <path> on with a stroke-dashoffset transition */
  function drawPath(p, dur, delay) {
    var L;
    try { L = p.getTotalLength(); } catch (e) { return; }
    if (!L || !isFinite(L)) return;
    p.style.strokeDasharray = L + " " + L;
    p.style.strokeDashoffset = L;
    p.getBoundingClientRect();
    p.style.transition = "stroke-dashoffset " + dur + "ms " + EASE_OUT + " " + (delay || 0) + "ms";
    requestAnimationFrame(function () { p.style.strokeDashoffset = "0"; });
    setTimeout(function () { p.style.strokeDasharray = ""; p.style.transition = ""; }, dur + (delay || 0) + 60);
  }
  /* pop a node in with a scale transform */
  function popIn(node, delay) {
    node.style.transformBox = "fill-box";
    node.style.transformOrigin = "center";
    node.style.transform = "scale(0)";
    node.style.transition = "transform 320ms " + EASE_OUT + " " + (delay || 0) + "ms";
    requestAnimationFrame(function () { node.style.transform = "scale(1)"; });
  }
  /* count a number up into a text node */
  function countUp(node, to, dur, dec, prefix) {
    var from = 0, t0 = performance.now();
    function tick(now) {
      var k = Math.min(1, (now - t0) / dur);
      node.textContent = (prefix || "") + (from + (to - from) * easeInOut(k)).toFixed(dec);
      if (k < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  /* wipe a canvas / element in left-to-right */
  function wipeIn(node, dur, delay) {
    node.style.clipPath = "inset(0 100% 0 0)";
    node.style.transition = "clip-path " + dur + "ms " + EASE_OUT + " " + (delay || 0) + "ms";
    requestAnimationFrame(function () { node.style.clipPath = "inset(0 0 0 0)"; });
  }

  /* ================================================================
   *  LINE CHART
   *  spec: { series:[{x:[],y:[],color,dash,width,label}],
   *          points:[{x:[],y:[],color,label,r}],
   *          xLabel,yLabel, xDomain,yDomain, logY,
   *          bands:[{x0,x1,label}], hlines:[{y,color,label,dash}],
   *          title, note, height }
   * ================================================================ */
  function lineChart(host, spec, width) {
    var P = pal();
    var h = spec.height || 300;
    var m = { t: spec.title ? 30 : 14, r: 16, b: 42, l: 52 };
    var iw = Math.max(60, width - m.l - m.r);
    var ih = h - m.t - m.b;

    var all = (spec.series || []).concat(spec.points || []);
    var xs = spec.xDomain || d3.extent(all.flatMap(function (s) { return s.x; }));
    var ys = spec.yDomain || d3.extent(all.flatMap(function (s) { return s.y; }));
    var x = d3.scaleLinear().domain(xs).range([0, iw]).nice();
    var y = (spec.logY ? d3.scaleLog() : d3.scaleLinear())
      .domain(spec.logY ? ys : ys).range([ih, 0]);
    if (!spec.logY && !spec.yDomain) y.nice();

    var svg = el("svg", {
      viewBox: "0 0 " + width + " " + h, width: "100%", height: h,
      style: "display:block;overflow:visible", role: "img"
    }, host);
    var g = el("g", { transform: "translate(" + m.l + "," + m.t + ")" }, svg);

    if (spec.title)
      el("text", {
        x: iw / 2, y: -14, "text-anchor": "middle", fill: P.soft,
        "font-family": FONT, "font-size": 12.5, text: spec.title
      }, svg).setAttribute("transform", "translate(" + m.l + "," + m.t + ")");

    /* shaded x-bands */
    (spec.bands || []).forEach(function (b) {
      el("rect", {
        x: x(b.x0), y: 0, width: x(b.x1) - x(b.x0), height: ih,
        fill: P.ink, "fill-opacity": 0.045
      }, g);
      if (b.label)
        el("text", {
          x: x(b.x1) - 6, y: 14, "text-anchor": "end", fill: P.faint,
          "font-family": MONO, "font-size": 9.5, text: b.label
        }, g);
    });

    /* grid + axes */
    var xticks = x.ticks(spec.xTicks || 6), yticks = y.ticks(spec.yTicks || 5);
    if (spec.logY) yticks = y.ticks(5).filter(function (t) { return Math.abs(Math.log10(t) % 1) < 1e-6; });
    yticks.forEach(function (t) {
      el("line", { x1: 0, x2: iw, y1: y(t), y2: y(t), stroke: P.line, "stroke-opacity": 0.7 }, g);
      el("text", {
        x: -9, y: y(t) + 3.5, "text-anchor": "end", fill: P.faint,
        "font-family": MONO, "font-size": 10,
        text: spec.logY ? d3.format(".0e")(t) : d3.format(spec.yFmt || "~g")(t)
      }, g);
    });
    xticks.forEach(function (t) {
      el("text", {
        x: x(t), y: ih + 18, "text-anchor": "middle", fill: P.faint,
        "font-family": MONO, "font-size": 10, text: d3.format(spec.xFmt || "~g")(t)
      }, g);
    });
    el("line", { x1: 0, x2: iw, y1: ih, y2: ih, stroke: P.faint }, g);

    /* horizontal reference lines */
    (spec.hlines || []).forEach(function (hl) {
      el("line", {
        x1: 0, x2: iw, y1: y(hl.y), y2: y(hl.y),
        stroke: hl.color || P.truth, "stroke-width": 1.3,
        "stroke-dasharray": hl.dash || "2 3"
      }, g);
      if (hl.label && !hl.legend)
        el("text", {
          x: 4, y: y(hl.y) - 5, fill: hl.color || P.truth,
          "font-family": FONT, "font-size": 10, "font-style": "italic", text: hl.label
        }, g);
    });

    /* series */
    var lineGen = function (s) {
      return d3.line()
        .defined(function (_, i) { return isFinite(s.x[i]) && isFinite(s.y[i]) && (!spec.logY || s.y[i] > 0); })
        .x(function (_, i) { return x(s.x[i]); })
        .y(function (_, i) { return y(spec.logY ? Math.max(s.y[i], y.domain()[0]) : s.y[i]); })
        .curve(d3.curveMonotoneX)(s.x);
    };
    var solidEls = [], dashEls = [], dotEls = [];
    (spec.series || []).filter(function (s) { return !s.dash; }).forEach(function (s) {
      solidEls.push(el("path", {
        d: lineGen(s), fill: "none", stroke: s.color, "stroke-width": s.width || 2,
        "stroke-linejoin": "round", "stroke-linecap": "round"
      }, g));
    });
    (spec.series || []).filter(function (s) { return s.dash; }).forEach(function (s) {
      dashEls.push(el("path", {
        d: lineGen(s), fill: "none", stroke: s.color, "stroke-width": s.width || 2,
        "stroke-dasharray": s.dash, "stroke-linejoin": "round", "stroke-linecap": "round"
      }, g));
    });
    (spec.points || []).forEach(function (s) {
      s.x.forEach(function (xv, i) {
        dotEls.push(el("circle", { cx: x(xv), cy: y(s.y[i]), r: s.r || 3.4, fill: s.color, stroke: P.surface, "stroke-width": 1 }, g));
      });
    });

    /* animate in when scrolled into view (once per viz) */
    if (spec.animate !== false && !played[CURRENT_VIZ]) {
      dotEls.forEach(function (d) { d.style.transform = "scale(0)"; });
      dashEls.forEach(function (d) { d.style.opacity = 0; });
      whenVisible(svg, function (vis) {
        if (!vis) return;
        solidEls.forEach(function (p, i) { drawPath(p, 780, i * 130); });
        var t1 = solidEls.length * 130 + 500;
        setTimeout(function () {
          dashEls.forEach(function (d) { d.style.transition = "opacity 500ms " + EASE_OUT; d.style.opacity = 1; });
          dotEls.forEach(function (d, i) { popIn(d, i * 18); });
        }, t1);
      });
    }

    /* axis labels */
    if (spec.xLabel)
      el("text", {
        x: m.l + iw / 2, y: h - 6, "text-anchor": "middle", fill: P.soft,
        "font-family": FONT, "font-size": 11.5, text: spec.xLabel
      }, svg);
    if (spec.yLabel)
      el("text", {
        transform: "translate(13," + (m.t + ih / 2) + ") rotate(-90)",
        "text-anchor": "middle", fill: P.soft, "font-family": FONT,
        "font-size": 11.5, text: spec.yLabel
      }, svg);

    /* legend */
    if (spec.legend !== false) {
      var items = (spec.series || []).filter(function (s) { return s.label; })
        .map(function (s) { return { label: s.label, color: s.color, dash: s.dash }; })
        .concat((spec.points || []).filter(function (s) { return s.label; })
          .map(function (s) { return { label: s.label, color: s.color, dot: true }; }))
        .concat((spec.hlines || []).filter(function (s) { return s.label && s.legend; })
          .map(function (s) { return { label: s.label, color: s.color || P.truth, dash: s.dash || "2 3" }; }));
      var lg = el("g", { transform: "translate(" + (m.l + 8) + "," + (m.t + 6) + ")" }, svg);
      var lx = 0;
      items.forEach(function (it) {
        var gi = el("g", { transform: "translate(" + lx + ",0)" }, lg);
        if (it.dot) el("circle", { cx: 6, cy: 0, r: 3.4, fill: it.color }, gi);
        else el("line", { x1: 0, x2: 14, y1: 0, y2: 0, stroke: it.color, "stroke-width": 2, "stroke-dasharray": it.dash || "" }, gi);
        el("text", { x: 18, y: 3.5, fill: P.soft, "font-family": FONT, "font-size": 10.5, text: it.label }, gi);
        lx += 24 + it.label.length * 5.6 + 14;
      });
      if (spec.legendPos === "br") lg.setAttribute("transform", "translate(" + (m.l + iw - lx) + "," + (m.t + ih - 8) + ")");
    }

    if (spec.note)
      el("text", {
        x: m.l + iw, y: m.t + ih - 6, "text-anchor": "end", fill: P.soft,
        "font-family": MONO, "font-size": 10.5, text: spec.note
      }, svg);

    /* handles for live-updating a series (used by the training replays) */
    svg.__g = g;
    svg.__x = x; svg.__y = y;
    svg.__pathFor = function (xArr, yArr) {
      return d3.line()
        .defined(function (_, i) { return isFinite(xArr[i]) && isFinite(yArr[i]); })
        .x(function (_, i) { return x(xArr[i]); })
        .y(function (_, i) { return y(yArr[i]); })
        .curve(d3.curveMonotoneX)(xArr);
    };
    svg.__dashEls = dashEls;
    return svg;
  }

  /* ================================================================
   *  HEATMAP PANEL  (canvas grid + optional streamlines + colorbar)
   *  spec: { values,nx,ny, color(t)->rgb, vmin,vmax, title,
   *          box:[x0,x1,y0,y1] (data coords for dashed rect),
   *          xdom,ydom, stream:{u,v,seeds}|null, dots:[[x,y]]|null,
   *          cbar:true }
   * ================================================================ */
  function heatmapPanel(host, spec, w, h) {
    var P = pal();
    var padT = 20, padB = 6, cbW = spec.cbar ? 46 : 8;
    var plotW = w - cbW, plotH = h - padT - padB;
    var wrap = el("div", { style: "position:relative;width:" + w + "px;height:" + h + "px" }, host);

    if (spec.title)
      el("div", {
        text: spec.title,
        style: "position:absolute;top:0;left:0;width:" + plotW + "px;text-align:center;" +
          "font:12px " + FONT + ";color:" + P.soft
      }, wrap);

    var scale = 4;   // supersample the tiny grid
    var cnv = el("canvas", {
      width: spec.nx * scale, height: spec.ny * scale,
      style: "position:absolute;left:0;top:" + padT + "px;width:" + plotW + "px;height:" +
        plotH + "px;image-rendering:auto;border:1px solid " + P.line
    }, wrap);
    var ctx = cnv.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    var vmin = spec.vmin == null ? d3.min(spec.values) : spec.vmin;
    var vmax = spec.vmax == null ? d3.max(spec.values) : spec.vmax;
    var tmp = el("canvas", { width: spec.nx, height: spec.ny });
    var tctx = tmp.getContext("2d");
    var lut = d3.range(65).map(function (k) { return d3.rgb(spec.color(k / 64)); });

    function paint(values) {
      var img = tctx.createImageData(spec.nx, spec.ny);
      var span = (vmax - vmin) || 1;
      for (var j = 0; j < spec.ny; j++) {
        for (var i = 0; i < spec.nx; i++) {
          var t = (values[j * spec.nx + i] - vmin) / span;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          var c = lut[(t * 64) | 0];
          var k = ((spec.ny - 1 - j) * spec.nx + i) * 4;   // flip y
          img.data[k] = c.r; img.data[k + 1] = c.g; img.data[k + 2] = c.b; img.data[k + 3] = 255;
        }
      }
      tctx.putImageData(img, 0, 0);
      ctx.clearRect(0, 0, cnv.width, cnv.height);
      ctx.drawImage(tmp, 0, 0, cnv.width, cnv.height);
    }
    paint(spec.values);

    if (!spec.noAnim && !played[CURRENT_VIZ]) {
      whenVisible(wrap, function (vis) { if (vis) wipeIn(cnv, 620, 60); });
    }

    /* SVG overlay for box / streamlines / dots / axes */
    var xdom = spec.xdom || [0, spec.nx], ydom = spec.ydom || [0, spec.ny];
    var sx = d3.scaleLinear().domain(xdom).range([0, plotW]);
    var sy = d3.scaleLinear().domain(ydom).range([plotH, 0]);
    var ov = el("svg", {
      viewBox: "0 0 " + plotW + " " + plotH, width: plotW, height: plotH,
      style: "position:absolute;left:0;top:" + padT + "px;overflow:visible"
    }, wrap);

    if (spec.stream) {
      var paths = traceStreamlines(spec.stream.u, spec.stream.v, spec.nx, spec.ny,
        xdom, ydom, spec.stream.seeds);
      var lg = d3.line().x(function (p) { return sx(p[0]); }).y(function (p) { return sy(p[1]); })
        .curve(d3.curveBasis);
      paths.forEach(function (pp) {
        if (pp.length < 3) return;
        el("path", {
          d: lg(pp), fill: "none", stroke: "rgba(255,255,255,0.2)", "stroke-width": 0.55
        }, ov);
      });
    }
    if (spec.box)
      el("rect", {
        x: sx(spec.box[0]), y: sy(spec.box[3]),
        width: sx(spec.box[1]) - sx(spec.box[0]),
        height: sy(spec.box[2]) - sy(spec.box[3]),
        fill: "none", stroke: "#e5484d", "stroke-width": 1.2, "stroke-dasharray": "4 3"
      }, ov);
    (spec.dots || []).forEach(function (d) {
      el("circle", {
        cx: sx(d[0]), cy: sy(d[1]), r: 2.6, fill: spec.dotColor || P.gold,
        stroke: "#000", "stroke-width": 0.4
      }, ov);
    });

    if (spec.cbar) {
      var cb = el("svg", {
        width: cbW, height: h,
        style: "position:absolute;right:0;top:0;overflow:visible"
      }, wrap);
      var gradId = "g" + Math.random().toString(36).slice(2);
      var defs = el("defs", {}, cb);
      var lin = el("linearGradient", { id: gradId, x1: 0, y1: 1, x2: 0, y2: 0 }, defs);
      for (var s = 0; s <= 10; s++)
        el("stop", { offset: (s * 10) + "%", "stop-color": spec.color(s / 10) }, lin);
      el("rect", { x: 2, y: padT, width: 10, height: plotH, fill: "url(#" + gradId + ")", stroke: P.line }, cb);
      [0, 0.5, 1].forEach(function (f) {
        var yy = padT + plotH * (1 - f);
        var val = vmin + f * (vmax - vmin);
        if (Math.abs(val) < 5e-4) val = 0;
        el("text", {
          x: 15, y: yy + 3, fill: P.faint, "font-family": MONO, "font-size": 9,
          text: fmt(val, (vmax - vmin) < 2 ? 2 : 1)
        }, cb);
      });
    }
    return { el: wrap, paint: paint };
  }

  /* bilinear sample + RK2 streamline integration on a regular grid */
  function traceStreamlines(u, v, nx, ny, xdom, ydom, seeds) {
    var dx = (xdom[1] - xdom[0]) / (nx - 1), dy = (ydom[1] - ydom[0]) / (ny - 1);
    function sample(px, py) {
      var fx = (px - xdom[0]) / dx, fy = (py - ydom[0]) / dy;
      var i = Math.floor(fx), j = Math.floor(fy);
      if (i < 0 || j < 0 || i >= nx - 1 || j >= ny - 1) return null;
      var tx = fx - i, ty = fy - j;
      function at(a, b) { return [u[b * nx + a], v[b * nx + a]]; }
      var a00 = at(i, j), a10 = at(i + 1, j), a01 = at(i, j + 1), a11 = at(i + 1, j + 1);
      return [
        (a00[0] * (1 - tx) + a10[0] * tx) * (1 - ty) + (a01[0] * (1 - tx) + a11[0] * tx) * ty,
        (a00[1] * (1 - tx) + a10[1] * tx) * (1 - ty) + (a01[1] * (1 - tx) + a11[1] * tx) * ty
      ];
    }
    var span = Math.min(xdom[1] - xdom[0], ydom[1] - ydom[0]);
    var step = span / 400, out = [];
    seeds.forEach(function (s) {
      [1, -1].forEach(function (dir) {
        var p = [s[0], s[1]], line = [p.slice()];
        for (var n = 0; n < 150; n++) {   // short segments: enough to read flow direction, no multi-wind spirals
          var k1 = sample(p[0], p[1]); if (!k1) break;
          var sp = Math.hypot(k1[0], k1[1]); if (sp < 1e-6) break;
          var mid = [p[0] + dir * step * k1[0] / sp * 0.5, p[1] + dir * step * k1[1] / sp * 0.5];
          var k2 = sample(mid[0], mid[1]); if (!k2) break;
          var sp2 = Math.hypot(k2[0], k2[1]); if (sp2 < 1e-6) break;
          p = [p[0] + dir * step * k2[0] / sp2, p[1] + dir * step * k2[1] / sp2];
          line.push(p.slice());
        }
        if (line.length > 4) out.push(line);
      });
    });
    return out;
  }

  function grid(seedN, xdom, ydom, inset) {
    inset = inset || 0.06;
    var pts = [];
    for (var i = 0; i < seedN; i++)
      for (var j = 0; j < seedN; j++)
        pts.push([
          xdom[0] + (xdom[1] - xdom[0]) * (inset + (1 - 2 * inset) * i / (seedN - 1)),
          ydom[0] + (ydom[1] - ydom[0]) * (inset + (1 - 2 * inset) * j / (seedN - 1))
        ]);
    return pts;
  }

  /* a small horizontal legend as HTML, above a group of charts */
  function htmlLegend(host, items) {
    var P = pal();
    var row = el("div", {
      style: "display:flex;flex-wrap:wrap;gap:6px 20px;justify-content:center;" +
        "font:12.5px " + FONT + ";color:" + P.soft + ";margin-bottom:8px"
    }, host);
    items.forEach(function (it) {
      var g = el("span", { style: "display:inline-flex;align-items:center;gap:8px" }, row);
      el("span", { style: "width:22px;height:3px;border-radius:2px;background:" + it.color + ";display:inline-block" }, g);
      el("span", { text: it.label }, g);
    });
  }

  /* ---------- a shared play/scrub bar + a smooth rAF animator ---------- */
  function playerBar(host, P, initLabel, compact) {
    var bar = el("div", {
      style: "display:flex;align-items:center;gap:12px;margin-bottom:12px;" +
        "font:12px " + MONO + ";color:" + P.soft
    }, host);
    var btn = el("button", {
      "aria-label": "play or pause",
      style: "flex:0 0 auto;width:30px;height:26px;font:12px " + MONO + ";border:1px solid " + P.line +
        ";border-radius:6px;background:" + P.surface + ";color:" + P.ink + ";cursor:pointer;line-height:1"
    }, compact ? null : bar);
    var track = el("div", {
      style: "flex:1;position:relative;height:6px;border-radius:3px;background:" + P.line + ";cursor:pointer;touch-action:none"
    }, compact ? null : bar);
    var fill = el("div", {
      style: "position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:" + P.physics + ";width:0%"
    }, track);
    var knob = el("div", {
      style: "position:absolute;top:50%;width:12px;height:12px;border-radius:50%;background:" + P.physics +
        ";border:2px solid " + P.surface + ";transform:translate(-50%,-50%);left:0%"
    }, track);
    var lbl = el("span", {
      text: initLabel,
      style: compact
        ? "font-variant-numeric:tabular-nums;letter-spacing:.04em"
        : "flex:0 0 auto;min-width:150px;text-align:right;font-variant-numeric:tabular-nums"
    }, bar);
    return {
      btn: btn, track: track, lbl: lbl,
      setLabel: function (s) { lbl.textContent = s; },
      setProgress: function (f) { fill.style.width = (f * 100) + "%"; knob.style.left = (f * 100) + "%"; }
    };
  }

  function animate(host, ctrls, span, speed, render, opts) {
    opts = opts || {};
    var phase = 0, playing = !REDUCE, raf = null, dragging = false, visible = true, atEnd = false;
    function setBtn() { ctrls.btn.textContent = atEnd ? "↻" : playing ? "❚❚" : "▶"; }
    function frame() {
      if (playing && visible && !dragging) {
        phase += speed;
        if (!opts.loop && phase >= span - 1e-6) { phase = span - 1e-6; playing = false; atEnd = true; setBtn(); }
        else if (opts.loop && phase >= span) phase -= span;
        render(phase);
      }
      raf = requestAnimationFrame(frame);
    }
    ctrls.btn.addEventListener("click", function () {
      if (atEnd) { phase = 0; atEnd = false; playing = true; }
      else playing = !playing;
      setBtn();
    });
    function seek(e) {
      var r = ctrls.track.getBoundingClientRect();
      var f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      phase = f * (span - 1e-6); atEnd = false; playing = false; setBtn(); render(phase);
    }
    ctrls.track.addEventListener("pointerdown", function (e) {
      dragging = true; try { ctrls.track.setPointerCapture(e.pointerId); } catch (x) {} seek(e);
    });
    ctrls.track.addEventListener("pointermove", function (e) { if (dragging) seek(e); });
    window.addEventListener("pointerup", function () { dragging = false; });
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) { visible = es[0].isIntersecting; });
      io.observe(host);
    }
    setBtn(); render(0);
    raf = requestAnimationFrame(frame);
    var prev = host._cleanup;
    host._cleanup = function () { playing = false; if (raf) cancelAnimationFrame(raf); if (prev) prev(); };
  }

  /* small responsive panel row */
  function panelRow(host, n, w) {
    var gap = 14;
    var pw = (w - gap * (n - 1)) / n;
    var row = el("div", {
      style: "display:flex;gap:" + gap + "px;flex-wrap:wrap;justify-content:center"
    }, host);
    return { row: row, pw: Math.max(150, pw) };
  }

  /* ================================================================
   *  VIZ HANDLERS
   * ================================================================ */
  var VIZ = {};

  /* -- oscillator: the conceptual spring-mass-damper + how it is solved -- */
  VIZ["osc-model"] = function (host, w) {
    var o = D.oscillator, P = pal(), pr = o.params;
    var delta = pr.delta, wd = Math.sqrt(Math.max(1e-9, pr.w0 * pr.w0 - delta * delta));
    var T = pr.t_max, NT = o.t.length;
    var wide = w > 720;

    var ctrls = playerBar(host, P, "t = 0.00 s", true);

    var frame = el("div", { style: "display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start" }, host);
    var schemW = wide ? Math.round(w * 0.42) : w;
    var plotW = wide ? w - schemW - 18 : w;
    var schemBox = el("div", { style: "flex:0 0 " + schemW + "px;max-width:100%" }, frame);
    var plotBox = el("div", { style: "flex:1 1 " + plotW + "px;min-width:260px" }, frame);

    /* ---------- schematic ---------- */
    var SW = schemW, SH = wide ? 246 : 210;
    var svg = el("svg", { viewBox: "0 0 " + SW + " " + SH, width: "100%", height: SH, style: "display:block;overflow:visible" }, schemBox);
    var wallX = 30, midY = Math.round(SH * 0.44);
    var massW = 56, massH = 56;
    var restCX = Math.round(SW * 0.5);
    var ampPx = Math.max(44, Math.min(SW - 12 - massW / 2 - restCX, (restCX - wallX - massW / 2 - 10) / 0.75));
    var floorY = midY + massH / 2 + 12;
    var yS = midY - 8, yD = midY + 20;

    el("line", { x1: wallX, y1: midY - massH / 2 - 26, x2: wallX, y2: floorY, stroke: P.soft, "stroke-width": 2 }, svg);
    for (var hh = 0; hh < 8; hh++) {
      var hy = midY - massH / 2 - 22 + hh * 12;
      el("line", { x1: wallX, y1: hy, x2: wallX - 9, y2: hy + 9, stroke: P.faint, "stroke-width": 1 }, svg);
    }
    el("line", { x1: wallX, y1: floorY, x2: SW - 4, y2: floorY, stroke: P.line, "stroke-width": 1.5 }, svg);

    el("line", { x1: restCX, y1: midY - massH / 2 - 14, x2: restCX, y2: floorY + 4, stroke: P.faint, "stroke-width": 1, "stroke-dasharray": "3 4" }, svg);
    el("text", { x: restCX, y: floorY + 18, "text-anchor": "middle", fill: P.faint, "font-family": MONO, "font-size": 10, text: "x = 0" }, svg);

    el("rect", { x: wallX, y: yD - 9, width: 30, height: 18, rx: 2, fill: "none", stroke: P.faint, "stroke-width": 1.5 }, svg);
    var dampRod = el("line", { x1: wallX + 30, y1: yD, x2: restCX - massW / 2, y2: yD, stroke: P.faint, "stroke-width": 2 }, svg);
    el("line", { x1: wallX + 22, y1: yD - 6, x2: wallX + 22, y2: yD + 6, stroke: P.faint, "stroke-width": 2 }, svg);
    el("text", { x: wallX + 6, y: yD + 25, fill: P.faint, "font-family": MONO, "font-size": 9.5, text: "damper μ" }, svg);

    var springEl = el("path", { fill: "none", stroke: P.soft, "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    el("text", { x: wallX + 6, y: yS - 15, fill: P.faint, "font-family": MONO, "font-size": 9.5, text: "spring k" }, svg);

    var massG = el("g", {}, svg);
    el("rect", { x: -massW / 2, y: -massH / 2, width: massW, height: massH, rx: 6, fill: P.physics, "fill-opacity": 0.14, stroke: P.physics, "stroke-width": 2 }, massG);
    el("text", { x: 0, y: 5, "text-anchor": "middle", fill: P.physics, "font-family": MONO, "font-size": 14, "font-weight": 700, text: "m" }, massG);

    var arrG = el("g", {}, svg);
    var arrLine = el("line", { y1: floorY - 4, y2: floorY - 4, stroke: P.data, "stroke-width": 1.6 }, arrG);
    var arrHead = el("path", { fill: P.data }, arrG);
    var arrTxt = el("text", { y: floorY - 9, "text-anchor": "middle", fill: P.data, "font-family": MONO, "font-size": 10, text: "x" }, arrG);

    function springPath(x1, x2, yy) {
      var coils = 10, span = x2 - x1;
      var lead = Math.max(6, span * 0.12), seg = (span - 2 * lead) / coils, amp = 8, d = "M" + x1 + "," + yy + " L" + (x1 + lead) + "," + yy;
      for (var i = 0; i < coils; i++) d += " L" + (x1 + lead + seg * (i + 0.5)).toFixed(1) + "," + (yy + (i % 2 ? amp : -amp));
      return d + " L" + (x2 - lead) + "," + yy + " L" + x2 + "," + yy;
    }
    function setSchem(xv) {
      var cx = Math.max(wallX + massW / 2 + 10, Math.min(SW - 8 - massW / 2, restCX + xv * ampPx)), mL = cx - massW / 2;
      springEl.setAttribute("d", springPath(wallX, mL, yS));
      massG.setAttribute("transform", "translate(" + cx + "," + midY + ")");
      dampRod.setAttribute("x2", mL);
      if (Math.abs(cx - restCX) > 3) {
        var x0 = Math.min(restCX, cx), x1a = Math.max(restCX, cx), dir = cx > restCX ? 1 : -1, tip = dir > 0 ? x1a : x0;
        arrG.style.opacity = 1;
        arrLine.setAttribute("x1", x0); arrLine.setAttribute("x2", x1a);
        arrHead.setAttribute("d", "M" + tip + "," + (floorY - 4) + " l" + (-dir * 6) + ",-3.5 l0,7 z");
        arrTxt.setAttribute("x", (x0 + x1a) / 2);
      } else { arrG.style.opacity = 0; }
    }

    /* ---------- displacement plot ---------- */
    htmlLegend(plotBox, [
      { label: "exact solution  x(t)", color: P.faint },
      { label: "decay envelope  ±e^(−δt)", color: P.gold },
      { label: "current state", color: P.physics }
    ]);
    var envP = o.t.map(function (t) { return Math.exp(-delta * t); });
    var plot = lineChart(plotBox, {
      series: [
        { x: o.t, y: o.exact, color: P.faint, width: 1.4 },
        { x: o.t, y: envP, color: P.gold, width: 1, dash: "5 4" },
        { x: o.t, y: envP.map(function (v) { return -v; }), color: P.gold, width: 1, dash: "5 4" }
      ],
      hlines: [{ y: 0, color: P.line }],
      xDomain: [0, T], yDomain: [-1.15, 1.15],
      xLabel: "time  t (s)", yLabel: "displacement  x(t)",
      height: SH, xTicks: 5, legend: false, animate: false
    }, plotW);
    var progPath = el("path", { fill: "none", stroke: P.physics, "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round" }, plot.__g);
    var dot = el("circle", { r: 4.5, fill: P.physics, stroke: P.surface, "stroke-width": 1.5 }, plot.__g);

    /* ---------- how it is solved ---------- */
    var solved = el("div", {
      style: "margin-top:14px;padding:11px 14px;border:1px solid " + P.line + ";border-radius:8px;background:" +
        P.surface + ";font:12.5px " + MONO + ";color:" + P.soft + ";line-height:1.85;overflow-x:auto"
    }, host);
    solved.innerHTML =
      '<div><span style="color:' + P.faint + '">the system&nbsp;&nbsp;&nbsp;</span>m&#183;&#7821; + &mu;&#183;&#7819; + k&#183;x = 0' +
      '<span style="color:' + P.faint + '">&nbsp;&nbsp;&#183;&nbsp;&nbsp;m = 1,&nbsp; &mu; = 4,&nbsp; k = 400</span></div>' +
      '<div><span style="color:' + P.faint + '">solved&nbsp;&rarr;&nbsp;</span>x(t) = e<sup>&#8722;&delta;t</sup> [ cos(&omega;<sub>d</sub>t) + (&delta;/&omega;<sub>d</sub>) sin(&omega;<sub>d</sub>t) ]</div>' +
      '<div style="color:' + P.faint + '">&delta; = &mu;/2m = ' + delta.toFixed(2) + ' s&#8315;&#185;&nbsp;&nbsp;&#183;&nbsp;&nbsp;' +
      '&omega;<sub>d</sub> = &#8730;(k/m &#8722; &delta;&#178;) = ' + wd.toFixed(2) + ' rad/s&nbsp;&nbsp;&#183;&nbsp;&nbsp;' +
      'now&nbsp; x(t) = <b data-live style="color:' + P.physics + '">+0.000</b></div>';
    var live = solved.querySelector("[data-live]");

    function render(phase) {
      var i = Math.max(0, Math.min(NT - 2, Math.floor(phase))), f = phase - i;
      var tt = lerp(o.t[i], o.t[i + 1], f), xx = lerp(o.exact[i], o.exact[i + 1], f);
      setSchem(xx);
      var xs = o.t.slice(0, i + 1), ys = o.exact.slice(0, i + 1);
      xs.push(tt); ys.push(xx);
      progPath.setAttribute("d", plot.__pathFor(xs, ys));
      dot.setAttribute("cx", plot.__x(tt));
      dot.setAttribute("cy", plot.__y(xx));
      if (live) live.textContent = (xx >= 0 ? "+" : "−") + Math.abs(xx).toFixed(3);
      ctrls.setLabel("t = " + tt.toFixed(2) + " s");
    }
    setSchem(o.exact[0]);
    animate(host, ctrls, NT - 1, 0.8, render, { loop: true });
  };

  /* -- oscillator: static two-panel comparison -- */
  VIZ["osc-comparison"] = function (host, w) {
    var o = D.oscillator, P = pal();
    var pw = w > 640 ? (w - 16) / 2 : w;
    htmlLegend(host, [
      { label: "exact solution", color: P.truth },
      { label: "plain-network fit", color: P.data },
      { label: "PINN fit", color: P.physics },
      { label: o.params.n_data + " noisy measurements", color: P.ink }
    ]);
    var wrap = el("div", { style: "display:flex;flex-wrap:wrap;gap:16px;justify-content:center" }, host);
    var band = [{ x0: o.params.data_t_max, x1: o.params.t_max, label: "no data" }];
    [["Plain network", "data_only", P.data, o.metrics.data_only_rmse_extrap],
    ["PINN", "pinn", P.physics, o.metrics.pinn_rmse_extrap]].forEach(function (cfg, k) {
      var cell = el("div", { style: "flex:1 1 " + (pw - 8) + "px;min-width:240px" }, wrap);
      lineChart(cell, {
        title: cfg[0] + "  ·  extrapolation RMSE " + fmt(cfg[3]),
        series: [
          { x: o.t, y: o.exact, color: P.truth, width: 2.2 },
          { x: o.t, y: o.fit[cfg[1]], color: cfg[2], width: 2.2, dash: "6 4" }
        ],
        points: [{ x: o.points.map(function (p) { return p[0]; }), y: o.points.map(function (p) { return p[1]; }), color: P.ink }],
        xDomain: [0, o.params.t_max], yDomain: [-1.35, 1.35],
        bands: band, xLabel: "time  t", yLabel: k === 0 ? "displacement  x(t)" : "",
        height: 300, xTicks: 5, legend: false
      }, pw);
    });
  };

  VIZ["osc-loss"] = function (host, w) {
    var o = D.oscillator, P = pal();
    htmlLegend(host, [
      { label: "plain network · data loss", color: P.data },
      { label: "PINN · data loss", color: P.physics },
      { label: "PINN · ODE-residual loss", color: P.gold },
      { label: "measurement-noise floor  (σ² = " + o.params.noise_floor + ")", color: P.truth }
    ]);
    lineChart(host, {
      title: "The plain network drives its data loss far below the noise floor, so it is fitting the noise",
      logY: true,
      series: [
        { x: o.loss.it, y: o.loss.phys, color: P.gold, width: 1.7, dash: "6 4" },
        { x: o.loss.it, y: o.loss.data_only, color: P.data, width: 2.2 },
        { x: o.loss.it, y: o.loss.pinn, color: P.physics, width: 2.2 }
      ],
      hlines: [{ y: o.params.noise_floor, color: P.truth, dash: "2 3" }],
      yDomain: [1e-7, 2e3],
      xLabel: "training iteration", yLabel: "loss  (log scale, rolling median)",
      xFmt: "~s", height: 340, legend: false
    }, w);
  };

  /* -- oscillator: animated training replay (smooth frame interpolation) -- */
  VIZ["osc-training"] = function (host, w) {
    var o = D.oscillator, P = pal(), NF = o.frames.length;
    var pw = w > 640 ? (w - 16) / 2 : w;
    var ctrls = playerBar(host, P, "iteration 0", true);
    htmlLegend(host, [
      { label: "exact solution", color: P.truth },
      { label: "plain-network prediction", color: P.data },
      { label: "PINN prediction", color: P.physics },
      { label: o.params.n_data + " noisy measurements", color: P.ink },
      { label: "ODE-residual check points (PINN panel)", color: P.gold }
    ]);
    var wrap = el("div", { style: "display:flex;flex-wrap:wrap;gap:16px;justify-content:center" }, host);
    var band = [{ x0: o.params.data_t_max, x1: o.params.t_max, label: "no data" }];
    var panels = [];

    [["Plain network · data only", "d", P.data],
    ["PINN · data + ODE residual", "p", P.physics]].forEach(function (cfg, k) {
      var cell = el("div", { style: "flex:1 1 " + (pw - 8) + "px;min-width:240px" }, wrap);
      var svg = lineChart(cell, {
        title: cfg[0],
        series: [
          { x: o.t, y: o.exact, color: P.truth, width: 2.0 },
          { x: o.t, y: o.frames[0][cfg[1]], color: cfg[2], width: 2.6, dash: "7 5" }
        ],
        points: [{ x: o.points.map(function (p) { return p[0]; }), y: o.points.map(function (p) { return p[1]; }), color: P.ink }],
        xDomain: [0, o.params.t_max], yDomain: [-1.5, 1.5],
        bands: band, xLabel: "time  t", yLabel: k === 0 ? "displacement  x(t)" : "",
        height: 300, xTicks: 5, legend: false, animate: false
      }, pw);
      if (k === 1) {
        var yb = svg.__y(-1.5);
        o.colloc_x.forEach(function (cx) {
          el("line", { x1: svg.__x(cx), x2: svg.__x(cx), y1: yb - 2, y2: yb - 9,
            stroke: P.gold, "stroke-width": 1.5, "stroke-opacity": 0.55 }, svg.__g);
        });
      }
      panels.push({ svg: svg, key: cfg[1], path: svg.__dashEls[0] });
    });

    var yd = new Array(o.t.length), yp = new Array(o.t.length);
    function render(phase) {
      var i0 = Math.min(Math.floor(phase), NF - 2), i1 = i0 + 1, t = easeInOut(phase - i0);
      var a = o.frames[i0], b = o.frames[i1];
      for (var j = 0; j < o.t.length; j++) {
        yd[j] = lerp(a.d[j], b.d[j], t);
        yp[j] = lerp(a.p[j], b.p[j], t);
      }
      panels[0].path.setAttribute("d", panels[0].svg.__pathFor(o.t, yd));
      panels[1].path.setAttribute("d", panels[1].svg.__pathFor(o.t, yp));
      ctrls.setLabel("iteration " + Math.round(lerp(a.it, b.it, phase - i0)).toLocaleString());
      ctrls.setProgress(phase / (NF - 1));
    }
    animate(host, ctrls, NF - 1, 0.14, render, { loop: true });
  };

  /* -- cavity: conceptual schematic of the lid-driven cavity problem -- */
  VIZ["cavity-model"] = function (host, w) {
    var P = pal();
    var S = Math.max(210, Math.min(w > 640 ? 372 : w - 26, w - 26));
    var padL = 58, padR = 26, padT = 48, padB = 40;
    var VBW = S + padL + padR, VBH = S + padT + padB;
    var svg = el("svg", {
      viewBox: "0 0 " + VBW + " " + VBH, width: "100%", height: "auto",
      style: "display:block;max-width:" + VBW + "px;margin:0 auto;overflow:visible"
    }, host);
    var x0 = padL, y0 = padT, x1 = padL + S, y1 = padT + S;

    el("rect", { x: x0, y: y0, width: S, height: S, fill: P.physics, "fill-opacity": 0.05, stroke: P.line, "stroke-width": 1 }, svg);

    /* three fixed walls: thick stroke + outward hatch ticks */
    function wall(ax, ay, bx, by, hx, hy) {
      el("line", { x1: ax, y1: ay, x2: bx, y2: by, stroke: P.soft, "stroke-width": 3 }, svg);
      var n = 9;
      for (var i = 0; i <= n; i++) {
        var fx = ax + (bx - ax) * i / n, fy = ay + (by - ay) * i / n;
        el("line", { x1: fx, y1: fy, x2: fx + hx * 8, y2: fy + hy * 8, stroke: P.faint, "stroke-width": 1 }, svg);
      }
    }
    wall(x0, y0, x0, y1, -1, 0);
    wall(x1, y0, x1, y1, 1, 0);
    wall(x0, y1, x1, y1, 0, 1);

    /* recirculating vortex, core offset up and to the right */
    var cx = x0 + S * 0.54, cy = y0 + S * 0.44, ax = S * 0.375, ay = S * 0.315;
    function loop(a, b) {
      var kx = a * 0.5523, ky = b * 0.5523;
      return "M" + cx + "," + (cy - b) +
        "C" + (cx + kx) + "," + (cy - b) + " " + (cx + a) + "," + (cy - ky) + " " + (cx + a) + "," + cy +
        "C" + (cx + a) + "," + (cy + ky) + " " + (cx + kx) + "," + (cy + b) + " " + cx + "," + (cy + b) +
        "C" + (cx - kx) + "," + (cy + b) + " " + (cx - a) + "," + (cy + ky) + " " + (cx - a) + "," + cy +
        "C" + (cx - a) + "," + (cy - ky) + " " + (cx - kx) + "," + (cy - b) + " " + cx + "," + (cy - b) + "Z";
    }
    [1, 0.72, 0.46, 0.22].forEach(function (f, i) {
      el("path", { d: loop(ax * f, ay * f), fill: "none", stroke: P.physics, "stroke-width": 1.3, "stroke-opacity": 0.24 + 0.11 * i }, svg);
    });
    /* rotation-direction arrowheads (top -> right, bottom -> left) */
    el("path", { d: "M" + (cx + 4) + "," + (cy - ay * 0.72) + " l-9,-3.5 l0,7 z", fill: P.physics }, svg);
    el("path", { d: "M" + (cx - 4) + "," + (cy + ay * 0.72) + " l9,-3.5 l0,7 z", fill: P.physics }, svg);

    /* small tracer dots pinned on the mid loop */
    (function () {
      var a = ax * 0.72, b = ay * 0.72;
      [[cx, cy - b], [cx + a, cy], [cx, cy + b], [cx - a, cy]].forEach(function (q) {
        el("circle", { cx: q[0], cy: q[1], r: 2.6, fill: P.physics }, svg);
      });
    })();

    /* moving lid */
    el("rect", { x: x0, y: y0 - 5, width: S, height: 5, fill: P.gold }, svg);
    el("line", { x1: cx - 32, y1: y0 - 24, x2: cx + 30, y2: y0 - 24, stroke: P.gold, "stroke-width": 2 }, svg);
    el("path", { d: "M" + (cx + 38) + "," + (y0 - 24) + " l-9,-4 l0,8 z", fill: P.gold }, svg);
    el("text", { x: cx - 34, y: y0 - 32, fill: P.gold, "font-family": FONT, "font-size": 12, "font-weight": 700, text: "moving lid   U = 1 m/s" }, svg);

    /* fixed-wall label, vertical along the left */
    var lx = x0 - 26, ly = (y0 + y1) / 2;
    el("text", { x: lx, y: ly, fill: P.faint, "font-family": FONT, "font-size": 11, "text-anchor": "middle", transform: "rotate(-90 " + lx + " " + ly + ")", text: "fixed walls   u = v = 0" }, svg);

    /* caption */
    el("text", { x: (x0 + x1) / 2, y: y1 + 26, fill: P.soft, "font-family": MONO, "font-size": 10.5, "text-anchor": "middle", text: "Re = 100   ·   64 × 64 grid   ·   settles to one steady vortex" }, svg);
  };

  /* -- cavity: field comparison -- */
  VIZ["cavity-field"] = function (host, w) {
    var c = D.cavity, P = pal();
    var r = panelRow(host, 3, w), pw = r.pw, ph = pw + 26;
    var seeds = grid(4, [0, 1], [0, 1], 0.12);
    heatmapPanel(r.row, {
      title: "numerical solution  (64×64)", values: c.field.of_speed, nx: c.N, ny: c.N,
      color: d3.interpolateViridis, vmin: 0, vmax: c.field.speed_max, cbar: true,
      xdom: [0, 1], ydom: [0, 1], stream: { u: c.field.of_u, v: c.field.of_v, seeds: seeds }
    }, pw, ph);
    heatmapPanel(r.row, {
      title: "PINN  (data + steady Navier-Stokes)", values: c.field.pinn_speed, nx: c.N, ny: c.N,
      color: d3.interpolateViridis, vmin: 0, vmax: c.field.speed_max, cbar: true,
      xdom: [0, 1], ydom: [0, 1], stream: { u: c.field.pinn_u, v: c.field.pinn_v, seeds: seeds }
    }, pw, ph);
    heatmapPanel(r.row, {
      title: "|error|   RMSE " + fmt(c.metrics.rmse_speed, 4), values: c.field.err, nx: c.N, ny: c.N,
      color: d3.interpolateMagma, vmin: 0, vmax: c.field.err_max, cbar: true,
      xdom: [0, 1], ydom: [0, 1]
    }, pw, ph);
  };

  /* -- cavity: Ghia benchmark -- */
  VIZ["cavity-ghia"] = function (host, w) {
    var c = D.cavity, P = pal(), g = c.ghia;
    htmlLegend(host, [
      { label: "numerical solution", color: P.truth },
      { label: "PINN", color: P.physics },
      { label: "Ghia, Ghia & Shin 1982", color: P.data }
    ]);
    var col2 = w > 640, pw = col2 ? (w - 16) / 2 : w;
    var wrap = el("div", { style: "display:flex;flex-wrap:wrap;gap:16px;justify-content:center" }, host);
    var c1 = el("div", { style: "flex:1 1 " + (pw - 8) + "px;min-width:240px" }, wrap);
    var c2 = el("div", { style: "flex:1 1 " + (pw - 8) + "px;min-width:240px" }, wrap);
    lineChart(c1, {
      title: "u along the vertical centre line  (x = 0.5)",
      series: [
        { x: g.u_of, y: c.y, color: P.truth, width: 2.2 },
        { x: g.u_pinn, y: c.y, color: P.physics, width: 2.2, dash: "6 4" }
      ],
      points: [{ x: g.GU, y: g.GY, color: P.data, r: 3.6 }],
      xLabel: "u", yLabel: "y", height: 320, xTicks: 5, legend: false
    }, pw);
    lineChart(c2, {
      title: "v along the horizontal centre line  (y = 0.5)",
      series: [
        { x: c.x, y: g.v_of, color: P.truth, width: 2.2 },
        { x: c.x, y: g.v_pinn, color: P.physics, width: 2.2, dash: "6 4" }
      ],
      points: [{ x: g.GX, y: g.GV, color: P.data, r: 3.6 }],
      xLabel: "x", yLabel: "v", height: 320, xTicks: 5, legend: false
    }, pw);
  };

  /* -- cavity: sparse-sensor -- */
  VIZ["cavity-sparse"] = function (host, w) {
    var c = D.cavity, P = pal(), g = c.ghia;
    var r = panelRow(host, 3, w), pw = r.pw, ph = pw + 26;
    var seeds = grid(4, [0, 1], [0, 1], 0.12);
    heatmapPanel(r.row, {
      title: "numerical solution  (reference)", values: c.field.of_speed, nx: c.N, ny: c.N,
      color: d3.interpolateViridis, vmin: 0, vmax: c.field.speed_max, cbar: true,
      xdom: [0, 1], ydom: [0, 1], stream: { u: c.field.of_u, v: c.field.of_v, seeds: seeds }
    }, pw, ph);
    heatmapPanel(r.row, {
      title: "PINN · " + c.metrics.sparse_n + " points + physics", values: c.sparse.speed, nx: c.N, ny: c.N,
      color: d3.interpolateViridis, vmin: 0, vmax: c.field.speed_max, cbar: true,
      xdom: [0, 1], ydom: [0, 1], stream: { u: c.sparse.u, v: c.sparse.v, seeds: seeds },
      dots: c.sparse.pts, dotColor: P.gold
    }, pw, ph);
    var cell = el("div", { style: "width:" + pw + "px" }, r.row);
    lineChart(cell, {
      title: "centre-line u  (RMSE vs Ghia " + fmt(c.metrics.sparse_ghia_u, 3) + ")",
      series: [
        { x: g.u_of, y: c.y, color: P.truth, width: 2.0, label: "numerical" },
        { x: g.u_sparse, y: c.y, color: P.physics, width: 2.0, dash: "6 4", label: "PINN, " + c.metrics.sparse_n + " pts" }
      ],
      points: [{ x: g.GU, y: g.GY, color: P.data, r: 3.2 }],
      xLabel: "u  (x = 0.5)", yLabel: "y", height: ph, xTicks: 4, legend: false
    }, pw);
  };

  /* -- porous field snapshot (speed + pressure, OF / PINN / err) -- */
  function porousField(host, w, key) {
    var p = D.porous, f = p.porous ? null : p.fields[key], P = pal();
    var gd = p.grid, box = gd.box, xdom = [gd.x[0], gd.x[gd.x.length - 1]], ydom = [gd.y[0], gd.y[gd.y.length - 1]];
    var r1 = panelRow(host, 3, w), pw = r1.pw, ph = pw * (gd.ny / gd.nx) + 26;
    var smax = f.speed_max, perr = d3.max(f.err_p);
    var pdom = [f.p_min, f.p_max];
    function pcell(row, title, vals, color, vmin, vmax) {
      heatmapPanel(row, {
        title: title, values: vals, nx: gd.nx, ny: gd.ny, color: color,
        vmin: vmin, vmax: vmax, cbar: true, xdom: xdom, ydom: ydom, box: box
      }, pw, ph);
    }
    pcell(r1.row, "numerical  speed", f.of_speed, d3.interpolateViridis, 0, smax);
    pcell(r1.row, "PINN  speed", f.pinn_speed, d3.interpolateViridis, 0, smax);
    pcell(r1.row, "|error|  speed", f.err_speed, d3.interpolateMagma, 0, d3.max(f.err_speed));
    var r2 = panelRow(host, 3, w);
    pcell(r2.row, "numerical  p", f.of_p, d3.interpolateViridis, pdom[0], pdom[1]);
    pcell(r2.row, "PINN  p", f.pinn_p, d3.interpolateViridis, pdom[0], pdom[1]);
    pcell(r2.row, "|error|  p", f.err_p, d3.interpolateMagma, 0, perr);
  }
  VIZ["field-t41"] = function (h, w) { porousField(h, w, "41"); };
  VIZ["field-t97"] = function (h, w) { porousField(h, w, "97"); };

  /* -- porous block: conceptual schematic of flow past a Darcy porous plug -- */
  VIZ["porous-model"] = function (host, w) {
    var P = pal();
    var CW = Math.max(320, Math.min(w - 18, 720));
    var padL = 22, padR = 22, padT = 56, padB = 44;
    var domW = CW - padL - padR, u = domW / 8, domH = 4 * u;
    var x0 = padL, y0 = padT, x1 = x0 + domW, y1 = y0 + domH, ymid = y0 + domH / 2;
    var svg = el("svg", {
      viewBox: "0 0 " + CW + " " + (domH + padT + padB), width: "100%", height: "auto",
      style: "display:block;max-width:" + CW + "px;margin:0 auto;overflow:visible"
    }, host);

    el("rect", { x: x0, y: y0, width: domW, height: domH, fill: P.physics, "fill-opacity": 0.03, stroke: P.line, "stroke-width": 1 }, svg);

    var bs = u, bx = x0 + 1.9 * u, bcx = bx + bs / 2, by = ymid - bs / 2;

    /* streamlines: deflect around the block, meander in the wake */
    function streamPath(off) {
      var pts = [], N = 46;
      for (var i = 0; i <= N; i++) {
        var x = x0 + domW * i / N;
        var g = Math.exp(-Math.pow((x - bcx) / (1.5 * u), 2));
        var s = off >= 0 ? 1 : -1;
        var push = off === 0 ? 0 : 1.05 * u * g * s * (1 - Math.min(1, Math.abs(off) / (2.4 * u)));
        var xr = (x - bcx) / u, wake = 0;
        if (xr > 0.3 && Math.abs(off) <= 1.2 * u)
          wake = 0.5 * u * (1 - Math.abs(off) / (1.7 * u)) * Math.min(1, xr / 1.5) * Math.exp(-xr / 10) * Math.sin(xr * 1.4);
        pts.push([x, ymid + off + push + wake]);
      }
      var d = "M" + pts[0][0].toFixed(1) + "," + pts[0][1].toFixed(1);
      for (var j = 1; j < pts.length; j++) {
        var a = pts[j - 1], b = pts[j], mx = ((a[0] + b[0]) / 2).toFixed(1);
        d += " C" + mx + "," + a[1].toFixed(1) + " " + mx + "," + b[1].toFixed(1) + " " + b[0].toFixed(1) + "," + b[1].toFixed(1);
      }
      return d;
    }
    [-1.8, -1.0, -0.5, 0.5, 1.0, 1.8].forEach(function (o) {
      el("path", { d: streamPath(o * u), fill: "none", stroke: P.physics, "stroke-width": 1.3, "stroke-opacity": 0.4 }, svg);
    });
    el("path", { d: streamPath(0), fill: "none", stroke: P.physics, "stroke-width": 1, "stroke-opacity": 0.2, "stroke-dasharray": "3 4" }, svg);

    /* inlet arrows */
    for (var k = 0; k < 5; k++) {
      var iy = y0 + domH * (k + 0.5) / 5;
      el("line", { x1: x0 - 17, y1: iy, x2: x0 - 4, y2: iy, stroke: P.soft, "stroke-width": 1.5 }, svg);
      el("path", { d: "M" + (x0 - 3) + "," + iy + " l-5.5,-3 l0,6 z", fill: P.soft }, svg);
    }
    el("text", { x: x0 - 17, y: y0 - 12, fill: P.soft, "font-family": FONT, "font-size": 11, "font-weight": 600, text: "inflow  u = 1" }, svg);

    /* porous block */
    el("rect", { x: bx, y: by, width: bs, height: bs, fill: P.gold, "fill-opacity": 0.13, stroke: P.gold, "stroke-width": 2 }, svg);
    for (var a2 = 0; a2 < 4; a2++) for (var b2 = 0; b2 < 4; b2++)
      el("circle", { cx: bx + bs * (a2 + 0.5) / 4, cy: by + bs * (b2 + 0.5) / 4, r: 1.25, fill: P.gold, "fill-opacity": 0.75 }, svg);
    el("line", { x1: bcx, y1: by - 3, x2: bcx, y2: y0 - 6, stroke: P.gold, "stroke-width": 1, "stroke-dasharray": "2 3" }, svg);
    el("text", { x: bcx, y: y0 - 22, fill: P.gold, "font-family": FONT, "font-size": 11, "font-weight": 700, "text-anchor": "middle", text: "porous plug" }, svg);
    el("text", { x: bcx, y: y0 - 11, fill: P.gold, "font-family": MONO, "font-size": 8.5, "text-anchor": "middle", text: "Darcy drag  −ν d u" }, svg);

    /* shear layers trailing the block, rolling up into the wake */
    function shear(sign) {
      var pts = [], N = 40, y0s = ymid + sign * bs / 2;
      for (var i = 0; i <= N; i++) {
        var x = bx + bs + (domW - (bx + bs - x0)) * i / N;
        var xr = (x - (bx + bs)) / u;
        var y = ymid + sign * (0.55 * u + 0.28 * u * Math.min(1, xr / 1.2)) +
          sign * 0.34 * u * Math.min(1, xr / 2) * Math.exp(-xr / 11) * Math.sin(xr * 1.5 + 0.4);
        pts.push([x, i === 0 ? y0s : y]);
      }
      var d = "M" + pts[0][0].toFixed(1) + "," + pts[0][1].toFixed(1);
      for (var j = 1; j < pts.length; j++) {
        var a = pts[j - 1], b = pts[j], mx = ((a[0] + b[0]) / 2).toFixed(1);
        d += " C" + mx + "," + a[1].toFixed(1) + " " + mx + "," + b[1].toFixed(1) + " " + b[0].toFixed(1) + "," + b[1].toFixed(1);
      }
      el("path", { d: d, fill: "none", stroke: P.physics, "stroke-width": 1.5, "stroke-opacity": 0.6 }, svg);
    }
    shear(-1); shear(1);

    /* vortex street: alternating spiral glyphs */
    function vortex(cx, cy, r, cw) {
      var N = 44, pts = [], turns = 1.45;
      for (var i = 0; i <= N; i++) {
        var t = i / N, ang = (cw ? 1 : -1) * (turns * 2 * Math.PI * t) - (cw ? 1 : -1) * 0.5, rad = r * Math.pow(t, 0.7);
        pts.push([cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)]);
      }
      var d = "M" + pts[0][0].toFixed(1) + "," + pts[0][1].toFixed(1);
      for (var j = 1; j < pts.length; j++) d += " L" + pts[j][0].toFixed(1) + "," + pts[j][1].toFixed(1);
      el("path", { d: d, fill: "none", stroke: P.physics, "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round" }, svg);
      var e = pts[N], e2 = pts[N - 3], ah = Math.atan2(e[1] - e2[1], e[0] - e2[0]);
      el("path", {
        d: "M" + e[0].toFixed(1) + "," + e[1].toFixed(1) +
          " l" + (5.5 * Math.cos(ah + 2.5)).toFixed(1) + "," + (5.5 * Math.sin(ah + 2.5)).toFixed(1) +
          " l" + (5.5 * Math.cos(ah - 2.5)).toFixed(1) + "," + (5.5 * Math.sin(ah - 2.5)).toFixed(1) + " z",
        fill: P.physics
      }, svg);
    }
    var wx = bx + bs + 1.0 * u, nv = 0;
    for (var vi = 0; vi < 5; vi++) {
      var vx = wx + vi * 1.45 * u;
      if (vx > x1 - 0.35 * u) break;
      var top = vi % 2 === 0;
      vortex(vx, ymid + (top ? -1 : 1) * (0.62 + vi * 0.03) * u, (0.26 + vi * 0.04) * u, top);
      nv++;
    }
    el("text", { x: wx + Math.max(1, nv - 1) * 1.45 * u / 2, y: y0 - 12, fill: P.physics, "font-family": FONT, "font-size": 11, "text-anchor": "middle", text: "vortex street" }, svg);

    el("text", { x: x1, y: y1 + 15, fill: P.faint, "font-family": FONT, "font-size": 10, "text-anchor": "end", text: "outflow →" }, svg);
    el("text", { x: (x0 + x1) / 2, y: y1 + 31, fill: P.soft, "font-family": MONO, "font-size": 10.5, "text-anchor": "middle", text: "Re = 200   ·   8 × 4 domain   ·   the wake never settles" }, svg);
  };

  /* -- porous flow evolution animation (build panels once, tween the frames) -- */
  VIZ["flow-evolution"] = function (host, w) {
    var p = D.porous, P = pal(), A = p.anim, gd = p.grid, NF = A.frames.length;
    var xdom = [gd.x[0], gd.x[gd.x.length - 1]], ydom = [gd.y[0], gd.y[gd.y.length - 1]];
    var ctrls = playerBar(host, P, "t = 0", true);
    var mount = el("div", {}, host);
    var r = panelRow(mount, 3, w), pw = r.pw, ph = pw * (gd.ny / gd.nx) + 26;
    var errN = new Float64Array(gd.nx * gd.ny), ofN = new Float64Array(gd.nx * gd.ny), piN = new Float64Array(gd.nx * gd.ny);
    var pOf = heatmapPanel(r.row, { title: "numerical  |U|", values: A.frames[0].of, nx: gd.nx, ny: gd.ny, color: d3.interpolateViridis, vmin: 0, vmax: A.speed_max, cbar: true, xdom: xdom, ydom: ydom, box: gd.box, noAnim: true }, pw, ph);
    var pPi = heatmapPanel(r.row, { title: "PINN  |U|", values: A.frames[0].pinn, nx: gd.nx, ny: gd.ny, color: d3.interpolateViridis, vmin: 0, vmax: A.speed_max, cbar: true, xdom: xdom, ydom: ydom, box: gd.box, noAnim: true }, pw, ph);
    var pEr = heatmapPanel(r.row, { title: "|error|", values: A.frames[0].err, nx: gd.nx, ny: gd.ny, color: d3.interpolateMagma, vmin: 0, vmax: 0.6, cbar: true, xdom: xdom, ydom: ydom, box: gd.box, noAnim: true }, pw, ph);

    function renderPhase(phase) {
      var i0 = Math.min(Math.floor(phase), NF - 2), i1 = i0 + 1, t = phase - i0;
      var a = A.frames[i0], b = A.frames[i1], n = gd.nx * gd.ny;
      for (var k = 0; k < n; k++) {
        ofN[k] = lerp(a.of[k], b.of[k], t);
        piN[k] = lerp(a.pinn[k], b.pinn[k], t);
        errN[k] = lerp(a.err[k], b.err[k], t);
      }
      pOf.paint(ofN); pPi.paint(piN); pEr.paint(errN);
      var tt = lerp(a.t, b.t, t), held = (t < 0.5 ? a.held : b.held);
      ctrls.setLabel("t = " + tt.toFixed(0) + (held ? "   · label withheld" : ""));
      ctrls.setProgress(phase / (NF - 1));
    }
    animate(host, ctrls, NF - 1, 0.09, renderPhase, { loop: true });   // ~5 s per cycle, loops
  };

  /* -- scarcity comparison -- */
  VIZ["scarcity-comparison"] = function (host, w) {
    var p = D.porous, P = pal(), S = p.scarcity;
    htmlLegend(host, [
      { label: "data + physics loss", color: P.physics },
      { label: "data only", color: P.data }
    ]);
    var n = w > 820 ? 3 : 1, pw = (w - 14 * (n - 1)) / n;
    var wrap = el("div", { style: "display:flex;flex-wrap:wrap;gap:14px;justify-content:center" }, host);
    var ph = S.physics.slice().sort(function (a, b) { return a.frac - b.frac; });
    var da = S.data.slice().sort(function (a, b) { return a.frac - b.frac; });
    [["u", "velocity u"], ["v", "velocity v"], ["p", "pressure p"]].forEach(function (fld, k) {
      var cell = el("div", { style: "flex:1 1 " + (pw - 6) + "px;min-width:230px" }, wrap);
      lineChart(cell, {
        title: fld[1],
        series: [
          { x: ph.map(function (d) { return d.frac; }), y: ph.map(function (d) { return d[fld[0]]; }), color: P.physics, width: 2.2 },
          { x: da.map(function (d) { return d.frac; }), y: da.map(function (d) { return d[fld[0]]; }), color: P.data, width: 2.2 }
        ],
        points: [
          { x: ph.map(function (d) { return d.frac; }), y: ph.map(function (d) { return d[fld[0]]; }), color: P.physics, r: 3.4 },
          { x: da.map(function (d) { return d.frac; }), y: da.map(function (d) { return d[fld[0]]; }), color: P.data, r: 3.4 }
        ],
        xDomain: [0, 108], xLabel: "% of snapshots used", yLabel: k === 0 ? "RMSE" : "",
        height: 300, xTicks: 5, yFmt: ".3f", legend: false
      }, pw);
    });
  };

  /* -- scarcity field t=76 -- */
  VIZ["scarcity-field"] = function (host, w) {
    var p = D.porous, P = pal(), F = p.scarcity_field, gd = p.grid;
    var xdom = [gd.x[0], gd.x[gd.x.length - 1]], ydom = [gd.y[0], gd.y[gd.y.length - 1]];
    var r = panelRow(host, 3, w), pw = r.pw, ph = pw * (gd.ny / gd.nx) + 26;
    [["OpenFOAM (ground truth)", F.of], ["physics + 9 snapshots", F.physics], ["data only, 9 snapshots", F.data]]
      .forEach(function (c) {
        heatmapPanel(r.row, {
          title: c[0].replace("OpenFOAM", "numerical"), values: c[1], nx: gd.nx, ny: gd.ny, color: d3.interpolateViridis,
          vmin: 0, vmax: F.speed_max, cbar: true, xdom: xdom, ydom: ydom, box: gd.box
        }, pw, ph);
      });
  };

  /* ================================================================
   *  NN EXPLAINER  — live-ish training of a tiny MLP with a real weight
   *  diagram, animated signal flow, and the prediction curve morphing.
   * ================================================================ */
  VIZ["nn-explainer"] = function (host, w) {
    var N = D.nn_demo, P = pal();
    if (!N) { el("div", { text: "(nn_demo data missing)" }, host); return; }
    var L = N.layers;                         // [1, H, H, 1]
    var OFF = (function () {                  // flat-weight offsets
      var o = [], a = 0;
      o.push([a, a += L[0] * L[1]]);          // W1
      a += L[1];                              // b1
      o.push([a, a += L[1] * L[2]]);          // W2
      a += L[2];                              // b2
      o.push([a, a += L[2] * L[3]]);          // W3
      return o;
    })();

    var activeKey = "physics";
    var run = N.runs[activeKey], NS = run.length;

    /* ---- controls ---- */
    var top = el("div", { style: "display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;margin-bottom:12px" }, host);
    var seg = el("div", { style: "display:inline-flex;border:1px solid " + P.line + ";border-radius:7px;overflow:hidden;font:12px " + MONO }, top);
    function segBtn(label, key) {
      var b = el("button", {
        text: label, "data-k": key,
        style: "padding:5px 11px;border:0;cursor:pointer;background:" +
          (key === activeKey ? P.physics : P.surface) + ";color:" +
          (key === activeKey ? "#fff" : P.soft)
      }, seg);
      b.addEventListener("click", function () { switchRun(key); });
      return b;
    }
    segBtn("loss = data + physics", "physics");
    segBtn("loss = data only", "data_only");
    var ctrls = playerBar(host, P, "step 0", true);

    /* ---- layout: diagram | plot ---- */
    var wide = w > 800;
    var frame = el("div", {
      style: "display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start"
    }, host);
    var dw = wide ? Math.round(w * 0.44) : w;
    var pwid = wide ? w - dw - 18 : w;
    var diaBox = el("div", { style: "flex:0 0 " + dw + "px;max-width:100%" }, frame);
    var plotBox = el("div", { style: "flex:1 1 " + pwid + "px;min-width:260px" }, frame);

    /* ---- network diagram ---- */
    var DH = 300, pad = 26;
    var colX = L.map(function (_, i) { return pad + (dw - 2 * pad) * i / (L.length - 1); });
    var nodeY = L.map(function (n) {
      var ys = [];
      for (var k = 0; k < n; k++) ys.push(n === 1 ? DH / 2 : pad + (DH - 2 * pad) * k / (n - 1));
      return ys;
    });
    var dsvg = el("svg", { viewBox: "0 0 " + dw + " " + DH, width: "100%", height: DH, style: "display:block;overflow:visible" }, diaBox);
    el("text", { x: dw / 2, y: 12, "text-anchor": "middle", fill: P.soft, "font-family": FONT, "font-size": 12, text: "the network  ·  (t) → " + L.slice(1, -1).join(" → ") + " → (x)" }, dsvg);

    var edges = [];   // {el, li, i, j, wIdx}
    [[0, 1], [1, 2], [2, 3]].forEach(function (lp, li) {
      var a = lp[0], b = lp[1], off = OFF[li][0], nb = L[b];
      for (var i = 0; i < L[a]; i++) for (var j = 0; j < L[b]; j++) {
        var e = el("path", {
          d: "M" + colX[a] + "," + nodeY[a][i] + "C" + (colX[a] + colX[b]) / 2 + "," + nodeY[a][i] +
            " " + (colX[a] + colX[b]) / 2 + "," + nodeY[b][j] + " " + colX[b] + "," + nodeY[b][j],
          fill: "none", "stroke-width": 1, "stroke-opacity": 0.5,
          style: "transition:stroke .25s,stroke-width .25s,stroke-opacity .25s"
        }, dsvg);
        edges.push({ el: e, wIdx: off + i * nb + j });
      }
    });
    var nodeEls = [];
    L.forEach(function (n, li) {
      var arr = [];
      for (var k = 0; k < n; k++) {
        var c = el("circle", {
          cx: colX[li], cy: nodeY[li][k], r: li === 0 || li === L.length - 1 ? 9 : 6.5,
          fill: P.surface, stroke: P.soft, "stroke-width": 1.4,
          style: "transition:fill .3s"
        }, dsvg);
        arr.push(c);
      }
      nodeEls.push(arr);
    });
    el("text", { x: colX[0], y: nodeY[0][0] + 3.5, "text-anchor": "middle", fill: P.ink, "font-family": MONO, "font-size": 10, text: "t" }, dsvg);
    el("text", { x: colX[3], y: nodeY[3][0] + 3.5, "text-anchor": "middle", fill: P.ink, "font-family": MONO, "font-size": 10, text: "x" }, dsvg);

    /* travelling signal pulses (SMIL, decoupled from training) */
    if (!REDUCE) {
      for (var s = 0; s < 4; s++) {
        var a1 = (s * 3) % L[1], a2 = (s * 5 + 1) % L[2];
        var route = "M" + colX[0] + "," + nodeY[0][0] +
          " L" + colX[1] + "," + nodeY[1][a1] +
          " L" + colX[2] + "," + nodeY[2][a2] +
          " L" + colX[3] + "," + nodeY[3][0];
        var pulse = el("circle", { r: 3.2, fill: P.gold, opacity: 0 }, dsvg);
        el("animateMotion", { dur: "1.9s", begin: (s * 0.42) + "s", repeatCount: "indefinite", path: route, calcMode: "linear" }, pulse);
        el("animate", { attributeName: "opacity", dur: "1.9s", begin: (s * 0.42) + "s", repeatCount: "indefinite", values: "0;1;1;0", keyTimes: "0;0.12;0.85;1" }, pulse);
      }
    }

    /* ---- prediction plot (reuse lineChart, drive the dashed series) ---- */
    var plot = lineChart(plotBox, {
      series: [
        { x: N.t_grid, y: N.exact, color: P.truth, width: 2.0 },
        { x: N.t_grid, y: run[0].pred, color: P.physics, width: 2.6, dash: "7 5" }
      ],
      points: [{ x: N.points.map(function (p) { return p[0]; }), y: N.points.map(function (p) { return p[1]; }), color: P.ink }],
      xDomain: [0, N.params.T], yDomain: [-1.15, 1.15],
      bands: [{ x0: N.data_t_max, x1: N.params.T, label: "no data" }],
      xLabel: "time  t", yLabel: "x(t)", height: DH + 20, xTicks: 5, legend: false, animate: false
    }, pwid);
    var yb = plot.__y(-1.15);
    N.colloc.forEach(function (cx) {
      el("line", { x1: plot.__x(cx), x2: plot.__x(cx), y1: yb - 2, y2: yb - 8, stroke: P.gold, "stroke-width": 1.4, "stroke-opacity": 0.5 }, plot.__g);
    });
    var predPath = plot.__dashEls[0];

    /* ---- playback ---- */
    var wCur = run[0].w.slice(), predCur = run[0].pred.slice();
    function paintDiagram(wArr) {
      var mx = 0;
      for (var i = 0; i < wArr.length; i++) mx = Math.max(mx, Math.abs(wArr[i]));
      mx = mx || 1;
      edges.forEach(function (e) {
        var v = wArr[e.wIdx] || 0, a = Math.abs(v) / mx;
        e.el.setAttribute("stroke", v >= 0 ? P.physics : P.data);
        e.el.setAttribute("stroke-width", (0.4 + 3.4 * a).toFixed(2));
        e.el.setAttribute("stroke-opacity", (0.25 + 0.6 * a).toFixed(2));
      });
    }
    function render(phase) {
      var i0 = Math.min(Math.floor(phase), NS - 2), i1 = i0 + 1, t = easeInOut(phase - i0);
      var a = run[i0], b = run[i1];
      for (var j = 0; j < wCur.length; j++) wCur[j] = lerp(a.w[j], b.w[j], t);
      for (var m = 0; m < predCur.length; m++) predCur[m] = lerp(a.pred[m], b.pred[m], t);
      paintDiagram(wCur);
      predPath.setAttribute("d", plot.__pathFor(N.t_grid, predCur));
      var step = Math.round(lerp(a.step, b.step, phase - i0));
      ctrls.setLabel("step " + step.toLocaleString());
      ctrls.setProgress(phase / (NS - 1));
    }

    /* own rAF loop (listeners attached once; switching a run just resets it) */
    var phase = 0, playing = !REDUCE, raf = null, atEnd = false, visible = true, dragging = false;
    function setBtn() { ctrls.btn.textContent = atEnd ? "↻" : playing ? "❚❚" : "▶"; }
    function loop() {
      if (playing && visible && !dragging) {
        phase += 0.12;
        if (phase >= NS - 1 - 1e-6) { phase = 0; }   // loop the replay
        render(phase);
      }
      raf = requestAnimationFrame(loop);
    }
    ctrls.btn.addEventListener("click", function () {
      if (atEnd) { phase = 0; atEnd = false; playing = true; }
      else playing = !playing;
      setBtn();
    });
    function seek(e) {
      var r = ctrls.track.getBoundingClientRect();
      var f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      phase = f * (NS - 1 - 1e-6); atEnd = false; playing = false; setBtn(); render(phase);
    }
    ctrls.track.addEventListener("pointerdown", function (e) { dragging = true; try { ctrls.track.setPointerCapture(e.pointerId); } catch (x) {} seek(e); });
    ctrls.track.addEventListener("pointermove", function (e) { if (dragging) seek(e); });
    window.addEventListener("pointerup", function () { dragging = false; });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }).observe(host);
    }
    function switchRun(key) {
      if (key === activeKey) return;
      activeKey = key; run = N.runs[key]; NS = run.length;
      seg.querySelectorAll("button").forEach(function (b) {
        var on = b.getAttribute("data-k") === key;
        b.style.background = on ? (key === "physics" ? P.physics : P.data) : P.surface;
        b.style.color = on ? "#fff" : P.soft;
      });
      predPath.setAttribute("stroke", key === "physics" ? P.physics : P.data);
      phase = 0; atEnd = false; playing = !REDUCE; setBtn(); render(0);
    }
    var prevClean = host._cleanup;
    host._cleanup = function () { playing = false; if (raf) cancelAnimationFrame(raf); if (prevClean) prevClean(); };
    setBtn(); render(0);
    raf = requestAnimationFrame(loop);
  };

  /* ================================================================
   *  AQUIFER  (Example 3 -- the inverse problem)
   * ================================================================ */
  VIZ["aquifer-infer"] = function (host, w) {
    var A = D.aquifer, P = pal();
    var chip = el("div", {
      style: "font:12.5px " + MONO + ";color:" + P.soft + ";margin-bottom:6px"
    }, host);
    chip.innerHTML = 'inferred D &rarr; <b style="color:' + P.data + '">' +
      A.D_recovered.toFixed(2) + ' m&sup2;/s</b> &nbsp; (true ' + A.D_true.toFixed(1) +
      ', started at ' + A.D_init.toFixed(0) + ')';
    var ytop = Math.max(2.3, d3.max(A.infer.D.slice(1)) * 1.12);
    lineChart(host, {
      title: "The trainable D converges onto the true value, pulled there by the PDE residual alone",
      series: [{ x: A.infer.it, y: A.infer.D.map(function (d) { return Math.min(d, ytop); }), color: P.data, width: 2.4 }],
      hlines: [{ y: A.D_true, color: P.truth, dash: "2 3" }],
      xDomain: [0, A.infer.it[A.infer.it.length - 1]],
      yDomain: [0.6, ytop],
      xLabel: "training step", yLabel: "hydraulic diffusivity  D  (m²/s)",
      xFmt: "~s", height: 320,
      note: "starts at " + A.D_init.toFixed(0) + " m²/s, off the top"
    }, w);
  };

  VIZ["aquifer-wells"] = function (host, w) {
    var A = D.aquifer, P = pal();
    htmlLegend(host, [
      { label: "observed (5 gauges, hourly + noise)", color: P.gold },
      { label: "numerical solution", color: P.truth },
      { label: "PINN", color: P.physics }
    ]);
    var wells = A.wells.slice().sort(function (a, b) { return a.r - b.r; }).slice(0, 4);
    var n = w > 900 ? 4 : w > 480 ? 2 : 1;
    var pw = (w - 14 * (n - 1)) / n;
    var wrap = el("div", { style: "display:flex;flex-wrap:wrap;gap:14px;justify-content:center" }, host);
    var ymax = 0;
    wells.forEach(function (wl) { ymax = Math.max(ymax, d3.max(wl.of)); });
    wells.forEach(function (wl, k) {
      var cell = el("div", { style: "flex:1 1 " + (pw - 6) + "px;min-width:220px" }, wrap);
      lineChart(cell, {
        title: "well at r ≈ " + wl.r + " m",
        series: [
          { x: A.t_hours, y: wl.of, color: P.truth, width: 1.9 },
          { x: A.t_hours, y: wl.pinn, color: P.physics, width: 2.1, dash: "6 4" }
        ],
        points: [{ x: wl.obs.map(function (o) { return o[0]; }), y: wl.obs.map(function (o) { return o[1]; }), color: P.gold, r: 2.6 }],
        xDomain: [0, A.t_hours[A.t_hours.length - 1]], yDomain: [-0.15, ymax * 1.08],
        xLabel: "time (hours)", yLabel: k === 0 ? "pressure buildup  p" : "",
        height: 250, xTicks: 4, legend: false
      }, pw);
    });
  };

  VIZ["aquifer-field"] = function (host, w) {
    var A = D.aquifer, P = pal();
    var half = A.domain / 2, dom = [-half, half];
    var dots = A.well_xy;
    A.snaps.forEach(function (sn, row) {
      var r = panelRow(host, 3, w), pw = r.pw, ph = pw + 22;
      if (row > 0) r.row.style.marginTop = "14px";
      heatmapPanel(r.row, {
        title: "numerical   t = " + sn.t_h + " h", values: sn.of, nx: A.nx, ny: A.ny,
        color: d3.interpolateViridis, vmin: 0, vmax: sn.pmax, cbar: true,
        xdom: dom, ydom: dom, dots: dots, dotColor: P.gold
      }, pw, ph);
      heatmapPanel(r.row, {
        title: "PINN (from 5 sensors)", values: sn.pinn, nx: A.nx, ny: A.ny,
        color: d3.interpolateViridis, vmin: 0, vmax: sn.pmax, cbar: true,
        xdom: dom, ydom: dom, dots: dots, dotColor: P.gold
      }, pw, ph);
      heatmapPanel(r.row, {
        title: "|error|", values: sn.err, nx: A.nx, ny: A.ny,
        color: d3.interpolateMagma, vmin: 0, vmax: sn.emax, cbar: true,
        xdom: dom, ydom: dom, dots: dots, dotColor: P.gold
      }, pw, ph);
    });
  };

  /* ================================================================
   *  MOUNT + resize + theme
   * ================================================================ */
  var mounted = [];
  function renderAll() {
    document.querySelectorAll("[data-viz]").forEach(function (node) {
      var name = node.getAttribute("data-viz");
      if (!VIZ[name]) return;
      var w = Math.max(260, Math.floor(node.getBoundingClientRect().width || node.parentNode.getBoundingClientRect().width));
      if (node._cleanup) node._cleanup();
      clear(node);
      CURRENT_VIZ = name;
      try { VIZ[name](node, w); } catch (e) { console.error("viz " + name, e); }
      played[name] = true;              // subsequent re-renders (resize/theme) skip the intro animation
      CURRENT_VIZ = null;
      if (mounted.indexOf(node) < 0) mounted.push(node);
    });
  }

  function boot() {
    if (!window.d3) { setTimeout(boot, 50); return; }
    renderAll();
    var rt = null;
    var ro = new ResizeObserver(function () {
      clearTimeout(rt); rt = setTimeout(renderAll, 180);
    });
    document.querySelectorAll("[data-viz]").forEach(function (n) { ro.observe(n); });
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    (mq.addEventListener ? mq.addEventListener.bind(mq, "change") : mq.addListener.bind(mq))(renderAll);
    new MutationObserver(renderAll).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
