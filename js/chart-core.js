/* ApexChart — Core HTML5 Canvas Candlestick Engine (TradingView Feel) */
(function (global) {
  'use strict';

  const TC = (global.TradeChart = global.TradeChart || {});

  const PRICE_AXIS_W = 80;
  const TIME_AXIS_H = 28;

  const TRADING_SESSIONS = [
    {
      id: 'asian',
      label: 'Asian',
      startHour: 0,
      endHour: 8,
      fillLight: 'rgba(134, 201, 140, 0.085)',
      borderLight: 'rgba(98, 168, 106, 0.28)',
      textLight: '#5a9462',
      fillDark: 'rgba(134, 201, 140, 0.08)',
      borderDark: 'rgba(134, 201, 140, 0.26)',
      textDark: '#89cc8f'
    },
    {
      id: 'london',
      label: 'London',
      startHour: 8,
      endHour: 16,
      fillLight: 'rgba(104, 134, 204, 0.085)',
      borderLight: 'rgba(96, 126, 194, 0.28)',
      textLight: '#5573b3',
      fillDark: 'rgba(104, 134, 204, 0.09)',
      borderDark: 'rgba(120, 148, 214, 0.28)',
      textDark: '#8aa5e0'
    },
    {
      id: 'ny',
      label: 'New York',
      startHour: 13,
      endHour: 21,
      fillLight: 'rgba(139, 108, 214, 0.095)',
      borderLight: 'rgba(126, 92, 201, 0.30)',
      textLight: '#7350bd',
      fillDark: 'rgba(139, 108, 214, 0.11)',
      borderDark: 'rgba(155, 128, 224, 0.32)',
      textDark: '#b29be8'
    }
  ];

  function getThemeColors() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return isLight
      ? {
          bg: '#ffffff',
          grid: '#f1f2f5',
          border: '#e6e8ec',
          axisText: '#4b4f58',
          text: '#2f333c',
          watermark: 'rgba(47, 51, 60, 0.04)',
          crosshair: '#9ca0aa',
          crosshairBg: '#3a3e47',
          crosshairText: '#ffffff',
          up: '#89cc8f',
          upBorder: '#4e5650',
          upWick: '#4e5650',
          down: '#3f434c',
          downBorder: '#3f434c',
          downWick: '#4f535d',
          lastLine: '#8b8f99',
          lastBadgeBg: '#3a3e47',
          volUp: 'rgba(137, 204, 143, 0.28)',
          volDown: 'rgba(63, 67, 76, 0.14)',
          handleBg: '#ffffff',
          measureUpBg: 'rgba(139, 108, 214, 0.14)',
          measureUpBorder: '#7e5cc9',
          measureDownBg: 'rgba(140, 144, 154, 0.16)',
          measureDownBorder: '#787c86',
          hiLoText: 'rgba(63, 67, 76, 0.58)'
        }
      : {
          bg: '#131722',
          grid: '#1d222e',
          border: '#2a2e39',
          axisText: '#787b86',
          text: '#d1d4dc',
          watermark: 'rgba(209, 212, 220, 0.048)',
          crosshair: '#787b86',
          crosshairBg: '#363a45',
          crosshairText: '#ffffff',
          up: '#7ec084',
          upBorder: '#97d09c',
          upWick: '#7ec084',
          down: '#d1d4dc',
          downBorder: '#d1d4dc',
          downWick: '#a3a7b2',
          lastLine: '#787b86',
          lastBadgeBg: '#e5e7eb',
          volUp: 'rgba(126, 192, 132, 0.28)',
          volDown: 'rgba(156, 163, 175, 0.22)',
          handleBg: '#131722',
          measureUpBg: 'rgba(124, 92, 209, 0.20)',
          measureUpBorder: '#8b6de0',
          measureDownBg: 'rgba(130, 134, 142, 0.20)',
          measureDownBorder: '#8a8e98',
          hiLoText: 'rgba(209, 212, 220, 0.62)'
        };
  }

  function formatPrice(p, samplePrice) {
    if (!Number.isFinite(p)) return '—';
    const ref = Math.abs(samplePrice != null ? samplePrice : p);
    let decimals = 2;
    if (ref >= 1000) decimals = 2;
    else if (ref >= 100) decimals = 2;
    else if (ref >= 10) decimals = 3;
    else if (ref >= 1) decimals = 4;
    else if (ref >= 0.01) decimals = 5;
    else decimals = 6;
    return p.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function formatPercent(pct) {
    if (!Number.isFinite(pct)) return '—';
    const sign = pct > 0 ? '+' : '';
    return `${sign}${pct.toFixed(2)}%`;
  }

  function formatVolume(v) {
    if (!Number.isFinite(v)) return '—';
    if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(2) + 'K';
    return v.toFixed(v >= 10 ? 0 : 2);
  }

  function formatDuration(sec) {
    const abs = Math.max(0, Math.round(Math.abs(sec)));
    if (abs < 60) return `${abs}s`;
    const mins = Math.floor(abs / 60);
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    const remM = mins % 60;
    if (hours < 24) return remM ? `${hours}h ${remM}m` : `${hours}h`;
    const days = Math.floor(hours / 24);
    const remH = hours % 24;
    return remH ? `${days}d ${remH}h` : `${days}d`;
  }

  function formatAxisTime(ts, timeframe) {
    const d = new Date(ts * 1000);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mon = months[d.getUTCMonth()];
    const yy = String(d.getUTCFullYear()).slice(-2);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    if (timeframe === '1M') return `${mon} '${yy}`;
    if (timeframe === '1W' || timeframe === '1D') return `${dd} ${mon}`;
    if (hh === '00' && mm === '00') return `${dd} ${mon}`;
    return `${hh}:${mm}`;
  }

  function formatFullTime(ts) {
    const d = new Date(ts * 1000);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dow = days[d.getUTCDay()];
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mon = months[d.getUTCMonth()];
    const yyyy = String(d.getUTCFullYear()).slice(-2);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${dow} ${dd} ${mon} '${yyyy}  ${hh}:${mm}`;
  }

  class ChartEngine {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.candles = [];
      this.symbol = '';
      this.timeframe = '3m';
      this.showVolume = false;
      this.showSessions = true;
      this.showGrid = false;
      this.showWatermark = false;
      this.showHiLo = false;
      this._sessionsCache = null;
      this.autoScale = true;
      this.logScale = false;
      this.percentScale = false;
      this.magnet = false;

      // Viewport (index-space so weekend/holiday gaps don't distort bars)
      this.startIndex = 0;       // fractional left-most candle index
      this.visibleBars = 120;    // number of bars across plot width
      this.priceMin = 0;
      this.priceMax = 100;

      // Pointer & overlays
      this.mouse = { x: -1, y: -1, inside: false };
      this.snappedPoint = null;
      this.measure = null;       // { p1: { index, price }, p2: { index, price } }

      // Dimensions in CSS pixels
      this.width = 800;
      this.height = 500;
      this.dpr = window.devicePixelRatio || 1;
      this.plotW = 720;
      this.plotH = 472;

      this.resize();
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(200, Math.floor(rect.width));
      this.height = Math.max(150, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = this.width + 'px';
      this.canvas.style.height = this.height + 'px';
      this.plotW = Math.max(80, this.width - PRICE_AXIS_W);
      this.plotH = Math.max(80, this.height - TIME_AXIS_H);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.autoScale) this.fitPriceRange();
    }

    setData(candles, timeframe, symbol) {
      this.candles = candles || [];
      this.timeframe = timeframe || '3m';
      if (symbol != null) this.symbol = symbol;
      this._sessionsCache = null;
      this.resetView();
    }

    getSessions() {
      if (this._sessionsCache) return this._sessionsCache;
      const boxes = [];
      const active = new Map(); // `${dayKey}_${session.id}` -> box
      for (let i = 0; i < this.candles.length; i++) {
        const bar = this.candles[i];
        const d = new Date(bar.time * 1000);
        const dayKey = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
        const h = d.getUTCHours() + d.getUTCMinutes() / 60;
        for (const s of TRADING_SESSIONS) {
          if (h >= s.startHour && h < s.endHour) {
            const key = `${dayKey}_${s.id}`;
            let box = active.get(key);
            if (!box) {
              box = {
                id: s.id,
                label: s.label,
                def: s,
                startIdx: i,
                endIdx: i,
                high: bar.high,
                low: bar.low
              };
              active.set(key, box);
              boxes.push(box);
            } else {
              box.endIdx = i;
              if (bar.high > box.high) box.high = bar.high;
              if (bar.low < box.low) box.low = bar.low;
            }
          }
        }
      }
      this._sessionsCache = boxes;
      return boxes;
    }

    renderSessions(ctx, c, i0, i1) {
      if (!this.showSessions) return;
      if (this.timeframe === '1D' || this.timeframe === '1W' || this.timeframe === '1M') return;
      const boxes = this.getSessions();
      if (!boxes.length) return;
      const isLight = c.bg === '#ffffff';
      const halfBar = this.barSpacing * 0.5;

      ctx.save();
      ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "Trebuchet MS", "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';

      for (let b = 0; b < boxes.length; b++) {
        const box = boxes[b];
        if (box.endIdx < i0 - 1 || box.startIdx > i1 + 1) continue;
        const left = this.indexToX(box.startIdx) - halfBar;
        const right = this.indexToX(box.endIdx) + halfBar;
        const w = Math.max(1, right - left);
        const top = this.priceToY(box.high);
        const bottom = this.priceToY(box.low);
        const h = Math.max(1, bottom - top);
        const s = box.def;

        ctx.fillStyle = isLight ? s.fillLight : s.fillDark;
        ctx.fillRect(left, top, w, h);

        ctx.strokeStyle = isLight ? s.borderLight : s.borderDark;
        ctx.lineWidth = 0.75;
        ctx.strokeRect(Math.floor(left) + 0.5, Math.floor(top) + 0.5, Math.max(0, Math.round(w)), Math.max(0, Math.round(h)));

        if (w >= 34) {
          const lx = Math.max(4, left + 5);
          const ly = top > 18 ? top - 4 : Math.min(this.plotH - 6, top + 14);
          ctx.fillStyle = isLight ? s.textLight : s.textDark;
          ctx.fillText(box.label, lx, ly);
        }
      }
      ctx.restore();
    }

    getDefaultView() {
      const n = this.candles.length;
      if (n === 0) return { startIndex: 0, visibleBars: 120 };
      const visibleBars = Math.min(130, Math.max(40, Math.round(n * 0.68)));
      const rightPad = Math.max(10, Math.round(visibleBars * 0.14));
      return {
        startIndex: n - visibleBars + rightPad,
        visibleBars
      };
    }

    getLatestStartIndex() {
      const n = this.candles.length;
      const rightPad = Math.max(8, Math.round(this.visibleBars * 0.14));
      return n - this.visibleBars + rightPad;
    }

    isLatestOffscreen() {
      if (!this.candles.length) return false;
      const lastX = this.indexToX(this.candles.length - 1);
      return lastX > this.plotW + 24;
    }

    resetView() {
      if (!this.candles.length) return;
      const def = this.getDefaultView();
      this.visibleBars = def.visibleBars;
      this.startIndex = def.startIndex;
      this.autoScale = true;
      this.fitPriceRange();
    }

    get refPrice() {
      return this.candles.length ? this.candles[this.candles.length - 1].close : 100;
    }

    get percentBasePrice() {
      const n = this.candles.length;
      if (!n) return 100;
      const idx = Math.max(0, Math.min(n - 1, Math.floor(this.startIndex)));
      return this.candles[idx].close || this.candles[idx].open || 100;
    }

    get avgTimeStep() {
      const n = this.candles.length;
      if (n < 2) return 3600;
      const span = this.candles[n - 1].time - this.candles[0].time;
      return Math.max(1, Math.round(span / (n - 1)));
    }

    get barSpacing() {
      return this.plotW / this.visibleBars;
    }

    indexToX(idx) {
      return (idx - this.startIndex + 0.5) * this.barSpacing;
    }

    xToIndex(x) {
      return x / this.barSpacing + this.startIndex - 0.5;
    }

    indexToTime(idx) {
      const n = this.candles.length;
      if (n === 0) return 0;
      const i = Math.round(idx);
      if (i >= 0 && i < n) return this.candles[i].time;
      if (i < 0) return this.candles[0].time + i * this.avgTimeStep;
      return this.candles[n - 1].time + (i - (n - 1)) * this.avgTimeStep;
    }

    priceToY(price) {
      const padTop = 22;
      const padBot = 20;
      const usableH = Math.max(20, this.plotH - padTop - padBot);
      if (this.logScale && this.priceMin > 0 && this.priceMax > 0 && price > 0) {
        const lMin = Math.log(this.priceMin);
        const lMax = Math.log(this.priceMax);
        const ratio = (Math.log(price) - lMin) / Math.max(1e-12, lMax - lMin);
        return padTop + usableH * (1 - ratio);
      }
      const span = Math.max(1e-12, this.priceMax - this.priceMin);
      return padTop + usableH * (1 - (price - this.priceMin) / span);
    }

    yToPrice(y) {
      const padTop = 22;
      const padBot = 20;
      const usableH = Math.max(20, this.plotH - padTop - padBot);
      const ratio = 1 - (y - padTop) / usableH;
      if (this.logScale && this.priceMin > 0 && this.priceMax > 0) {
        const lMin = Math.log(this.priceMin);
        const lMax = Math.log(this.priceMax);
        return Math.exp(lMin + ratio * (lMax - lMin));
      }
      return this.priceMin + ratio * (this.priceMax - this.priceMin);
    }

    fitPriceRange() {
      const n = this.candles.length;
      if (n === 0) return;
      const i0 = Math.max(0, Math.floor(this.startIndex));
      const i1 = Math.min(n - 1, Math.ceil(this.startIndex + this.visibleBars));
      let min = Infinity;
      let max = -Infinity;
      for (let i = i0; i <= i1; i++) {
        const c = this.candles[i];
        if (c.low < min) min = c.low;
        if (c.high > max) max = c.high;
      }
      if (!Number.isFinite(min) || !Number.isFinite(max)) {
        min = this.candles[n - 1].low;
        max = this.candles[n - 1].high;
      }
      if (min === max) {
        const bump = Math.max(min * 0.01, 1e-4);
        min -= bump;
        max += bump;
      }
      const pad = (max - min) * 0.11;
      this.priceMin = this.logScale ? Math.max(min * 0.96, min - pad) : min - pad;
      this.priceMax = max + pad;
      if (this.logScale && this.priceMin <= 0) this.priceMin = Math.max(min * 0.5, 1e-6);
    }

    getDataPoint(x, y, forceMagnet) {
      const idx = Math.round(this.xToIndex(x));
      let price = this.yToPrice(y);
      const useMagnet = forceMagnet != null ? forceMagnet : this.magnet;
      if (useMagnet && idx >= 0 && idx < this.candles.length) {
        const c = this.candles[idx];
        const candidates = [c.open, c.high, c.low, c.close];
        let bestP = price;
        let bestDist = Infinity;
        for (const cand of candidates) {
          const d = Math.abs(this.priceToY(cand) - y);
          if (d < bestDist) {
            bestDist = d;
            bestP = cand;
          }
        }
        if (bestDist <= 48) price = bestP;
      }
      return { index: idx, price };
    }

    isInPriceAxis(x, y) {
      return x >= this.plotW && x <= this.width && y >= 0 && y < this.plotH;
    }

    isInTimeAxis(x, y) {
      return x >= 0 && x < this.plotW && y >= this.plotH && y <= this.height;
    }

    isInPlot(x, y) {
      return x >= 0 && x < this.plotW && y >= 0 && y < this.plotH;
    }

    zoomAt(x, factor) {
      const anchorIdx = this.xToIndex(x);
      const maxBars = Math.max(240, this.candles.length * 1.8);
      const nextBars = Math.min(Math.max(10, this.visibleBars * factor), maxBars);
      this.visibleBars = nextBars;
      const frac = Math.max(0, Math.min(1, x / Math.max(1, this.plotW)));
      this.startIndex = anchorIdx - frac * this.visibleBars + 0.5;
      this.clampHorizontal();
      if (this.autoScale) this.fitPriceRange();
    }

    scaleTimeAxis(dx) {
      // Dragging right compresses spacing (shows more bars) or expands smoothly like TradingView
      const factor = Math.exp(-dx * 0.0055);
      // Anchor near right edge (latest visible candle) so history expands leftwards
      this.zoomAt(this.plotW * 0.85, factor);
    }

    panBy(dx, dy) {
      const dBars = dx / this.barSpacing;
      this.startIndex -= dBars;
      this.clampHorizontal();

      if (!this.autoScale && dy !== 0) {
        if (this.logScale && this.priceMin > 0 && this.priceMax > 0) {
          const lSpan = Math.log(this.priceMax) - Math.log(this.priceMin);
          const dLog = (dy / Math.max(40, this.plotH - 42)) * lSpan;
          this.priceMin = Math.exp(Math.log(this.priceMin) + dLog);
          this.priceMax = Math.exp(Math.log(this.priceMax) + dLog);
        } else {
          const span = this.priceMax - this.priceMin;
          const dPrice = (dy / Math.max(40, this.plotH - 42)) * span;
          this.priceMin += dPrice;
          this.priceMax += dPrice;
        }
      } else if (this.autoScale) {
        this.fitPriceRange();
      }
    }

    scalePriceAxis(dy) {
      this.autoScale = false;
      const factor = Math.exp(dy * 0.0065);
      if (this.logScale && this.priceMin > 0 && this.priceMax > 0) {
        const lMin = Math.log(this.priceMin);
        const lMax = Math.log(this.priceMax);
        const mid = (lMin + lMax) / 2;
        const half = Math.max(1e-5, ((lMax - lMin) / 2) * factor);
        this.priceMin = Math.exp(mid - half);
        this.priceMax = Math.exp(mid + half);
      } else {
        const mid = (this.priceMin + this.priceMax) / 2;
        const half = Math.max(1e-8, ((this.priceMax - this.priceMin) / 2) * factor);
        this.priceMin = mid - half;
        this.priceMax = mid + half;
      }
    }

    clampHorizontal() {
      const n = this.candles.length;
      if (n === 0) return;
      const minStart = -this.visibleBars + 6;
      const maxStart = n - 4 + this.visibleBars * 0.45;
      this.startIndex = Math.max(minStart, Math.min(maxStart, this.startIndex));
    }

    formatAxisPrice(p) {
      if (this.percentScale) {
        const base = this.percentBasePrice;
        const pct = base ? ((p - base) / base) * 100 : 0;
        return formatPercent(pct);
      }
      return formatPrice(p, this.refPrice);
    }

    computePriceTicks() {
      const count = Math.max(4, Math.floor(this.plotH / 56));
      if (this.percentScale) {
        const base = this.percentBasePrice || 1;
        const minPct = ((this.priceMin - base) / base) * 100;
        const maxPct = ((this.priceMax - base) / base) * 100;
        const span = maxPct - minPct;
        if (!Number.isFinite(span) || span <= 0) return [];
        const rough = span / count;
        const pow = Math.pow(10, Math.floor(Math.log10(rough)));
        const norm = rough / pow;
        const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * pow;
        const ticks = [];
        for (let pct = Math.ceil(minPct / step) * step; pct <= maxPct + step * 0.01; pct += step) {
          ticks.push(base * (1 + pct / 100));
        }
        return ticks;
      }
      const span = this.priceMax - this.priceMin;
      if (!Number.isFinite(span) || span <= 0) return [];
      const rough = span / count;
      const pow = Math.pow(10, Math.floor(Math.log10(rough)));
      const norm = rough / pow;
      let step = 1;
      if (norm < 1.5) step = 1;
      else if (norm < 3) step = 2;
      else if (norm < 7) step = 5;
      else step = 10;
      step *= pow;

      const ticks = [];
      const first = Math.ceil(this.priceMin / step) * step;
      for (let v = first; v <= this.priceMax + step * 0.01; v += step) {
        ticks.push(v);
      }
      return ticks;
    }

    computeTimeTicks() {
      const approxPx = 98;
      const minBars = Math.max(1, Math.round(approxPx / this.barSpacing));
      const niceSteps = [1, 2, 3, 5, 10, 15, 20, 30, 50, 60, 100, 150, 200, 500];
      const step = niceSteps.find((s) => s >= minBars) || minBars;
      const ticks = [];
      const start = Math.floor(this.startIndex / step) * step;
      const end = Math.ceil(this.startIndex + this.visibleBars);
      for (let i = start; i <= end; i += step) {
        const x = this.indexToX(i);
        if (x >= 24 && x <= this.plotW - 24) {
          ticks.push({ index: i, x, time: this.indexToTime(i) });
        }
      }
      return ticks;
    }

    renderMeasureRuler(ctx, c) {
      const m = this.measure;
      if (!m) return;
      const x1 = this.indexToX(m.p1.index);
      const y1 = this.priceToY(m.p1.price);
      const x2 = this.indexToX(m.p2.index);
      const y2 = this.priceToY(m.p2.price);
      const isUp = m.p2.price >= m.p1.price;
      const bg = isUp ? c.measureUpBg : c.measureDownBg;
      const border = isUp ? c.measureUpBorder : c.measureDownBorder;

      const left = Math.min(x1, x2);
      const top = Math.min(y1, y2);
      const w = Math.abs(x2 - x1);
      const h = Math.abs(y2 - y1);

      ctx.save();
      ctx.fillStyle = bg;
      ctx.fillRect(left, top, w, h);

      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.floor(left) + 0.5, Math.floor(top) + 0.5, Math.max(0, w), Math.max(0, h));

      // Center guide arrows (horizontal & vertical)
      const midX = left + w / 2;
      const midY = top + h / 2;
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.moveTo(left, midY);
      ctx.lineTo(left + w, midY);
      ctx.moveTo(midX, top);
      ctx.lineTo(midX, top + h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Summary badge
      const diff = m.p2.price - m.p1.price;
      const pct = m.p1.price ? (diff / m.p1.price) * 100 : 0;
      const bars = Math.abs(Math.round(m.p2.index) - Math.round(m.p1.index));
      const dtSec = Math.abs(this.indexToTime(m.p2.index) - this.indexToTime(m.p1.index));
      const sign = diff >= 0 ? '+' : '';
      const line1 = `${sign}${formatPrice(diff, this.refPrice)} (${sign}${pct.toFixed(2)}%)`;
      const line2 = `${bars} bars, ${formatDuration(dtSec)}`;

      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const tw = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + 18;
      const th = 38;
      let bx = midX - tw / 2;
      let by = isUp ? top - th - 8 : top + h + 8;
      bx = Math.max(6, Math.min(this.plotW - tw - 6, bx));
      by = Math.max(6, Math.min(this.plotH - th - 6, by));

      ctx.fillStyle = border;
      roundRect(ctx, bx, by, tw, th, 5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(line1, bx + tw / 2, by + 13);
      ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(line2, bx + tw / 2, by + 27);
      ctx.restore();
    }

    render(drawingsOverlayFn) {
      const ctx = this.ctx;
      const c = getThemeColors();

      // Background
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, this.width, this.height);

      const priceTicks = this.computePriceTicks();
      const timeTicks = this.computeTimeTicks();

      // Subtle Grid lines (hidden by default for minimal look)
      if (this.showGrid) {
        ctx.save();
        ctx.strokeStyle = c.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const p of priceTicks) {
          const y = Math.floor(this.priceToY(p)) + 0.5;
          if (y >= 0 && y <= this.plotH) {
            ctx.moveTo(0, y);
            ctx.lineTo(this.plotW, y);
          }
        }
        for (const t of timeTicks) {
          const x = Math.floor(t.x) + 0.5;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, this.plotH);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Clip plot region
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, this.plotW, this.plotH);
      ctx.clip();

      // Subtle TradingView Watermark
      if (this.showWatermark && this.symbol) {
        ctx.save();
        const wmSize = Math.max(28, Math.min(72, Math.round(this.plotW * 0.068)));
        ctx.font = `700 ${wmSize}px -apple-system, BlinkMacSystemFont, "Trebuchet MS", "Segoe UI", sans-serif`;
        ctx.fillStyle = c.watermark;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${this.symbol}, ${this.timeframe}`, this.plotW / 2, this.plotH / 2);
        ctx.restore();
      }

      if (this.candles.length > 0) {
        const i0 = Math.max(0, Math.floor(this.startIndex) - 1);
        const i1 = Math.min(this.candles.length - 1, Math.ceil(this.startIndex + this.visibleBars) + 1);
        const bw = this.barSpacing;
        const bodyW = Math.max(1, Math.min(bw * 0.72, 26));

        // Track visible High/Low for crisp TV callout labels
        let visHi = -Infinity, visHiIdx = -1;
        let visLo = Infinity, visLoIdx = -1;

        // Trading Sessions overlay (Asian / London / New York UTC)
        this.renderSessions(ctx, c, i0, i1);

        // Candlesticks (razor-sharp pixel-aligned wicks & bodies)
        for (let i = i0; i <= i1; i++) {
          const bar = this.candles[i];
          if (i >= Math.floor(this.startIndex) && i <= Math.ceil(this.startIndex + this.visibleBars)) {
            if (bar.high > visHi) { visHi = bar.high; visHiIdx = i; }
            if (bar.low < visLo) { visLo = bar.low; visLoIdx = i; }
          }
          const isUp = bar.close >= bar.open;
          const fillCol = isUp ? c.up : c.down;
          const borderCol = isUp ? (c.upBorder || c.up) : (c.downBorder || c.down);
          const wickCol = isUp ? (c.upWick || c.up) : (c.downWick || c.down);
          const rawCx = this.indexToX(i);
          const cx = Math.floor(rawCx) + 0.5;
          const yHigh = this.priceToY(bar.high);
          const yLow = this.priceToY(bar.low);
          const yOpen = this.priceToY(bar.open);
          const yClose = this.priceToY(bar.close);

          // Wick
          ctx.strokeStyle = wickCol;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, yHigh);
          ctx.lineTo(cx, yLow);
          ctx.stroke();

          // Body
          const top = Math.min(yOpen, yClose);
          const h = Math.max(1, Math.abs(yClose - yOpen));
          ctx.fillStyle = fillCol;
          if (bodyW <= 1.5) {
            ctx.fillRect(cx - 0.5, top, 1, h);
          } else {
            const bx = rawCx - bodyW / 2;
            ctx.fillRect(bx, top, bodyW, h);
            if (isUp && c.upBorder && bodyW >= 3) {
              ctx.strokeStyle = borderCol;
              ctx.lineWidth = 0.85;
              ctx.strokeRect(Math.floor(bx) + 0.5, Math.floor(top) + 0.5, Math.max(1, Math.round(bodyW) - 1), Math.max(1, Math.round(h)));
            }
          }
        }

        // Visible High / Low callout markers
        if (this.showHiLo && visHiIdx >= 0 && visLoIdx >= 0 && i1 - i0 >= 12) {
          ctx.save();
          ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.fillStyle = c.hiLoText;
          ctx.strokeStyle = c.hiLoText;
          ctx.lineWidth = 1;
          ctx.textBaseline = 'middle';

          const drawCallout = (idx, price, isHigh) => {
            const x = this.indexToX(idx);
            const y = this.priceToY(price);
            if (y < 14 || y > this.plotH - 14) return;
            const onRight = x > this.plotW * 0.6;
            const tick = onRight ? -10 : 10;
            const label = formatPrice(price, this.refPrice);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + tick, y);
            ctx.stroke();
            ctx.textAlign = onRight ? 'right' : 'left';
            const ty = isHigh ? Math.max(12, y - 1) : Math.min(this.plotH - 12, y + 1);
            ctx.fillText(label, x + tick + (onRight ? -4 : 4), ty);
          };
          drawCallout(visHiIdx, visHi, true);
          drawCallout(visLoIdx, visLo, false);
          ctx.restore();
        }

        // Last price dashed line
        const last = this.candles[this.candles.length - 1];
        const lastY = Math.floor(this.priceToY(last.close)) + 0.5;
        if (lastY >= 0 && lastY <= this.plotH) {
          ctx.save();
          ctx.strokeStyle = c.lastLine || c.crosshair;
          ctx.globalAlpha = 0.8;
          ctx.setLineDash([2, 2]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, lastY);
          ctx.lineTo(this.plotW, lastY);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Drawings overlay
      if (drawingsOverlayFn) {
        drawingsOverlayFn(ctx, this, c);
      }

      // Measure ruler overlay
      this.renderMeasureRuler(ctx, c);

      // Magnet snap indicator dot
      if (this.snappedPoint && this.mouse.inside && this.isInPlot(this.mouse.x, this.mouse.y)) {
        const sx = this.indexToX(this.snappedPoint.index);
        const sy = this.priceToY(this.snappedPoint.price);
        ctx.save();
        ctx.strokeStyle = '#2962ff';
        ctx.fillStyle = c.handleBg;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Crosshair lines (vertical line snaps to candle center like TradingView)
      if (this.mouse.inside && this.isInPlot(this.mouse.x, this.mouse.y)) {
        const snappedIdx = Math.round(this.xToIndex(this.mouse.x));
        const cx = this.candles.length
          ? Math.floor(this.indexToX(snappedIdx)) + 0.5
          : Math.floor(this.mouse.x) + 0.5;
        const cy = Math.floor(this.mouse.y) + 0.5;
        ctx.save();
        ctx.strokeStyle = c.crosshair;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.lineTo(cx, this.plotH);
        ctx.moveTo(0, cy);
        ctx.lineTo(this.plotW, cy);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore(); // end plot clip

      // Axes borders
      ctx.strokeStyle = c.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(this.plotW + 0.5, 0);
      ctx.lineTo(this.plotW + 0.5, this.height);
      ctx.moveTo(0, this.plotH + 0.5);
      ctx.lineTo(this.width, this.plotH + 0.5);
      ctx.stroke();

      // Price axis labels
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = c.axisText;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const p of priceTicks) {
        const y = this.priceToY(p);
        if (y >= 11 && y <= this.plotH - 11) {
          ctx.fillText(this.formatAxisPrice(p), this.plotW + 8, y);
        }
      }

        // Last price badge on axis
      if (this.candles.length > 0) {
        const last = this.candles[this.candles.length - 1];
        const lastY = this.priceToY(last.close);
        if (lastY >= 0 && lastY <= this.plotH) {
          const badgeColor = c.lastBadgeBg || '#0e0e10';
          const badgeText = badgeColor === '#e5e7eb' ? '#111113' : '#ffffff';
          const label = this.formatAxisPrice(last.close);
          ctx.fillStyle = badgeColor;
          roundRect(ctx, this.plotW + 1, lastY - 9.5, PRICE_AXIS_W - 2, 19, 2);
          ctx.fill();
          ctx.fillStyle = badgeText;
          ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.fillText(label, this.plotW + 7, lastY + 0.5);
        }
      }

      // Time axis labels
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", "Segoe UI", sans-serif';
      ctx.fillStyle = c.axisText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const t of timeTicks) {
        const d = new Date(t.time * 1000);
        const isMidnight = this.timeframe !== '1D' && this.timeframe !== '1W' && this.timeframe !== '1M' && d.getUTCHours() === 0 && d.getUTCMinutes() === 0;
        ctx.font = isMidnight
          ? '600 11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", "Segoe UI", sans-serif'
          : '400 11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", "Segoe UI", sans-serif';
        ctx.fillStyle = isMidnight ? c.text : c.axisText;
        ctx.fillText(formatAxisTime(t.time, this.timeframe), t.x, this.plotH + TIME_AXIS_H / 2 + 0.5);
      }

      // Crosshair axis pills
      if (this.mouse.inside && this.isInPlot(this.mouse.x, this.mouse.y)) {
        // Price pill
        const hp = this.yToPrice(this.mouse.y);
        const py = Math.max(10, Math.min(this.plotH - 10, this.mouse.y));
        ctx.fillStyle = c.crosshairBg;
        roundRect(ctx, this.plotW + 1, py - 9.5, PRICE_AXIS_W - 2, 19, 2);
        ctx.fill();
        ctx.fillStyle = c.crosshairText;
        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.formatAxisPrice(hp), this.plotW + 7, py + 0.5);

        // Time pill (snapped to hovered candle)
        const idx = Math.round(this.xToIndex(this.mouse.x));
        const snappedX = this.candles.length ? this.indexToX(idx) : this.mouse.x;
        const ts = this.indexToTime(idx);
        const tLabel = formatFullTime(ts);
        ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", "Segoe UI", sans-serif';
        const tw = ctx.measureText(tLabel).width + 14;
        const tx = Math.max(tw / 2 + 2, Math.min(this.plotW - tw / 2 - 2, snappedX));
        ctx.fillStyle = c.crosshairBg;
        roundRect(ctx, tx - tw / 2, this.plotH + 3, tw, 21, 3);
        ctx.fill();
        ctx.fillStyle = c.crosshairText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tLabel, tx, this.plotH + 13.5);
      }
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  TC.ChartEngine = ChartEngine;
  TC.fmt = { formatPrice, formatPercent, formatVolume, formatDuration, formatAxisTime, formatFullTime, roundRect };
  TC.getThemeColors = getThemeColors;
})(window);
