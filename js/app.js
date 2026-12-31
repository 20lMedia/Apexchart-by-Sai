/* ApexChart — Application Controller */
(function (global) {
  'use strict';

  const TC = global.TradeChart;
  const CSV = TC.CSV;
  const D = TC.Drawings;

  const STORAGE_KEYS = {
    theme: 'apexchart_theme_v2',
    risk: 'apexchart_risk_cfg',
    drawingsPrefix: 'apexchart_drawings_',
    preferredTf: 'apexchart_tf'
  };

  const state = {
    baseDatasetKey: 'BTCUSDT_DEMO',
    datasetKey: 'BTCUSDT_DEMO',
    symbol: 'BTCUSDT',
    baseTimeframe: '3m',
    timeframe: '3m',
    preferredTf: null,
    baseCandles: [],
    isDemo: true,

    activeTool: 'cursor',
    stayInDrawing: false,
    hideAll: false,

    drawings: [],
    selectedId: null,
    hoveredId: null,
    activeDraft: null,   // in-progress drawing (trendline/rect/fib)
    draftAnchorLocked: false,

    history: [],
    historyIdx: -1,

    riskConfig: {
      accountSize: 10000,
      riskPct: 1,
      defaultRR: 2,
      currency: '$'
    },

    // Drag / gesture interaction state
    drag: null, // { mode: 'pan'|'scaleY'|'scaleX'|'handle'|'move'|'draft'|'measure', ... }
    activePointers: new Map(), // pointerId -> { x, y }
    pinch: null, // { dist, midX, midY }
    inertiaRaf: 0,
    viewAnimRaf: 0,
    pendingCSV: null, // { fileName, raw }
    editingDrawingId: null,
    rafPending: false
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const canvas = $('chart-canvas');
  const chart = new TC.ChartEngine(canvas);

  // ---------- Utility ----------
  function toast(msg, type = '') {
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    $('toast-container').appendChild(el);
    setTimeout(() => el.remove(), 2900);
  }

  function updateScrollLatestButton() {
    const btn = $('btn-scroll-latest');
    if (btn) btn.hidden = !chart.isLatestOffscreen();
  }

  function scheduleRender() {
    if (state.rafPending) return;
    state.rafPending = true;
    requestAnimationFrame(() => {
      state.rafPending = false;
      const drawFn = state.hideAll
        ? null
        : (ctx, eng, theme) =>
            D.renderAll(
              ctx,
              eng,
              theme,
              state.drawings,
              state.selectedId,
              state.activeDraft,
              Boolean(state.drag && (state.drag.mode === 'handle' || state.drag.mode === 'move' || state.drag.mode === 'draft')),
              state.hoveredId
            );
      chart.render(drawFn);
      updateScrollLatestButton();
    });
  }

  function stopMotion() {
    if (state.inertiaRaf) {
      cancelAnimationFrame(state.inertiaRaf);
      state.inertiaRaf = 0;
    }
    if (state.viewAnimRaf) {
      cancelAnimationFrame(state.viewAnimRaf);
      state.viewAnimRaf = 0;
    }
  }

  function startInertia(vxPxPerMs) {
    stopMotion();
    let v = Math.max(-2.8, Math.min(2.8, vxPxPerMs));
    if (Math.abs(v) < 0.08) return;
    let lastTs = performance.now();
    const step = (now) => {
      const dt = Math.min(32, Math.max(1, now - lastTs));
      lastTs = now;
      chart.panBy(v * dt, 0);
      scheduleRender();
      v *= Math.pow(0.91, dt / 16);
      if (Math.abs(v) > 0.025) {
        state.inertiaRaf = requestAnimationFrame(step);
      } else {
        state.inertiaRaf = 0;
      }
    };
    state.inertiaRaf = requestAnimationFrame(step);
  }

  function animateViewTo(targetStart, targetBars, resetAuto = false) {
    stopMotion();
    const fromStart = chart.startIndex;
    const fromBars = chart.visibleBars;
    const dur = 260;
    const t0 = performance.now();
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);
    const step = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      const e = easeOut(u);
      chart.visibleBars = fromBars + (targetBars - fromBars) * e;
      chart.startIndex = fromStart + (targetStart - fromStart) * e;
      chart.clampHorizontal();
      if (resetAuto || chart.autoScale) {
        if (resetAuto) chart.autoScale = true;
        chart.fitPriceRange();
      }
      syncUI();
      scheduleRender();
      if (u < 1) {
        state.viewAnimRaf = requestAnimationFrame(step);
      } else {
        state.viewAnimRaf = 0;
      }
    };
    state.viewAnimRaf = requestAnimationFrame(step);
  }

  function snapTrendPoint(anchor, target, chartEng) {
    const x1 = chartEng.indexToX(anchor.index);
    const y1 = chartEng.priceToY(anchor.price);
    const x2 = chartEng.indexToX(target.index);
    const y2 = chartEng.priceToY(target.price);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const angle = Math.atan2(dy, dx);
    const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const dist = Math.hypot(dx, dy);
    const nx = x1 + Math.cos(snapped) * dist;
    const ny = y1 + Math.sin(snapped) * dist;
    return {
      index: Math.abs(Math.cos(snapped)) < 0.01 ? anchor.index : Math.round(chartEng.xToIndex(nx)),
      price: Math.abs(Math.sin(snapped)) < 0.01 ? anchor.price : chartEng.yToPrice(ny)
    };
  }

  // ---------- Persistence & History ----------
  function loadSettings() {
    try {
      const theme = localStorage.getItem(STORAGE_KEYS.theme);
      applyTheme(theme === 'dark' ? 'dark' : 'light', false);
      localStorage.removeItem('apexchart_tz_mode');
      const riskRaw = localStorage.getItem(STORAGE_KEYS.risk);
      if (riskRaw) state.riskConfig = { ...state.riskConfig, ...JSON.parse(riskRaw) };
      const tfRaw = localStorage.getItem(STORAGE_KEYS.preferredTf);
      if (tfRaw && CSV.TIMEFRAMES.some((t) => t.label === tfRaw)) state.preferredTf = tfRaw;
    } catch (_) { /* ignore storage errors */ }
  }

  function saveDrawings() {
    try {
      localStorage.setItem(STORAGE_KEYS.drawingsPrefix + state.datasetKey, JSON.stringify(state.drawings));
    } catch (_) { /* ignore storage quota */ }
  }

  function loadDrawingsForKey(key) {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.drawingsPrefix + key);
      if (raw) return JSON.parse(raw);
    } catch (_) { /* ignore */ }
    return null;
  }

  function pushHistory() {
    const snap = JSON.stringify(state.drawings);
    if (state.historyIdx >= 0 && state.history[state.historyIdx] === snap) return;
    state.history = state.history.slice(0, state.historyIdx + 1);
    state.history.push(snap);
    if (state.history.length > 60) state.history.shift();
    state.historyIdx = state.history.length - 1;
    updateHistoryButtons();
    saveDrawings();
  }

  function undo() {
    if (state.historyIdx <= 0) return;
    state.historyIdx--;
    state.drawings = JSON.parse(state.history[state.historyIdx]);
    if (!state.drawings.some((d) => d.id === state.selectedId)) state.selectedId = null;
    updateHistoryButtons();
    saveDrawings();
    syncUI();
    scheduleRender();
  }

  function redo() {
    if (state.historyIdx >= state.history.length - 1) return;
    state.historyIdx++;
    state.drawings = JSON.parse(state.history[state.historyIdx]);
    if (!state.drawings.some((d) => d.id === state.selectedId)) state.selectedId = null;
    updateHistoryButtons();
    saveDrawings();
    syncUI();
    scheduleRender();
  }

  function updateHistoryButtons() {
    $('btn-undo').disabled = state.historyIdx <= 0;
    $('btn-redo').disabled = state.historyIdx >= state.history.length - 1;
  }

  // ---------- Theme ----------
  function applyTheme(theme, persist = true) {
    document.documentElement.setAttribute('data-theme', theme);
    $('icon-moon').style.display = theme === 'dark' ? 'block' : 'none';
    $('icon-sun').style.display = theme === 'light' ? 'block' : 'none';
    if (persist) {
      try { localStorage.setItem(STORAGE_KEYS.theme, theme); } catch (_) {}
    }
    scheduleRender();
  }

  // ---------- Dataset Loading & Timeframe Switching ----------
  function updateTimeframeButtons() {
    const baseSec = CSV.timeframeSeconds(state.baseTimeframe);
    document.querySelectorAll('#tf-switcher .tf-btn').forEach((btn) => {
      const tf = btn.dataset.tf;
      const tfSec = CSV.timeframeSeconds(tf);
      const disabled = tfSec < baseSec;
      btn.disabled = disabled;
      btn.classList.toggle('active', tf === state.timeframe);
      btn.title = disabled
        ? `Cannot downsample from ${state.baseTimeframe} to ${tf}`
        : tf === state.baseTimeframe
          ? `Native ${tf} candles`
          : `Resample ${state.baseTimeframe} candles to ${tf}`;
    });
  }

  function renderTimeframe(targetTf) {
    state.timeframe = targetTf;
    state.datasetKey = targetTf === state.baseTimeframe
      ? state.baseDatasetKey
      : state.baseDatasetKey + '_' + targetTf;

    const candles = CSV.resampleCandles(state.baseCandles, targetTf, state.baseTimeframe);
    stopMotion();
    chart.measure = null;
    chart.setData(candles, targetTf, state.symbol);

    $('symbol-name').textContent = state.symbol;
    $('symbol-tf').textContent = state.timeframe;
    $('symbol-badge').title = targetTf === state.baseTimeframe
      ? `Current dataset (${targetTf})`
      : `Viewing ${targetTf} (resampled from ${state.baseTimeframe} data)`;
    const tag = $('symbol-tag');
    tag.textContent = state.isDemo ? 'DEMO' : 'CSV';
    tag.className = 'symbol-tag' + (state.isDemo ? '' : ' csv');
    $('legend-symbol').textContent = `${state.symbol} · ${state.timeframe}`;

    // Load saved drawings (or add tasteful showcase drawings on first demo load)
    const saved = loadDrawingsForKey(state.datasetKey);
    if (saved) {
      state.drawings = saved;
    } else if (state.isDemo && targetTf === state.baseTimeframe) {
      state.drawings = buildDemoDrawings(candles);
    } else {
      state.drawings = [];
    }

    state.selectedId = null;
    state.activeDraft = null;
    state.history = [JSON.stringify(state.drawings)];
    state.historyIdx = 0;
    updateHistoryButtons();
    updateTimeframeButtons();
    updateDatasetStats(candles);
    updateOHLCLegend(candles.length - 1);
    syncUI();
    scheduleRender();
    return candles;
  }

  function switchTimeframe(targetTf, persist = true) {
    if (!state.baseCandles.length) return;
    if (targetTf === state.timeframe) return;
    if (CSV.timeframeSeconds(targetTf) < CSV.timeframeSeconds(state.baseTimeframe)) return;
    saveDrawings();
    if (persist) {
      state.preferredTf = targetTf;
      try { localStorage.setItem(STORAGE_KEYS.preferredTf, targetTf); } catch (_) {}
    }
    const candles = renderTimeframe(targetTf);
    const note = targetTf === state.baseTimeframe
      ? `${targetTf} (${candles.length.toLocaleString()} candles)`
      : `${state.baseTimeframe} → ${targetTf} (${candles.length.toLocaleString()} candles)`;
    toast(`Switched to ${note}`);
  }

  function applyDataset(candles, meta) {
    state.symbol = meta.symbol;
    state.baseCandles = candles;
    state.baseTimeframe = meta.timeframe || CSV.inferTimeframe(candles);
    state.baseDatasetKey = meta.key;
    state.isDemo = Boolean(meta.isDemo);

    let initialTf = state.baseTimeframe;
    if (!state.isDemo) {
      const baseSec = CSV.timeframeSeconds(state.baseTimeframe);
      if (state.preferredTf && CSV.timeframeSeconds(state.preferredTf) >= baseSec) {
        initialTf = state.preferredTf;
      } else if (state.baseTimeframe === '1m') {
        initialTf = '3m';
      }
    }

    return renderTimeframe(initialTf);
  }

  function buildDemoDrawings(candles) {
    const n = candles.length;
    if (n < 180) return [];
    const last = candles[n - 1];
    // Find swing low & swing high for demo Fib & Long Position
    let swingLowIdx = 125;
    for (let i = 126; i < 168; i++) {
      if (candles[i].low < candles[swingLowIdx].low) swingLowIdx = i;
    }
    let swingHighIdx = 95;
    for (let i = 96; i < swingLowIdx; i++) {
      if (candles[i].high > candles[swingHighIdx].high) swingHighIdx = i;
    }

    const fib = D.createDrawing('fib', { index: swingHighIdx, price: candles[swingHighIdx].high }, state.riskConfig);
    fib.p2 = { index: swingLowIdx, price: candles[swingLowIdx].low };

    const entry = last.close;
    const sl = Math.round((entry * 0.968) * 100) / 100;
    const tp = Math.round((entry + (entry - sl) * 2.4) * 100) / 100;
    const longPos = D.createDrawing('long', { index: n - 4, price: entry }, state.riskConfig);
    longPos.endIndex = n + 20;
    longPos.sl = sl;
    longPos.tp = tp;

    return [fib, longPos];
  }

  function updateDatasetStats(candles) {
    if (!candles.length) return;
    let hi = -Infinity;
    let lo = Infinity;
    for (const c of candles) {
      if (c.high > hi) hi = c.high;
      if (c.low < lo) lo = c.low;
    }
    const ref = candles[candles.length - 1].close;
    $('stat-bars').textContent = candles.length.toLocaleString('en-US');
    $('stat-from').textContent = formatShortDate(candles[0].time);
    $('stat-to').textContent = formatShortDate(candles[candles.length - 1].time);
    $('stat-high').textContent = TC.fmt.formatPrice(hi, ref);
    $('stat-low').textContent = TC.fmt.formatPrice(lo, ref);
    $('stat-last').textContent = TC.fmt.formatPrice(ref, ref);
  }

  function formatShortDate(ts) {
    const d = new Date(ts * 1000);
    return d.toISOString().slice(0, 10);
  }

  function updateOHLCLegend(idx) {
    const n = chart.candles.length;
    if (!n) return;
    const i = Math.max(0, Math.min(n - 1, idx));
    const c = chart.candles[i];
    const isUp = c.close >= c.open;
    const cls = isUp ? 'up' : 'down';
    const ref = chart.refPrice;
    const chg = c.close - c.open;
    const pct = c.open ? (chg / c.open) * 100 : 0;
    const sign = chg >= 0 ? '+' : '';

    $('legend-dot').style.background = isUp ? 'var(--up)' : 'var(--down)';
    for (const [id, val] of [['val-o', c.open], ['val-h', c.high], ['val-l', c.low], ['val-c', c.close]]) {
      const el = $(id);
      el.textContent = TC.fmt.formatPrice(val, ref);
      el.className = 'ohlc-v ' + cls;
    }
    const chgEl = $('val-chg');
    chgEl.textContent = `${sign}${TC.fmt.formatPrice(chg, ref)} (${sign}${pct.toFixed(2)}%)`;
    chgEl.className = 'ohlc-chg ' + cls;
    const timeEl = $('val-time');
    if (timeEl) timeEl.textContent = TC.fmt.formatFullTime(c.time);
  }

  // ---------- Tools & UI Sync ----------
  function setTool(tool) {
    state.activeTool = tool;
    state.activeDraft = null;
    state.draftAnchorLocked = false;
    document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
    const hints = {
      cursor: '',
      vline: 'Click chart to place Vertical Line · Esc to cancel',
      trendline: 'Click & drag (or click two points) to draw Trend Line · Esc to cancel',
      rectangle: 'Click & drag (or click two corners) to draw Zone · Esc to cancel',
      fib: 'Click swing high/low and drag to opposite swing for Fib Retracement',
      long: 'Click chart to place Long Position (drag handles to adjust SL / TP / RR)',
      short: 'Click chart to place Short Position (drag handles to adjust SL / TP / RR)'
    };
    $('tool-hint').textContent = hints[tool] || '';
    updateCanvasCursor();
    scheduleRender();
  }

  function updateCanvasCursor(hoverCursor) {
    if (hoverCursor) {
      canvas.style.cursor = hoverCursor;
    } else if (state.activeTool !== 'cursor') {
      canvas.style.cursor = 'crosshair';
    } else {
      canvas.style.cursor = 'crosshair';
    }
  }

  function syncUI() {
    renderObjectTree();
    renderFloatingProps();
    $('btn-scale-auto').classList.toggle('active', chart.autoScale);
    $('btn-scale-log').classList.toggle('active', chart.logScale);
    const pctBtn = $('btn-scale-pct');
    if (pctBtn) pctBtn.classList.toggle('active', chart.percentScale);
    $('btn-magnet').classList.toggle('active', chart.magnet);
    $('btn-stay-drawing').classList.toggle('active', state.stayInDrawing);
    $('btn-toggle-sessions').classList.toggle('active', chart.showSessions);
    $('icon-eye-open').style.display = state.hideAll ? 'none' : 'block';
    $('icon-eye-off').style.display = state.hideAll ? 'block' : 'none';
    $('btn-hide-all').classList.toggle('active', state.hideAll);
    updateScrollLatestButton();
  }

  function getSelected() {
    return state.drawings.find((d) => d.id === state.selectedId) || null;
  }

  function renderFloatingProps() {
    const d = getSelected();
    const bar = $('floating-props');
    if (!d) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const names = {
      vline: 'Vertical Line',
      trendline: 'Trend Line',
      rectangle: 'Rectangle',
      fib: 'Fib Retracement',
      long: 'Long Position',
      short: 'Short Position'
    };
    $('fp-type').textContent = names[d.type] || d.type;

    const hasColor = d.type === 'vline' || d.type === 'trendline' || d.type === 'rectangle' || d.type === 'fib';
    $('fp-color-wrap').style.display = hasColor ? 'inline-flex' : 'none';
    if (hasColor) $('fp-color').value = d.color || '#2962ff';

    const hasWidth = d.type === 'vline' || d.type === 'rectangle' || d.type === 'fib';
    const hasDash = hasWidth || d.type === 'trendline';
    $('fp-width').style.display = hasWidth ? 'inline-block' : 'none';
    $('fp-dash').style.display = hasDash ? 'inline-block' : 'none';
    if (hasWidth) $('fp-width').value = String(d.lineWidth || 1);
    if (hasDash) $('fp-dash').value = d.dash || 'solid';

    const hasOpacity = d.type === 'rectangle' || d.type === 'fib' || d.type === 'long' || d.type === 'short';
    $('fp-opacity-wrap').style.display = hasOpacity ? 'inline-flex' : 'none';
    if (hasOpacity) $('fp-opacity').value = String(d.fillOpacity != null ? d.fillOpacity : 18);

    const extBtn = $('fp-extend');
    extBtn.hidden = !(d.type === 'trendline' || d.type === 'fib');
    extBtn.classList.toggle('active', Boolean(d.extendRight));

    const cfgBtn = $('fp-settings');
    cfgBtn.hidden = !(d.type === 'long' || d.type === 'short' || d.type === 'fib');

    $('fp-lock').classList.toggle('active', Boolean(d.locked));
    $('fp-lock').title = d.locked ? 'Unlock drawing' : 'Lock drawing';
  }

  function renderObjectTree() {
    const container = $('object-tree');
    $('drawing-count').textContent = String(state.drawings.length);
    if (state.drawings.length === 0) {
      container.innerHTML = `<div class="rp-empty">No drawings yet.<br />Pick a tool on the left toolbar and draw directly on the chart.</div>`;
      return;
    }
    container.innerHTML = '';
    const list = [...state.drawings].reverse();
    for (const d of list) {
      const info = D.describeDrawing(d, chart);
      const item = document.createElement('div');
      item.className = 'tree-item' + (d.id === state.selectedId ? ' selected' : '') + (d.hidden ? ' is-hidden' : '');

      const left = document.createElement('div');
      left.className = 'tree-left';
      left.innerHTML = `
        <span class="tree-swatch" style="background:${info.color}"></span>
        <div class="tree-meta">
          <div class="tree-name">${info.title}</div>
          <div class="tree-sub">${info.sub}</div>
        </div>
      `;
      left.addEventListener('click', () => {
        state.selectedId = d.id;
        syncUI();
        scheduleRender();
      });
      left.addEventListener('dblclick', () => {
        state.selectedId = d.id;
        openSettingsFor(d);
      });

      const actions = document.createElement('div');
      actions.className = 'tree-actions';

      const eyeBtn = document.createElement('button');
      eyeBtn.className = 'tree-act-btn' + (d.hidden ? ' active' : '');
      eyeBtn.title = d.hidden ? 'Show' : 'Hide';
      eyeBtn.innerHTML = d.hidden
        ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
        : '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
      eyeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        d.hidden = !d.hidden;
        pushHistory();
        syncUI();
        scheduleRender();
      });

      const lockBtn = document.createElement('button');
      lockBtn.className = 'tree-act-btn' + (d.locked ? ' active' : '');
      lockBtn.title = d.locked ? 'Unlock' : 'Lock';
      lockBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
      lockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        d.locked = !d.locked;
        pushHistory();
        syncUI();
        scheduleRender();
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'tree-act-btn danger';
      delBtn.title = 'Delete';
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteDrawing(d.id);
      });

      actions.append(eyeBtn, lockBtn, delBtn);
      item.append(left, actions);
      container.appendChild(item);
    }
  }

  function deleteDrawing(id) {
    const idx = state.drawings.findIndex((d) => d.id === id);
    if (idx === -1) return;
    state.drawings.splice(idx, 1);
    if (state.selectedId === id) state.selectedId = null;
    pushHistory();
    syncUI();
    scheduleRender();
  }

  function duplicateSelected() {
    const d = getSelected();
    if (!d) return;
    const copy = JSON.parse(JSON.stringify(d));
    copy.id = 'drw_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 10000);
    copy.locked = false;
    const priceOffset = (chart.priceMax - chart.priceMin) * 0.03;
    D.applyMoveDelta(copy, d, 6, -priceOffset);
    state.drawings.push(copy);
    state.selectedId = copy.id;
    pushHistory();
    syncUI();
    scheduleRender();
    toast('Drawing duplicated');
  }

  // ---------- Pointer / Touch / Canvas Interactions ----------
  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function hideContextMenu() {
    const menu = $('chart-context-menu');
    if (menu) menu.hidden = true;
  }

  function showContextMenu(clientX, clientY, items) {
    const menu = $('chart-context-menu');
    if (!menu) return;
    menu.innerHTML = '';
    for (const it of items) {
      if (it.sep) {
        const sep = document.createElement('div');
        sep.className = 'ctx-sep';
        menu.appendChild(sep);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctx-item' + (it.active ? ' active' : '') + (it.danger ? ' danger' : '');
      const label = document.createElement('span');
      label.textContent = it.label;
      btn.appendChild(label);
      if (it.sub) {
        const sub = document.createElement('span');
        sub.className = 'ctx-item-sub';
        sub.textContent = it.sub;
        btn.appendChild(sub);
      }
      btn.addEventListener('click', () => {
        hideContextMenu();
        it.action();
      });
      menu.appendChild(btn);
    }
    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    const x = Math.min(clientX, window.innerWidth - rect.width - 8);
    const y = Math.min(clientY, window.innerHeight - rect.height - 8);
    menu.style.left = Math.max(8, x) + 'px';
    menu.style.top = Math.max(8, y) + 'px';
  }

  canvas.addEventListener('pointerdown', (e) => {
    hideContextMenu();
    if (e.button !== 0 && e.button !== 1) return;
    stopMotion();
    const { x, y } = getCanvasPos(e);
    const touchPad = e.pointerType === 'touch' ? 11 : 0;

    if (e.pointerType === 'touch') {
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      state.activePointers.set(e.pointerId, { x, y });
      if (state.activePointers.size === 2) {
        const pts = Array.from(state.activePointers.values());
        state.pinch = {
          dist: Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
          midX: (pts[0].x + pts[1].x) / 2,
          midY: (pts[0].y + pts[1].y) / 2
        };
        state.drag = null;
        return;
      }
    } else {
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    }

    // Clear pinned measure ruler on plain click
    if (chart.measure && !(e.shiftKey && state.activeTool === 'cursor') && e.button !== 1) {
      chart.measure = null;
    }

    // 1. Price axis drag -> vertical scale
    if (chart.isInPriceAxis(x, y)) {
      state.drag = { mode: 'scaleY', startY: y, lastY: y };
      return;
    }

    // 1b. Time axis drag -> horizontal zoom (TradingView feel)
    if (chart.isInTimeAxis(x, y)) {
      state.drag = { mode: 'scaleX', lastX: x };
      updateCanvasCursor('ew-resize');
      return;
    }

    if (!chart.isInPlot(x, y)) return;

    const pt = chart.getDataPoint(x, y, chart.magnet || e.ctrlKey);

    // 1c. Shift+Drag or middle-click drag -> TradingView Measure Ruler
    if (e.button === 1 || (e.shiftKey && state.activeTool === 'cursor' && e.button === 0)) {
      chart.measure = { p1: pt, p2: { ...pt } };
      state.drag = { mode: 'measure' };
      scheduleRender();
      return;
    }

    // 2. Active drawing tool placement
    if (state.activeTool !== 'cursor') {
      if (state.activeTool === 'vline') {
        const vl = D.createDrawing('vline', pt, state.riskConfig);
        state.drawings.push(vl);
        state.selectedId = vl.id;
        pushHistory();
        if (!state.stayInDrawing) setTool('cursor');
        syncUI();
        scheduleRender();
        return;
      }

      if (state.activeTool === 'long' || state.activeTool === 'short') {
        const pos = D.createDrawing(state.activeTool, pt, state.riskConfig);
        D.initPositionDefaults(pos, chart);
        // Apply configured default RR
        const rr = Number(state.riskConfig.defaultRR) || 2;
        const risk = Math.abs(pos.entry - pos.sl);
        pos.tp = state.activeTool === 'long' ? pos.entry + risk * rr : pos.entry - risk * rr;
        state.drawings.push(pos);
        state.selectedId = pos.id;
        pushHistory();
        if (!state.stayInDrawing) setTool('cursor');
        syncUI();
        scheduleRender();
        return;
      }

      // Two-point tool: trendline / rectangle / fib
      if (!state.activeDraft) {
        const draft = D.createDrawing(state.activeTool, pt, state.riskConfig);
        state.activeDraft = draft;
        state.draftAnchorLocked = true;
        state.drag = { mode: 'draft', startX: x, startY: y, moved: false };
        scheduleRender();
      } else {
        // Second click finishes draft
        state.activeDraft.p2 = e.shiftKey && state.activeDraft.type === 'trendline'
          ? snapTrendPoint(state.activeDraft.p1, pt, chart)
          : { ...pt };
        commitDraft();
      }
      return;
    }

    // 3. Cursor mode: check selected drawing handle first
    const sel = getSelected();
    if (sel) {
      const handle = D.hitTestHandle(sel, x, y, chart, touchPad);
      if (handle) {
        state.drag = { mode: 'handle', drawing: sel, handle, changed: false };
        return;
      }
    }

    // 4. Hit test any drawing body (top-most first)
    if (!state.hideAll) {
      for (let i = state.drawings.length - 1; i >= 0; i--) {
        const d = state.drawings[i];
        if (D.hitTestBody(d, x, y, chart, touchPad)) {
          state.selectedId = d.id;
          if (!d.locked) {
            state.drag = {
              mode: 'move',
              drawing: d,
              orig: D.snapshotForMove(d),
              startIdx: chart.xToIndex(x),
              startPrice: chart.yToPrice(y),
              changed: false
            };
          }
          syncUI();
          scheduleRender();
          return;
        }
      }
    }

    // 5. Empty plot click -> deselect & kinetic pan
    if (state.selectedId) {
      state.selectedId = null;
      syncUI();
    }
    state.drag = {
      mode: 'pan',
      lastX: x,
      lastY: y,
      lastTime: performance.now(),
      vx: 0
    };
    updateCanvasCursor('grabbing');
    scheduleRender();
  });

  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = getCanvasPos(e);
    const touchPad = e.pointerType === 'touch' ? 11 : 0;

    if (e.pointerType === 'touch' && state.activePointers.has(e.pointerId)) {
      state.activePointers.set(e.pointerId, { x, y });
      if (state.pinch && state.activePointers.size === 2) {
        const pts = Array.from(state.activePointers.values());
        const dist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const factor = state.pinch.dist / dist;
        chart.panBy(midX - state.pinch.midX, midY - state.pinch.midY);
        chart.zoomAt(Math.max(0, Math.min(chart.plotW, midX)), factor);
        state.pinch = { dist, midX, midY };
        scheduleRender();
        return;
      }
    }

    chart.mouse = { x, y, inside: true };

    const useMag = chart.magnet || e.ctrlKey;
    chart.snappedPoint = useMag && chart.isInPlot(x, y) ? chart.getDataPoint(x, y, true) : null;

    if (chart.isInPlot(x, y) && chart.candles.length) {
      updateOHLCLegend(Math.round(chart.xToIndex(x)));
    }

    if (state.drag) {
      if (state.drag.mode === 'scaleY') {
        chart.scalePriceAxis(y - state.drag.lastY);
        state.drag.lastY = y;
        syncUI();
        scheduleRender();
        return;
      }
      if (state.drag.mode === 'scaleX') {
        chart.scaleTimeAxis(x - state.drag.lastX);
        state.drag.lastX = x;
        scheduleRender();
        return;
      }
      if (state.drag.mode === 'measure' && chart.measure) {
        chart.measure.p2 = chart.getDataPoint(x, y, useMag);
        scheduleRender();
        return;
      }
      if (state.drag.mode === 'pan') {
        const now = performance.now();
        const dx = x - state.drag.lastX;
        const dy = y - state.drag.lastY;
        const dt = Math.max(4, now - state.drag.lastTime);
        const instVx = dx / dt;
        state.drag.vx = state.drag.vx * 0.6 + instVx * 0.4;
        state.drag.lastX = x;
        state.drag.lastY = y;
        state.drag.lastTime = now;
        chart.panBy(dx, dy);
        scheduleRender();
        return;
      }
      if (state.drag.mode === 'draft' && state.activeDraft) {
        let pt = chart.getDataPoint(x, y, useMag);
        if (e.shiftKey && state.activeDraft.type === 'trendline') {
          pt = snapTrendPoint(state.activeDraft.p1, pt, chart);
        }
        state.activeDraft.p2 = { ...pt };
        if (Math.hypot(x - state.drag.startX, y - state.drag.startY) > 6) {
          state.drag.moved = true;
        }
        scheduleRender();
        return;
      }
      if (state.drag.mode === 'handle') {
        let pt = chart.getDataPoint(x, y, useMag);
        if (e.shiftKey && state.drag.drawing.type === 'trendline') {
          const anchor = state.drag.handle === 'p1' ? state.drag.drawing.p2 : state.drag.drawing.p1;
          pt = snapTrendPoint(anchor, pt, chart);
        }
        D.applyHandleDrag(state.drag.drawing, state.drag.handle, pt);
        state.drag.changed = true;
        renderObjectTree();
        scheduleRender();
        return;
      }
      if (state.drag.mode === 'move') {
        const dIdx = Math.round(chart.xToIndex(x) - state.drag.startIdx);
        const dPrice = chart.yToPrice(y) - state.drag.startPrice;
        D.applyMoveDelta(state.drag.drawing, state.drag.orig, dIdx, dPrice);
        state.drag.changed = true;
        renderObjectTree();
        scheduleRender();
        return;
      }
    }

    // Live preview while waiting for second click of 2-point draft
    if (state.activeDraft && state.draftAnchorLocked) {
      let pt = chart.getDataPoint(x, y, useMag);
      if (e.shiftKey && state.activeDraft.type === 'trendline') {
        pt = snapTrendPoint(state.activeDraft.p1, pt, chart);
      }
      state.activeDraft.p2 = pt;
      scheduleRender();
      return;
    }

    // Track hovered drawing (so Long/Short RR badges appear only on hover)
    let nextHover = null;
    if (!state.hideAll && chart.isInPlot(x, y)) {
      if (state.drag && state.drag.drawing) {
        nextHover = state.drag.drawing.id;
      } else {
        for (let i = state.drawings.length - 1; i >= 0; i--) {
          if (D.hitTestBody(state.drawings[i], x, y, chart, touchPad)) {
            nextHover = state.drawings[i].id;
            break;
          }
        }
      }
    }
    state.hoveredId = nextHover;

    // Hover cursor feedback
    if (chart.isInPriceAxis(x, y)) {
      updateCanvasCursor('ns-resize');
    } else if (chart.isInTimeAxis(x, y)) {
      updateCanvasCursor('ew-resize');
    } else if (state.activeTool !== 'cursor') {
      updateCanvasCursor('crosshair');
    } else if (chart.isInPlot(x, y) && !state.hideAll) {
      const sel = getSelected();
      if (sel && D.hitTestHandle(sel, x, y, chart, touchPad)) {
        updateCanvasCursor('grab');
      } else {
        updateCanvasCursor(nextHover ? 'pointer' : 'crosshair');
      }
    } else {
      updateCanvasCursor('default');
    }
    scheduleRender();
  });

  function endPointer(e) {
    if (e.pointerType === 'touch') {
      state.activePointers.delete(e.pointerId);
      if (state.activePointers.size < 2) state.pinch = null;
    }
    if (!state.drag) return;
    const dr = state.drag;
    state.drag = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

    if (dr.mode === 'draft' && dr.moved && state.activeDraft) {
      commitDraft();
    } else if ((dr.mode === 'handle' || dr.mode === 'move') && dr.changed) {
      pushHistory();
      syncUI();
    } else if (dr.mode === 'pan') {
      updateCanvasCursor('crosshair');
      const idleMs = performance.now() - dr.lastTime;
      if (idleMs < 85 && Math.abs(dr.vx) > 0.08) {
        startInertia(dr.vx);
      }
    } else if (dr.mode === 'scaleX') {
      updateCanvasCursor('ew-resize');
    }
    scheduleRender();
  }

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('pointerleave', () => {
    chart.mouse.inside = false;
    chart.snappedPoint = null;
    state.hoveredId = null;
    if (chart.candles.length) updateOHLCLegend(chart.candles.length - 1);
    scheduleRender();
  });

  canvas.addEventListener('dblclick', (e) => {
    const { x, y } = getCanvasPos(e);
    if (chart.isInPriceAxis(x, y)) {
      chart.autoScale = true;
      chart.fitPriceRange();
      syncUI();
      scheduleRender();
      return;
    }
    if (chart.isInTimeAxis(x, y)) {
      const def = chart.getDefaultView();
      animateViewTo(def.startIndex, def.visibleBars, true);
      return;
    }
    if (chart.isInPlot(x, y) && !state.hideAll) {
      for (let i = state.drawings.length - 1; i >= 0; i--) {
        const d = state.drawings[i];
        if (D.hitTestBody(d, x, y, chart)) {
          state.selectedId = d.id;
          syncUI();
          openSettingsFor(d);
          return;
        }
      }
    }
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    stopMotion();
    const { x, y } = getCanvasPos(e);
    if (!chart.isInPlot(x, y) && !chart.isInPriceAxis(x, y) && !chart.isInTimeAxis(x, y)) return;

    const hitDrawing = !state.hideAll && chart.isInPlot(x, y)
      ? [...state.drawings].reverse().find((d) => D.hitTestBody(d, x, y, chart))
      : null;

    if (hitDrawing) {
      state.selectedId = hitDrawing.id;
      syncUI();
      scheduleRender();
      const items = [];
      if (hitDrawing.type === 'long' || hitDrawing.type === 'short' || hitDrawing.type === 'fib') {
        items.push({ label: 'Settings…', action: () => openSettingsFor(hitDrawing) });
      }
      items.push(
        { label: 'Duplicate', sub: 'Ctrl+D', action: duplicateSelected },
        {
          label: hitDrawing.locked ? 'Unlock' : 'Lock',
          action: () => {
            hitDrawing.locked = !hitDrawing.locked;
            pushHistory();
            syncUI();
            scheduleRender();
          }
        },
        { sep: true },
        { label: 'Delete', sub: 'Del', danger: true, action: () => deleteDrawing(hitDrawing.id) }
      );
      showContextMenu(e.clientX, e.clientY, items);
      return;
    }

    const cursorPrice = TC.fmt.formatPrice(chart.yToPrice(y), chart.refPrice);
    showContextMenu(e.clientX, e.clientY, [
      {
        label: 'Reset Chart View',
        sub: 'Alt+R',
        action: () => {
          const def = chart.getDefaultView();
          animateViewTo(def.startIndex, def.visibleBars, true);
        }
      },
      {
        label: 'Go to Latest Bar',
        action: () => animateViewTo(chart.getLatestStartIndex(), chart.visibleBars, false)
      },
      { sep: true },
      {
        label: 'Auto Scale',
        sub: 'Alt+A',
        active: chart.autoScale,
        action: () => {
          chart.autoScale = !chart.autoScale;
          if (chart.autoScale) chart.fitPriceRange();
          syncUI();
          scheduleRender();
        }
      },
      {
        label: 'Logarithmic Scale',
        sub: 'Alt+L',
        active: chart.logScale,
        action: () => {
          chart.logScale = !chart.logScale;
          if (chart.autoScale) chart.fitPriceRange();
          syncUI();
          scheduleRender();
        }
      },
      {
        label: 'Percent Scale',
        sub: 'Alt+P',
        active: chart.percentScale,
        action: () => {
          chart.percentScale = !chart.percentScale;
          syncUI();
          scheduleRender();
        }
      },
      { sep: true },
      {
        label: 'Trading Sessions (UTC)',
        active: chart.showSessions,
        action: () => {
          chart.showSessions = !chart.showSessions;
          syncUI();
          scheduleRender();
        }
      },
      {
        label: 'Grid Lines',
        active: chart.showGrid,
        action: () => { chart.showGrid = !chart.showGrid; scheduleRender(); }
      },
      {
        label: 'Watermark',
        active: chart.showWatermark,
        action: () => { chart.showWatermark = !chart.showWatermark; scheduleRender(); }
      },
      {
        label: 'High / Low Labels',
        active: chart.showHiLo,
        action: () => { chart.showHiLo = !chart.showHiLo; scheduleRender(); }
      },
      { sep: true },
      {
        label: `Copy Price (${cursorPrice})`,
        action: () => {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(cursorPrice).catch(() => {});
          }
          toast(`Copied ${cursorPrice}`, 'success');
        }
      },
      ...(state.drawings.length
        ? [{ sep: true }, {
            label: `Remove ${state.drawings.length} Drawing${state.drawings.length === 1 ? '' : 's'}`,
            danger: true,
            action: () => {
              state.drawings = [];
              state.selectedId = null;
              pushHistory();
              syncUI();
              scheduleRender();
              toast('Cleared all drawings (Ctrl+Z to undo)');
            }
          }]
        : [])
    ]);
  });

  window.addEventListener('pointerdown', (e) => {
    const menu = $('chart-context-menu');
    if (menu && !menu.hidden && !menu.contains(e.target)) {
      hideContextMenu();
    }
  });
  window.addEventListener('resize', hideContextMenu);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    stopMotion();
    const { x, y } = getCanvasPos(e);
    if (chart.isInPriceAxis(x, y)) {
      const clamped = Math.max(-120, Math.min(120, e.deltaY));
      chart.scalePriceAxis(clamped * 0.25);
      $('btn-scale-auto').classList.toggle('active', chart.autoScale);
    } else if (e.shiftKey || (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 0)) {
      // Shift+wheel or two-finger horizontal trackpad scroll pans time
      const panDelta = e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) ? -e.deltaY : -e.deltaX;
      chart.panBy(panDelta * 0.9, 0);
    } else {
      const clamped = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(clamped * 0.0018);
      chart.zoomAt(Math.max(0, Math.min(chart.plotW, x)), factor);
    }
    scheduleRender();
  }, { passive: false });

  function commitDraft() {
    const d = state.activeDraft;
    state.activeDraft = null;
    state.draftAnchorLocked = false;
    if (!d) return;
    if (d.p1.index === d.p2.index && d.p1.price === d.p2.price) {
      scheduleRender();
      return;
    }
    state.drawings.push(d);
    state.selectedId = d.id;
    pushHistory();
    if (!state.stayInDrawing) setTool('cursor');
    syncUI();
    scheduleRender();
  }

  // ---------- Modals ----------
  function openModal(id) {
    $(id).hidden = false;
  }

  function closeModal(id) {
    $(id).hidden = true;
  }

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.hidden = true;
    });
  });

  function openSettingsFor(d) {
    if (!d) return;
    state.editingDrawingId = d.id;
    if (d.type === 'long' || d.type === 'short') {
      $('pos-modal-title').textContent = d.type === 'long' ? 'Long Position Settings' : 'Short Position Settings';
      $('pos-entry').value = d.entry;
      $('pos-tp').value = d.tp;
      $('pos-sl').value = d.sl;
      $('pos-account').value = d.accountSize || state.riskConfig.accountSize;
      $('pos-risk-pct').value = d.riskPct || state.riskConfig.riskPct;
      const m = D.calcPositionMetrics(d);
      $('pos-rr-input').value = m.riskAbs > 0 ? m.rr.toFixed(2) : '2';
      renderPosSummary();
      openModal('modal-position');
    } else if (d.type === 'fib') {
      $('fib-extend').checked = Boolean(d.extendRight);
      $('fib-bg').checked = Boolean(d.showBg);
      $('fib-prices').checked = Boolean(d.showPrices);
      $('fib-reverse').checked = Boolean(d.reverse);
      buildFibLevelsEditor(d.levels || D.cloneFibDefaults());
      openModal('modal-fib');
    }
  }

  function renderPosSummary() {
    const d = state.drawings.find((x) => x.id === state.editingDrawingId);
    if (!d) return;
    const temp = {
      type: d.type,
      entry: Number($('pos-entry').value),
      tp: Number($('pos-tp').value),
      sl: Number($('pos-sl').value),
      accountSize: Number($('pos-account').value),
      riskPct: Number($('pos-risk-pct').value),
      currency: d.currency || state.riskConfig.currency
    };
    const m = D.calcPositionMetrics(temp);
    $('pos-summary').innerHTML = `
      <span>Risk / Reward</span><strong>1 : ${m.riskAbs > 0 ? m.rr.toFixed(2) : '∞'}</strong>
      <span>Position Size</span><strong>${D.formatQty(m.qty)} units</strong>
      <span>Max Loss</span><strong class="text-down">${D.formatMoney(-m.riskMoney, m.currency)} (${Math.abs(m.riskPctPrice).toFixed(2)}%)</strong>
      <span>Target Profit</span><strong class="text-up">${D.formatMoney(m.rewardMoney, m.currency)} (${Math.abs(m.rewardPctPrice).toFixed(2)}%)</strong>
    `;
  }

  ['pos-entry', 'pos-tp', 'pos-sl', 'pos-account', 'pos-risk-pct'].forEach((id) => {
    $(id).addEventListener('input', renderPosSummary);
  });

  $('btn-apply-rr').addEventListener('click', () => {
    const d = state.drawings.find((x) => x.id === state.editingDrawingId);
    if (!d) return;
    const entry = Number($('pos-entry').value);
    const sl = Number($('pos-sl').value);
    const rr = Number($('pos-rr-input').value);
    if (!Number.isFinite(entry) || !Number.isFinite(sl) || !Number.isFinite(rr) || rr <= 0) return;
    const risk = Math.abs(entry - sl);
    const tp = d.type === 'long' ? entry + risk * rr : entry - risk * rr;
    $('pos-tp').value = Math.round(tp * 100000) / 100000;
    renderPosSummary();
  });

  $('btn-save-pos').addEventListener('click', () => {
    const d = state.drawings.find((x) => x.id === state.editingDrawingId);
    if (!d) return;
    d.entry = Number($('pos-entry').value);
    d.tp = Number($('pos-tp').value);
    d.sl = Number($('pos-sl').value);
    d.accountSize = Math.max(1, Number($('pos-account').value) || 10000);
    d.riskPct = Math.max(0.01, Number($('pos-risk-pct').value) || 1);
    pushHistory();
    syncUI();
    scheduleRender();
    closeModal('modal-position');
    toast('Position updated', 'success');
  });

  function buildFibLevelsEditor(levels) {
    const grid = $('fib-levels-grid');
    grid.innerHTML = '';
    for (const lvl of levels) {
      const row = document.createElement('div');
      row.className = 'fib-lvl-row';
      row.dataset.ratio = lvl.ratio;
      row.innerHTML = `
        <input type="checkbox" ${lvl.enabled ? 'checked' : ''} />
        <input type="color" value="${lvl.color}" />
        <span>${lvl.ratio}</span>
      `;
      grid.appendChild(row);
    }
  }

  $('btn-fib-defaults').addEventListener('click', () => buildFibLevelsEditor(D.cloneFibDefaults()));

  $('btn-save-fib').addEventListener('click', () => {
    const d = state.drawings.find((x) => x.id === state.editingDrawingId);
    if (!d) return;
    d.extendRight = $('fib-extend').checked;
    d.showBg = $('fib-bg').checked;
    d.showPrices = $('fib-prices').checked;
    d.reverse = $('fib-reverse').checked;
    const levels = [];
    document.querySelectorAll('#fib-levels-grid .fib-lvl-row').forEach((row) => {
      levels.push({
        ratio: Number(row.dataset.ratio),
        enabled: row.querySelector('input[type="checkbox"]').checked,
        color: row.querySelector('input[type="color"]').value
      });
    });
    d.levels = levels;
    pushHistory();
    syncUI();
    scheduleRender();
    closeModal('modal-fib');
    toast('Fib levels saved', 'success');
  });

  // Global Risk Settings
  $('btn-account-cfg').addEventListener('click', () => {
    $('cfg-account').value = state.riskConfig.accountSize;
    $('cfg-risk-pct').value = state.riskConfig.riskPct;
    $('cfg-rr').value = state.riskConfig.defaultRR;
    $('cfg-currency').value = state.riskConfig.currency;
    openModal('modal-account');
  });

  $('btn-save-account').addEventListener('click', () => {
    state.riskConfig = {
      accountSize: Math.max(1, Number($('cfg-account').value) || 10000),
      riskPct: Math.max(0.01, Number($('cfg-risk-pct').value) || 1),
      defaultRR: Math.max(0.1, Number($('cfg-rr').value) || 2),
      currency: ($('cfg-currency').value || '$').trim() || '$'
    };
    try { localStorage.setItem(STORAGE_KEYS.risk, JSON.stringify(state.riskConfig)); } catch (_) {}
    closeModal('modal-account');
    toast('Default risk settings saved', 'success');
  });

  // ---------- CSV Upload & Mapping ----------
  function handleCSVFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = CSV.parseRawCSV(String(reader.result || ''));
        const symbol = file.name.replace(/\.(csv|tsv|txt)$/i, '').toUpperCase().slice(0, 18) || 'CSV';
        if (CSV.isMappingComplete(raw.mapping)) {
          const candles = CSV.buildCandles(raw.rows, raw.mapping);
          const displayed = applyDataset(candles, {
            symbol,
            key: 'CSV_' + file.name + '_' + candles.length,
            isDemo: false
          });
          const tfNote = state.timeframe === state.baseTimeframe
            ? `${candles.length.toLocaleString()} ${state.baseTimeframe} candles`
            : `${candles.length.toLocaleString()} ${state.baseTimeframe} candles → ${displayed.length.toLocaleString()} ${state.timeframe} bars`;
          toast(`Loaded ${tfNote} from ${file.name}`, 'success');
        } else {
          state.pendingCSV = { fileName: file.name, symbol, raw };
          openCSVMappingModal(raw);
        }
      } catch (err) {
        toast(err.message || 'Could not parse CSV file', 'error');
      }
    };
    reader.onerror = () => toast('Failed to read file', 'error');
    reader.readAsText(file);
  }

  function openCSVMappingModal(raw) {
    const fields = ['time', 'open', 'high', 'low', 'close', 'volume'];
    for (const f of fields) {
      const sel = $('map-' + f);
      sel.innerHTML = '';
      if (f === 'volume') {
        const opt = document.createElement('option');
        opt.value = '-1';
        opt.textContent = '— None —';
        sel.appendChild(opt);
      }
      raw.headers.forEach((h, i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `${h} (col ${i + 1})`;
        sel.appendChild(opt);
      });
      if (raw.mapping[f] >= 0) sel.value = String(raw.mapping[f]);
      else if (f === 'volume') sel.value = '-1';
    }

    const table = $('csv-preview-table');
    const headHtml = '<thead><tr>' + raw.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('') + '</tr></thead>';
    const bodyHtml = '<tbody>' + raw.rows.slice(0, 4).map((r) =>
      '<tr>' + raw.headers.map((_, i) => `<td>${escapeHtml(r[i] || '')}</td>`).join('') + '</tr>'
    ).join('') + '</tbody>';
    table.innerHTML = headHtml + bodyHtml;
    openModal('modal-csv');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  $('btn-confirm-csv').addEventListener('click', () => {
    if (!state.pendingCSV) return;
    const mapping = {
      time: Number($('map-time').value),
      open: Number($('map-open').value),
      high: Number($('map-high').value),
      low: Number($('map-low').value),
      close: Number($('map-close').value),
      volume: Number($('map-volume').value)
    };
    try {
      const candles = CSV.buildCandles(state.pendingCSV.raw.rows, mapping);
      const displayed = applyDataset(candles, {
        symbol: state.pendingCSV.symbol,
        key: 'CSV_' + state.pendingCSV.fileName + '_' + candles.length,
        isDemo: false
      });
      closeModal('modal-csv');
      const tfNote = state.timeframe === state.baseTimeframe
        ? `${candles.length.toLocaleString()} ${state.baseTimeframe} candles`
        : `${candles.length.toLocaleString()} ${state.baseTimeframe} candles → ${displayed.length.toLocaleString()} ${state.timeframe} bars`;
      toast(`Loaded ${tfNote} from ${state.pendingCSV.fileName}`, 'success');
      state.pendingCSV = null;
    } catch (err) {
      toast(err.message || 'Invalid column mapping', 'error');
    }
  });

  $('btn-upload-csv').addEventListener('click', () => $('csv-file-input').click());
  $('csv-file-input').addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) handleCSVFile(e.target.files[0]);
    e.target.value = '';
  });

  // Drag & Drop anywhere on window
  let dragCounter = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      dragCounter++;
      $('drop-overlay').hidden = false;
    }
  });
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) $('drop-overlay').hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    $('drop-overlay').hidden = true;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleCSVFile(e.dataTransfer.files[0]);
    }
  });

  // Sample CSV Download
  $('btn-sample-csv').addEventListener('click', () => {
    const csvText = CSV.candlesToCSV(CSV.generateSampleData());
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_btcusdt_3m.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast('Downloaded sample_btcusdt_3m.csv', 'success');
  });

  // ---------- Toolbar & Floating Bar Events ----------
  document.querySelectorAll('#tf-switcher .tf-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTimeframe(btn.dataset.tf));
  });

  document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });

  $('btn-magnet').addEventListener('click', () => {
    chart.magnet = !chart.magnet;
    syncUI();
    scheduleRender();
    toast(chart.magnet ? 'Magnet ON (snaps to OHLC)' : 'Magnet OFF');
  });

  $('btn-stay-drawing').addEventListener('click', () => {
    state.stayInDrawing = !state.stayInDrawing;
    syncUI();
  });

  $('btn-hide-all').addEventListener('click', () => {
    state.hideAll = !state.hideAll;
    syncUI();
    scheduleRender();
  });

  $('btn-clear-all').addEventListener('click', () => {
    if (!state.drawings.length) return;
    state.drawings = [];
    state.selectedId = null;
    pushHistory();
    syncUI();
    scheduleRender();
    toast('Cleared all drawings (Ctrl+Z to undo)');
  });

  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);

  $('btn-reset-view').addEventListener('click', () => {
    const def = chart.getDefaultView();
    animateViewTo(def.startIndex, def.visibleBars, true);
  });

  $('btn-nav-reset').addEventListener('click', () => {
    const def = chart.getDefaultView();
    animateViewTo(def.startIndex, def.visibleBars, true);
  });

  $('btn-zoom-in').addEventListener('click', () => {
    stopMotion();
    chart.zoomAt(chart.plotW * 0.5, 0.78);
    syncUI();
    scheduleRender();
  });

  $('btn-zoom-out').addEventListener('click', () => {
    stopMotion();
    chart.zoomAt(chart.plotW * 0.5, 1.28);
    syncUI();
    scheduleRender();
  });

  $('btn-scroll-latest').addEventListener('click', () => {
    animateViewTo(chart.getLatestStartIndex(), chart.visibleBars, false);
  });

  $('btn-toggle-sessions').addEventListener('click', () => {
    chart.showSessions = !chart.showSessions;
    syncUI();
    scheduleRender();
  });

  $('btn-scale-auto').addEventListener('click', () => {
    chart.autoScale = !chart.autoScale;
    if (chart.autoScale) chart.fitPriceRange();
    syncUI();
    scheduleRender();
  });

  $('btn-scale-log').addEventListener('click', () => {
    chart.logScale = !chart.logScale;
    if (chart.autoScale) chart.fitPriceRange();
    syncUI();
    scheduleRender();
  });

  $('btn-scale-pct').addEventListener('click', () => {
    chart.percentScale = !chart.percentScale;
    syncUI();
    scheduleRender();
  });

  $('btn-theme').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  $('btn-shortcuts').addEventListener('click', () => openModal('modal-shortcuts'));

  $('btn-toggle-panel').addEventListener('click', () => {
    const panel = $('right-panel');
    const collapsed = panel.classList.toggle('collapsed');
    $('btn-toggle-panel').classList.toggle('active', !collapsed);
    chart.resize();
    scheduleRender();
  });

  $('btn-snapshot').addEventListener('click', () => {
    try {
      const link = document.createElement('a');
      link.download = `${state.symbol}_${state.timeframe}_chart.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      toast('Saved chart snapshot PNG', 'success');
    } catch (err) {
      toast('Could not export snapshot', 'error');
    }
  });

  // Floating properties events
  $('fp-color').addEventListener('input', (e) => {
    const d = getSelected();
    if (!d) return;
    d.color = e.target.value;
    scheduleRender();
  });
  $('fp-color').addEventListener('change', () => { pushHistory(); renderObjectTree(); });

  $('fp-width').addEventListener('change', (e) => {
    const d = getSelected();
    if (!d) return;
    d.lineWidth = Number(e.target.value);
    pushHistory();
    scheduleRender();
  });

  $('fp-dash').addEventListener('change', (e) => {
    const d = getSelected();
    if (!d) return;
    d.dash = e.target.value;
    pushHistory();
    scheduleRender();
  });

  $('fp-opacity').addEventListener('input', (e) => {
    const d = getSelected();
    if (!d) return;
    d.fillOpacity = Number(e.target.value);
    scheduleRender();
  });
  $('fp-opacity').addEventListener('change', () => pushHistory());

  $('fp-extend').addEventListener('click', () => {
    const d = getSelected();
    if (!d) return;
    d.extendRight = !d.extendRight;
    pushHistory();
    syncUI();
    scheduleRender();
  });

  $('fp-settings').addEventListener('click', () => openSettingsFor(getSelected()));
  $('fp-clone').addEventListener('click', duplicateSelected);
  $('fp-lock').addEventListener('click', () => {
    const d = getSelected();
    if (!d) return;
    d.locked = !d.locked;
    pushHistory();
    syncUI();
    scheduleRender();
  });
  $('fp-delete').addEventListener('click', () => {
    if (state.selectedId) deleteDrawing(state.selectedId);
  });

  // ---------- Keyboard Shortcuts ----------
  function refreshTrendSnap(shiftHeld) {
    if (!chart.mouse.inside) return;
    const rawPt = chart.getDataPoint(chart.mouse.x, chart.mouse.y, chart.magnet);
    if (state.activeDraft && state.activeDraft.type === 'trendline') {
      state.activeDraft.p2 = shiftHeld
        ? snapTrendPoint(state.activeDraft.p1, rawPt, chart)
        : { ...rawPt };
      scheduleRender();
    } else if (state.drag && state.drag.mode === 'handle' && state.drag.drawing.type === 'trendline') {
      const anchor = state.drag.handle === 'p1' ? state.drag.drawing.p2 : state.drag.drawing.p1;
      const pt = shiftHeld ? snapTrendPoint(anchor, rawPt, chart) : rawPt;
      D.applyHandleDrag(state.drag.drawing, state.drag.handle, pt);
      state.drag.changed = true;
      renderObjectTree();
      scheduleRender();
    }
  }

  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') refreshTrendSnap(false);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Shift') {
      refreshTrendSnap(true);
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
      if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); return; }
      if (k === 'd') { e.preventDefault(); duplicateSelected(); return; }
    }
    if (e.altKey) {
      if (k === 'r') {
        e.preventDefault();
        const def = chart.getDefaultView();
        animateViewTo(def.startIndex, def.visibleBars, true);
        return;
      }
      if (k === 'a') {
        e.preventDefault();
        chart.autoScale = !chart.autoScale;
        if (chart.autoScale) chart.fitPriceRange();
        syncUI();
        scheduleRender();
        return;
      }
      if (k === 'l') {
        e.preventDefault();
        chart.logScale = !chart.logScale;
        if (chart.autoScale) chart.fitPriceRange();
        syncUI();
        scheduleRender();
        return;
      }
      if (k === 'p') {
        e.preventDefault();
        chart.percentScale = !chart.percentScale;
        syncUI();
        scheduleRender();
        return;
      }
    }

    if (k === 'escape') {
      hideContextMenu();
      if (chart.measure) {
        chart.measure = null;
        scheduleRender();
      } else if (state.activeDraft) {
        state.activeDraft = null;
        state.draftAnchorLocked = false;
        scheduleRender();
      } else if (state.activeTool !== 'cursor') {
        setTool('cursor');
      } else if (state.selectedId) {
        state.selectedId = null;
        syncUI();
        scheduleRender();
      }
      document.querySelectorAll('.modal-backdrop').forEach((m) => (m.hidden = true));
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      stopMotion();
      const bars = e.shiftKey ? 25 : 8;
      chart.panBy((e.key === 'ArrowLeft' ? bars : -bars) * chart.barSpacing, 0);
      scheduleRender();
      return;
    }
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      stopMotion();
      chart.zoomAt(chart.plotW * 0.5, 0.82);
      syncUI();
      scheduleRender();
      return;
    }
    if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      stopMotion();
      chart.zoomAt(chart.plotW * 0.5, 1.22);
      syncUI();
      scheduleRender();
      return;
    }
    if (k === 'delete' || k === 'backspace') {
      if (state.selectedId) {
        e.preventDefault();
        deleteDrawing(state.selectedId);
      }
      return;
    }
    if (k === 'v') setTool('cursor');
    else if (k === 'i') setTool('vline');
    else if (k === 't') setTool('trendline');
    else if (k === 'r') setTool('rectangle');
    else if (k === 'f') setTool('fib');
    else if (k === 'l') setTool('long');
    else if (k === 's') setTool('short');
    else if (k === 'm') {
      chart.magnet = !chart.magnet;
      syncUI();
      scheduleRender();
    } else if (k === '?') {
      openModal('modal-shortcuts');
    }
  });

  // Resize observer
  const ro = new ResizeObserver(() => {
    chart.resize();
    scheduleRender();
  });
  ro.observe($('chart-stage'));

  // ---------- Boot ----------
  loadSettings();
  applyDataset(CSV.generateSampleData(), {
    symbol: 'BTCUSDT',
    timeframe: '3m',
    key: 'BTCUSDT_DEMO',
    isDemo: true
  });
})(window);
