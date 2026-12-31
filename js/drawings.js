/* ApexChart — Interactive Trading Drawing Tools Engine */
(function (global) {
  'use strict';

  const TC = (global.TradeChart = global.TradeChart || {});

  const DEFAULT_FIB_LEVELS = [
    { ratio: 0,     color: '#787b86', enabled: true },
    { ratio: 0.236, color: '#f23645', enabled: true },
    { ratio: 0.382, color: '#ff9800', enabled: true },
    { ratio: 0.5,   color: '#4caf50', enabled: true },
    { ratio: 0.618, color: '#089981', enabled: true },
    { ratio: 0.786, color: '#2962ff', enabled: true },
    { ratio: 1,     color: '#787b86', enabled: true },
    { ratio: 1.272, color: '#ab47bc', enabled: false },
    { ratio: 1.618, color: '#e91e63', enabled: false }
  ];

  let nextId = 1;
  function uid() {
    return 'drw_' + Date.now().toString(36) + '_' + (nextId++);
  }

  function cloneFibDefaults() {
    return DEFAULT_FIB_LEVELS.map((l) => ({ ...l }));
  }

  function hexToRgba(hex, alpha) {
    if (!hex || hex[0] !== '#') return `rgba(41, 98, 255, ${alpha})`;
    let h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function setDash(ctx, style) {
    if (style === 'dashed') ctx.setLineDash([7, 5]);
    else if (style === 'dotted') ctx.setLineDash([2, 3]);
    else ctx.setLineDash([]);
  }

  function createDrawing(type, pt, config) {
    const cfg = config || { accountSize: 10000, riskPct: 1, defaultRR: 2, currency: '$' };
    if (type === 'vline') {
      return {
        id: uid(),
        type: 'vline',
        index: pt.index,
        price: pt.price,
        color: '#2962ff',
        lineWidth: 1,
        dash: 'dashed',
        locked: false,
        hidden: false
      };
    }
    if (type === 'trendline') {
      return {
        id: uid(),
        type: 'trendline',
        p1: { ...pt },
        p2: { ...pt },
        color: '#9ca3af',
        lineWidth: 1,
        dash: 'solid',
        extendRight: false,
        locked: false,
        hidden: false
      };
    }
    if (type === 'rectangle') {
      return {
        id: uid(),
        type: 'rectangle',
        p1: { ...pt },
        p2: { ...pt },
        color: '#2962ff',
        lineWidth: 1,
        dash: 'solid',
        fillOpacity: 18,
        showMidline: true,
        locked: false,
        hidden: false
      };
    }
    if (type === 'fib') {
      return {
        id: uid(),
        type: 'fib',
        p1: { ...pt },
        p2: { ...pt },
        color: '#2962ff',
        lineWidth: 1,
        dash: 'solid',
        fillOpacity: 10,
        extendRight: false,
        showBg: true,
        showPrices: true,
        reverse: false,
        levels: cloneFibDefaults(),
        locked: false,
        hidden: false
      };
    }
    if (type === 'long' || type === 'short') {
      return {
        id: uid(),
        type,
        entryIndex: pt.index,
        endIndex: pt.index + 24,
        entry: pt.price,
        tp: pt.price,
        sl: pt.price,
        accountSize: cfg.accountSize,
        riskPct: cfg.riskPct,
        currency: cfg.currency || '$',
        lineWidth: 1,
        fillOpacity: 22,
        locked: false,
        hidden: false
      };
    }
    return null;
  }

  function initPositionDefaults(drawing, chart) {
    // Give instant sensible SL/TP when placed with a single click
    const span = Math.max(chart.priceMax - chart.priceMin, drawing.entry * 0.02);
    const riskDist = span * 0.08;
    const rr = 2;
    if (drawing.type === 'long') {
      drawing.sl = drawing.entry - riskDist;
      drawing.tp = drawing.entry + riskDist * rr;
    } else {
      drawing.sl = drawing.entry + riskDist;
      drawing.tp = drawing.entry - riskDist * rr;
    }
  }

  function calcPositionMetrics(d) {
    const isLong = d.type === 'long';
    const entry = d.entry;
    const tp = d.tp;
    const sl = d.sl;
    const riskDiff = isLong ? entry - sl : sl - entry;
    const rewardDiff = isLong ? tp - entry : entry - tp;
    const riskAbs = Math.abs(riskDiff);
    const rewardAbs = Math.abs(rewardDiff);
    const rr = riskAbs > 0 ? rewardAbs / riskAbs : 0;
    const riskPctPrice = entry > 0 ? (riskDiff / entry) * 100 : 0;
    const rewardPctPrice = entry > 0 ? (rewardDiff / entry) * 100 : 0;

    const acct = Number(d.accountSize) > 0 ? Number(d.accountSize) : 10000;
    const riskPctAcct = Number(d.riskPct) > 0 ? Number(d.riskPct) : 1;
    const riskMoney = acct * (riskPctAcct / 100);
    const qty = riskAbs > 0 ? riskMoney / riskAbs : 0;
    const rewardMoney = qty * rewardAbs;
    const valid = isLong ? (tp > entry && sl < entry) : (tp < entry && sl > entry);

    return {
      isLong,
      riskDiff,
      rewardDiff,
      riskAbs,
      rewardAbs,
      rr,
      riskPctPrice,
      rewardPctPrice,
      riskMoney,
      rewardMoney,
      qty,
      valid,
      currency: d.currency || '$'
    };
  }

  function formatMoney(v, sym) {
    const abs = Math.abs(v);
    const formatted = abs >= 1000
      ? abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : abs.toFixed(2);
    return (v < 0 ? '-' : '') + (sym || '$') + formatted;
  }

  function formatQty(q) {
    if (!Number.isFinite(q) || q <= 0) return '0';
    if (q >= 1000) return q.toLocaleString('en-US', { maximumFractionDigits: 1 });
    if (q >= 10) return q.toFixed(2);
    if (q >= 1) return q.toFixed(3);
    return q.toFixed(4);
  }

  function getHandles(d, chart) {
    if (d.type === 'vline') {
      return [
        { name: 'mid', x: chart.indexToX(d.index), y: chart.plotH * 0.5 }
      ];
    }
    if (d.type === 'trendline' || d.type === 'fib') {
      return [
        { name: 'p1', x: chart.indexToX(d.p1.index), y: chart.priceToY(d.p1.price) },
        { name: 'p2', x: chart.indexToX(d.p2.index), y: chart.priceToY(d.p2.price) }
      ];
    }
    if (d.type === 'rectangle') {
      const x1 = chart.indexToX(d.p1.index);
      const y1 = chart.priceToY(d.p1.price);
      const x2 = chart.indexToX(d.p2.index);
      const y2 = chart.priceToY(d.p2.price);
      return [
        { name: 'p1', x: x1, y: y1 },
        { name: 'p2', x: x2, y: y2 },
        { name: 'p1x2y', x: x1, y: y2 },
        { name: 'p2x1y', x: x2, y: y1 }
      ];
    }
    if (d.type === 'long' || d.type === 'short') {
      const x1 = chart.indexToX(d.entryIndex);
      const x2 = chart.indexToX(d.endIndex);
      const midX = (x1 + x2) / 2;
      return [
        { name: 'entry', x: x1, y: chart.priceToY(d.entry) },
        { name: 'end', x: x2, y: chart.priceToY(d.entry) },
        { name: 'tp', x: midX, y: chart.priceToY(d.tp) },
        { name: 'sl', x: midX, y: chart.priceToY(d.sl) }
      ];
    }
    return [];
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hitTestHandle(d, x, y, chart, extraPad = 0) {
    if (d.locked || d.hidden) return null;
    const handles = getHandles(d, chart);
    const radius = 9 + extraPad;
    for (const h of handles) {
      if (Math.hypot(x - h.x, y - h.y) <= radius) return h.name;
    }
    return null;
  }

  function hitTestBody(d, x, y, chart, extraPad = 0) {
    if (d.hidden) return false;
    const lineTol = 7 + extraPad;
    const boxTol = 4 + extraPad;
    if (d.type === 'vline') {
      const vx = chart.indexToX(d.index);
      return Math.abs(x - vx) <= lineTol && y >= 0 && y <= chart.plotH;
    }
    if (d.type === 'trendline') {
      let x1 = chart.indexToX(d.p1.index);
      let y1 = chart.priceToY(d.p1.price);
      let x2 = chart.indexToX(d.p2.index);
      let y2 = chart.priceToY(d.p2.price);
      if (d.extendRight && Math.abs(x2 - x1) > 0.5) {
        const slope = (y2 - y1) / (x2 - x1);
        const targetX = chart.plotW + 20;
        if (x2 > x1) {
          y2 = y1 + slope * (targetX - x1);
          x2 = targetX;
        }
      }
      return distToSegment(x, y, x1, y1, x2, y2) <= lineTol;
    }
    if (d.type === 'rectangle') {
      const x1 = Math.min(chart.indexToX(d.p1.index), chart.indexToX(d.p2.index));
      const x2 = Math.max(chart.indexToX(d.p1.index), chart.indexToX(d.p2.index));
      const y1 = Math.min(chart.priceToY(d.p1.price), chart.priceToY(d.p2.price));
      const y2 = Math.max(chart.priceToY(d.p1.price), chart.priceToY(d.p2.price));
      return x >= x1 - boxTol && x <= x2 + boxTol && y >= y1 - boxTol && y <= y2 + boxTol;
    }
    if (d.type === 'long' || d.type === 'short') {
      const x1 = Math.min(chart.indexToX(d.entryIndex), chart.indexToX(d.endIndex));
      const x2 = Math.max(chart.indexToX(d.entryIndex), chart.indexToX(d.endIndex));
      const ys = [chart.priceToY(d.entry), chart.priceToY(d.tp), chart.priceToY(d.sl)];
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      return x >= x1 - boxTol && x <= x2 + boxTol && y >= minY - boxTol && y <= maxY + boxTol;
    }
    if (d.type === 'fib') {
      const x1 = chart.indexToX(d.p1.index);
      const x2 = chart.indexToX(d.p2.index);
      const left = Math.min(x1, x2);
      const right = d.extendRight ? chart.plotW : Math.max(x1, x2);
      if (x < left - lineTol || x > right + lineTol) return false;
      const pStart = d.reverse ? d.p2.price : d.p1.price;
      const pEnd = d.reverse ? d.p1.price : d.p2.price;
      const enabled = (d.levels || []).filter((l) => l.enabled);
      for (const lvl of enabled) {
        const price = pEnd + (pStart - pEnd) * lvl.ratio;
        const ly = chart.priceToY(price);
        if (Math.abs(y - ly) <= lineTol) return true;
      }
      return distToSegment(x, y, x1, chart.priceToY(d.p1.price), x2, chart.priceToY(d.p2.price)) <= lineTol;
    }
    return false;
  }

  function applyHandleDrag(d, handle, pt) {
    if (d.type === 'vline') {
      if (handle === 'mid') d.index = pt.index;
    } else if (d.type === 'trendline' || d.type === 'fib') {
      if (handle === 'p1') d.p1 = { ...pt };
      else if (handle === 'p2') d.p2 = { ...pt };
    } else if (d.type === 'rectangle') {
      if (handle === 'p1') d.p1 = { ...pt };
      else if (handle === 'p2') d.p2 = { ...pt };
      else if (handle === 'p1x2y') {
        d.p1.index = pt.index;
        d.p2.price = pt.price;
      } else if (handle === 'p2x1y') {
        d.p2.index = pt.index;
        d.p1.price = pt.price;
      }
    } else if (d.type === 'long' || d.type === 'short') {
      if (handle === 'entry') {
        const dp = pt.price - d.entry;
        const di = pt.index - d.entryIndex;
        d.entry = pt.price;
        d.tp += dp;
        d.sl += dp;
        d.entryIndex += di;
        d.endIndex = Math.max(d.entryIndex + 2, d.endIndex + di);
      } else if (handle === 'end') {
        d.endIndex = Math.max(d.entryIndex + 2, pt.index);
      } else if (handle === 'tp') {
        d.tp = pt.price;
      } else if (handle === 'sl') {
        d.sl = pt.price;
      }
    }
  }

  function snapshotForMove(d) {
    return JSON.parse(JSON.stringify(d));
  }

  function applyMoveDelta(d, orig, dIdx, dPrice) {
    if (d.type === 'vline') {
      d.index = orig.index + dIdx;
    } else if (d.type === 'trendline' || d.type === 'rectangle' || d.type === 'fib') {
      d.p1 = { index: orig.p1.index + dIdx, price: orig.p1.price + dPrice };
      d.p2 = { index: orig.p2.index + dIdx, price: orig.p2.price + dPrice };
    } else if (d.type === 'long' || d.type === 'short') {
      d.entryIndex = orig.entryIndex + dIdx;
      d.endIndex = orig.endIndex + dIdx;
      d.entry = orig.entry + dPrice;
      d.tp = orig.tp + dPrice;
      d.sl = orig.sl + dPrice;
    }
  }

  // ---------- Rendering ----------
  function renderAll(ctx, chart, theme, drawings, selectedId, activeDraft, isDragging, hoveredId) {
    for (const d of drawings) {
      if (d.hidden) continue;
      const isSel = d.id === selectedId;
      const isHover = d.id === hoveredId;
      renderOne(ctx, chart, theme, d, isSel, isSel && isDragging, isHover);
    }
    if (activeDraft) {
      renderOne(ctx, chart, theme, activeDraft, true, true, true);
    }
  }

  function renderOne(ctx, chart, theme, d, isSelected, showStats, isHovered) {
    ctx.save();
    if (d.type === 'vline') renderVLine(ctx, chart, theme, d, isSelected);
    else if (d.type === 'trendline') renderTrendline(ctx, chart, theme, d, isSelected, showStats);
    else if (d.type === 'rectangle') renderRectangle(ctx, chart, theme, d, isSelected, showStats);
    else if (d.type === 'fib') renderFib(ctx, chart, theme, d, isSelected);
    else if (d.type === 'long' || d.type === 'short') renderPosition(ctx, chart, theme, d, isSelected, Boolean(isHovered || showStats));

    if (isSelected && !d.locked) {
      const handles = getHandles(d, chart);
      for (const h of handles) {
        ctx.beginPath();
        ctx.arc(h.x, h.y, 4.8, 0, Math.PI * 2);
        ctx.fillStyle = theme.handleBg;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = d.type === 'long' ? '#6c4bc4' : d.type === 'short' ? '#6b6f78' : (d.color || '#686d78');
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawPill(ctx, text, x, y, bg, fg, align = 'center') {
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const w = ctx.measureText(text).width + 12;
    const h = 18;
    let rx = x - w / 2;
    if (align === 'left') rx = x;
    else if (align === 'right') rx = x - w;
    const ry = y - h / 2;
    ctx.fillStyle = bg;
    TC.fmt.roundRect(ctx, rx, ry, w, h, 3);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + w / 2, ry + h / 2 + 0.5);
    return w;
  }

  function renderVLine(ctx, chart, theme, d, isSelected) {
    const x = Math.round(chart.indexToX(d.index)) + 0.5;
    if (x < -10 || x > chart.plotW + 10) return;
    ctx.strokeStyle = d.color || '#2962ff';
    ctx.lineWidth = (d.lineWidth || 1) + (isSelected ? 0.5 : 0);
    setDash(ctx, d.dash || 'dashed');
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, chart.plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Timestamp pill at bottom of the line
    const ts = chart.indexToTime(d.index);
    const label = TC.fmt.formatAxisTime(ts, chart.timeframe);
    const clampedX = Math.max(52, Math.min(chart.plotW - 52, x));
    drawPill(ctx, label, clampedX, chart.plotH - 13, d.color || '#2962ff', '#ffffff');
  }

  function renderTrendline(ctx, chart, theme, d, isSelected, showStats) {
    const x1 = chart.indexToX(d.p1.index);
    const y1 = chart.priceToY(d.p1.price);
    let x2 = chart.indexToX(d.p2.index);
    let y2 = chart.priceToY(d.p2.price);

    let ex = x2;
    let ey = y2;
    if (d.extendRight && Math.abs(x2 - x1) > 0.5 && x2 > x1) {
      const slope = (y2 - y1) / (x2 - x1);
      ex = chart.plotW + 20;
      ey = y1 + slope * (ex - x1);
    }

    const c = (d.color || '#9ca3af').toLowerCase();
    if (c === '#9ca3af' && Math.hypot(ex - x1, ey - y1) > 1 && typeof ctx.createLinearGradient === 'function') {
      const isLight = theme.bg === '#ffffff';
      const grad = ctx.createLinearGradient(x1, y1, ex, ey);
      if (isLight) {
        grad.addColorStop(0, '#6a6e78');
        grad.addColorStop(1, '#b2b6c0');
      } else {
        grad.addColorStop(0, '#787c88');
        grad.addColorStop(1, '#c8ccd6');
      }
      ctx.strokeStyle = grad;
    } else {
      ctx.strokeStyle = d.color || '#9ca3af';
    }
    ctx.lineWidth = 1;
    setDash(ctx, d.dash);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);

    if (showStats || isSelected) {
      const dp = d.p2.price - d.p1.price;
      const pct = d.p1.price !== 0 ? (dp / d.p1.price) * 100 : 0;
      const bars = Math.round(d.p2.index - d.p1.index);
      const sign = dp >= 0 ? '+' : '';
      const label = `${sign}${TC.fmt.formatPrice(dp, chart.refPrice)} (${sign}${pct.toFixed(2)}%) · ${bars} bars`;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 18;
      drawPill(ctx, label, mx, Math.max(14, Math.min(chart.plotH - 14, my)), 'rgba(30,34,45,0.92)', '#e6e8ee');
    }
  }

  function renderRectangle(ctx, chart, theme, d, isSelected, showStats) {
    const x1 = chart.indexToX(d.p1.index);
    const y1 = chart.priceToY(d.p1.price);
    const x2 = chart.indexToX(d.p2.index);
    const y2 = chart.priceToY(d.p2.price);
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);

    const alpha = (d.fillOpacity != null ? d.fillOpacity : 18) / 100;
    ctx.fillStyle = hexToRgba(d.color || '#2962ff', alpha);
    ctx.fillRect(rx, ry, rw, rh);

    ctx.strokeStyle = d.color || '#2962ff';
    ctx.lineWidth = d.lineWidth || 1;
    setDash(ctx, d.dash);
    ctx.strokeRect(rx, ry, rw, rh);

    if (d.showMidline && rh > 20) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(rx, ry + rh / 2);
      ctx.lineTo(rx + rw, ry + rh / 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.setLineDash([]);

    if ((isSelected || showStats) && rw > 20) {
      const hi = Math.max(d.p1.price, d.p2.price);
      const lo = Math.min(d.p1.price, d.p2.price);
      const diff = hi - lo;
      const pct = lo > 0 ? (diff / lo) * 100 : 0;
      const label = `Zone: ${TC.fmt.formatPrice(diff, chart.refPrice)} (${pct.toFixed(2)}%)`;
      drawPill(ctx, label, rx + rw / 2, Math.max(12, ry - 12), 'rgba(30,34,45,0.92)', '#e6e8ee');
    }
  }

  function renderFib(ctx, chart, theme, d, isSelected) {
    const x1 = chart.indexToX(d.p1.index);
    const y1 = chart.priceToY(d.p1.price);
    const x2 = chart.indexToX(d.p2.index);
    const y2 = chart.priceToY(d.p2.price);

    const left = Math.min(x1, x2);
    const right = d.extendRight ? chart.plotW : Math.max(x1, x2, left + 40);
    const width = Math.max(40, right - left);

    const pStart = d.reverse ? d.p2.price : d.p1.price;
    const pEnd = d.reverse ? d.p1.price : d.p2.price;
    const enabled = (d.levels || []).filter((l) => l.enabled).sort((a, b) => a.ratio - b.ratio);

    // Background shaded bands between consecutive enabled levels
    if (d.showBg && enabled.length >= 2) {
      const alpha = Math.max(0.04, Math.min(0.3, (d.fillOpacity != null ? d.fillOpacity : 10) / 100));
      for (let i = 0; i < enabled.length - 1; i++) {
        const a = enabled[i];
        const b = enabled[i + 1];
        const pa = pEnd + (pStart - pEnd) * a.ratio;
        const pb = pEnd + (pStart - pEnd) * b.ratio;
        const ya = chart.priceToY(pa);
        const yb = chart.priceToY(pb);
        ctx.fillStyle = hexToRgba(b.color, alpha);
        ctx.fillRect(left, Math.min(ya, yb), width, Math.abs(yb - ya));
      }
    }

    // Diagonal anchor guide
    ctx.save();
    ctx.strokeStyle = d.color || '#787b86';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();

    // Level lines + labels
    const refP = chart.refPrice;
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'bottom';
    for (const lvl of enabled) {
      const price = pEnd + (pStart - pEnd) * lvl.ratio;
      const ly = Math.round(chart.priceToY(price)) + 0.5;
      if (ly < -20 || ly > chart.plotH + 20) continue;

      ctx.strokeStyle = lvl.color;
      ctx.lineWidth = (lvl.ratio === 0 || lvl.ratio === 1 || lvl.ratio === 0.618) ? Math.max(1.4, d.lineWidth || 1) : (d.lineWidth || 1);
      setDash(ctx, d.dash);
      ctx.beginPath();
      ctx.moveTo(left, ly);
      ctx.lineTo(right, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      const label = d.showPrices
        ? `${lvl.ratio} (${TC.fmt.formatPrice(price, refP)})`
        : `${lvl.ratio}`;
      const tx = left + 5;
      // Subtle readable text halo
      ctx.fillStyle = theme.bg;
      ctx.globalAlpha = 0.78;
      const tw = ctx.measureText(label).width;
      ctx.fillRect(tx - 2, ly - 13, tw + 4, 12);
      ctx.globalAlpha = 1;
      ctx.fillStyle = lvl.color;
      ctx.textAlign = 'left';
      ctx.fillText(label, tx, ly - 1);
    }

    if (isSelected) {
      ctx.strokeStyle = 'rgba(41,98,255,0.4)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.strokeRect(left, Math.min(y1, y2), Math.max(40, Math.abs(x2 - x1)), Math.abs(y2 - y1));
      ctx.setLineDash([]);
    }
  }

  function renderPosition(ctx, chart, theme, d, isSelected, showDetails) {
    const m = calcPositionMetrics(d);
    const x1 = chart.indexToX(d.entryIndex);
    const x2 = chart.indexToX(d.endIndex);
    const left = Math.min(x1, x2);
    const right = Math.max(x1, x2);
    const width = Math.max(18, right - left);

    const yEntry = chart.priceToY(d.entry);
    const yTP = chart.priceToY(d.tp);
    const ySL = chart.priceToY(d.sl);
    const alpha = Math.max(0.10, Math.min(0.50, (d.fillOpacity != null ? d.fillOpacity : 22) / 100));

    // Profit (Target) Zone — soft lavender / violet
    const tpTop = Math.min(yEntry, yTP);
    const tpH = Math.abs(yTP - yEntry);
    ctx.fillStyle = `rgba(139, 108, 214, ${alpha})`;
    ctx.fillRect(left, tpTop, width, tpH);
    ctx.strokeStyle = 'rgba(126, 92, 201, 0.68)';
    ctx.lineWidth = 1;
    ctx.strokeRect(left, tpTop, width, tpH);

    // Loss (Stop) Zone — soft cool grey
    const slTop = Math.min(yEntry, ySL);
    const slH = Math.abs(ySL - yEntry);
    ctx.fillStyle = `rgba(150, 154, 163, ${alpha * 0.90})`;
    ctx.fillRect(left, slTop, width, slH);
    ctx.strokeStyle = 'rgba(131, 135, 144, 0.62)';
    ctx.lineWidth = 1;
    ctx.strokeRect(left, slTop, width, slH);

    // Entry line
    ctx.strokeStyle = theme.bg === '#ffffff' ? '#636770' : theme.text;
    ctx.lineWidth = isSelected ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(left, Math.round(yEntry) + 0.5);
    ctx.lineTo(left + width, Math.round(yEntry) + 0.5);
    ctx.stroke();

    // Only show Target / Stop / RR badges on hover (or active drag)
    if (!showDetails) return;

    const midX = left + width / 2;
    const refP = chart.refPrice;

    // Target badge
    const tpSign = m.rewardDiff >= 0 ? '+' : '';
    const tpLabel = width > 140
      ? `Target: ${tpSign}${TC.fmt.formatPrice(m.rewardDiff, refP)} (${tpSign}${m.rewardPctPrice.toFixed(2)}%) · ${formatMoney(m.valid ? m.rewardMoney : 0, m.currency)}`
      : `TP ${tpSign}${m.rewardPctPrice.toFixed(2)}%`;
    const tpBadgeY = m.isLong ? tpTop - 11 : tpTop + tpH + 11;
    drawPill(ctx, tpLabel, midX, Math.max(11, Math.min(chart.plotH - 11, tpBadgeY)), '#7e5cc9', '#ffffff');

    // Stop badge
    const slSign = m.riskDiff >= 0 ? '-' : '+';
    const slLabel = width > 140
      ? `Stop: ${slSign}${TC.fmt.formatPrice(m.riskAbs, refP)} (${slSign}${Math.abs(m.riskPctPrice).toFixed(2)}%) · ${formatMoney(-m.riskMoney, m.currency)}`
      : `SL ${slSign}${Math.abs(m.riskPctPrice).toFixed(2)}%`;
    const slBadgeY = m.isLong ? slTop + slH + 11 : slTop - 11;
    drawPill(ctx, slLabel, midX, Math.max(11, Math.min(chart.plotH - 11, slBadgeY)), '#838790', '#ffffff');

    // Center Entry + RR ratio badge
    const rrStr = m.riskAbs > 0 ? m.rr.toFixed(2) : '∞';
    const sideLabel = m.isLong ? 'LONG' : 'SHORT';
    const entryLabel = width > 130
      ? `${sideLabel} · R/R ${rrStr} · Qty ${formatQty(m.qty)}`
      : `R/R ${rrStr}`;
    const entryBg = m.valid ? (m.isLong ? '#5e43a3' : '#555963') : '#70635d';
    drawPill(ctx, entryLabel, midX, yEntry, entryBg, '#ffffff');
  }

  function describeDrawing(d, chart) {
    const refP = chart.refPrice;
    if (d.type === 'vline') {
      const ts = chart.indexToTime(d.index);
      return {
        title: 'Vertical Line',
        sub: TC.fmt.formatFullTime(ts),
        color: d.color || '#2962ff'
      };
    }
    if (d.type === 'trendline') {
      const dp = d.p2.price - d.p1.price;
      const pct = d.p1.price ? (dp / d.p1.price) * 100 : 0;
      return {
        title: 'Trend Line',
        sub: `${dp >= 0 ? '+' : ''}${pct.toFixed(2)}% · ${Math.abs(Math.round(d.p2.index - d.p1.index))} bars`,
        color: d.color || '#2962ff'
      };
    }
    if (d.type === 'rectangle') {
      const hi = Math.max(d.p1.price, d.p2.price);
      const lo = Math.min(d.p1.price, d.p2.price);
      return {
        title: 'Rectangle',
        sub: `${TC.fmt.formatPrice(lo, refP)} – ${TC.fmt.formatPrice(hi, refP)}`,
        color: d.color || '#2962ff'
      };
    }
    if (d.type === 'fib') {
      return {
        title: 'Fib Retracement',
        sub: `${TC.fmt.formatPrice(d.p1.price, refP)} → ${TC.fmt.formatPrice(d.p2.price, refP)}`,
        color: '#ff9800'
      };
    }
    if (d.type === 'long' || d.type === 'short') {
      const m = calcPositionMetrics(d);
      return {
        title: d.type === 'long' ? 'Long Position' : 'Short Position',
        sub: `R/R 1:${m.riskAbs > 0 ? m.rr.toFixed(2) : '∞'} @ ${TC.fmt.formatPrice(d.entry, refP)}`,
        color: d.type === 'long' ? '#6c4bc4' : '#6b6f78'
      };
    }
    return { title: d.type, sub: '', color: '#2962ff' };
  }

  TC.Drawings = {
    DEFAULT_FIB_LEVELS,
    cloneFibDefaults,
    createDrawing,
    initPositionDefaults,
    calcPositionMetrics,
    formatMoney,
    formatQty,
    hitTestHandle,
    hitTestBody,
    applyHandleDrag,
    snapshotForMove,
    applyMoveDelta,
    renderAll,
    describeDrawing
  };
})(window);
