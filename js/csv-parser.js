/* ApexChart — Smart CSV Parser & Sample Dataset Generator */
(function (global) {
  'use strict';

  const TC = (global.TradeChart = global.TradeChart || {});

  const HEADER_ALIASES = {
    time: ['time', 'date', 'datetime', 'timestamp', 'date/time', 'open time', 'open_time', 'opentime', 'ts', 't', 'day', 'period'],
    open: ['open', 'o', 'open price', 'open_price', 'first'],
    high: ['high', 'h', 'high price', 'high_price', 'max'],
    low: ['low', 'l', 'low price', 'low_price', 'min'],
    close: ['close', 'c', 'adj close', 'adj_close', 'adjclose', 'close price', 'close_price', 'last', 'price'],
    volume: ['volume', 'vol', 'v', 'quote volume', 'quote_volume', 'base volume', 'tickvol', 'tick_vol', 'qty']
  };

  function detectDelimiter(text) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 6);
    const candidates = [',', ';', '\t', '|'];
    let best = ',';
    let bestScore = -1;
    for (const d of candidates) {
      const counts = lines.map((l) => splitLine(l, d).length);
      const min = Math.min(...counts);
      const max = Math.max(...counts);
      if (min >= 2 && min === max && min > bestScore) {
        bestScore = min;
        best = d;
      }
    }
    return best;
  }

  function splitLine(line, delimiter) {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur.trim());
    return result;
  }

  function parseNumber(raw) {
    if (raw == null) return NaN;
    let s = String(raw).trim();
    if (!s || s === '-' || s.toLowerCase() === 'nan' || s.toLowerCase() === 'null') return NaN;
    // Strip currency symbols and spaces
    s = s.replace(/[$€£¥₹\s]/g, '');
    // Handle comma decimals if only one comma and no dot (e.g., 123,45)
    if (s.includes(',') && !s.includes('.')) {
      const parts = s.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        s = parts[0] + '.' + parts[1];
      } else {
        s = s.replace(/,/g, '');
      }
    } else {
      s = s.replace(/,/g, '');
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function parseTimestamp(raw, fallbackIndex) {
    if (raw == null || raw === '') return fallbackIndex * 86400;
    const s = String(raw).trim();

    // Compact YYYYMMDD[ T]?HHMM[SS] or YYYYMMDD[ T]HH:MM[:SS] (e.g. "20261101 180000")
    const compact = s.match(/^(\d{4})(\d{2})(\d{2})(?:([ T])?(\d{2})(:)?(\d{2})(?:(?::)?(\d{2}))?(?:\.\d+)?)?$/);
    if (compact) {
      const y = Number(compact[1]);
      const mo = Number(compact[2]);
      const da = Number(compact[3]);
      const hasSep = Boolean(compact[4] || compact[6]);
      const hh = Number(compact[5] || 0);
      const mm = Number(compact[7] || 0);
      const ss = Number(compact[8] || 0);
      if (
        (hasSep || s.length === 8 || s.length === 12 || s.length === 14) &&
        y >= 1900 && y <= 2100 &&
        mo >= 1 && mo <= 12 &&
        da >= 1 && da <= 31 &&
        hh <= 23 && mm <= 59 && ss <= 59
      ) {
        const dt = new Date(Date.UTC(y, mo - 1, da, hh, mm, ss));
        if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === da) {
          return Math.floor(dt.getTime() / 1000);
        }
      }
    }

    // Pure numeric Unix timestamp (seconds or milliseconds or microseconds)
    if (/^\d{9,16}(\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (n > 1e14) return Math.floor(n / 1e6);
      if (n > 1e11) return Math.floor(n / 1e3);
      return Math.floor(n);
    }

    // YYYY.MM.DD (MT4/MT5 format) -> replace dots with dashes
    let normalized = s.replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3');

    // DD/MM/YYYY or DD-MM-YYYY (when first part > 12)
    const dmy = normalized.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (dmy) {
      const a = Number(dmy[1]);
      const b = Number(dmy[2]);
      const y = Number(dmy[3]);
      const hh = Number(dmy[4] || 0);
      const mm = Number(dmy[5] || 0);
      const ss = Number(dmy[6] || 0);
      if (a > 12) {
        return Math.floor(Date.UTC(y, b - 1, a, hh, mm, ss) / 1000);
      }
    }

    // ISO or Date.parse — treat offset-less datetimes deterministically as UTC
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
    let t = hasTz
      ? Date.parse(normalized)
      : Date.parse(normalized.replace(' ', 'T') + 'Z');
    if (!Number.isFinite(t)) {
      t = Date.parse(normalized);
    }
    if (Number.isFinite(t)) return Math.floor(t / 1000);

    return NaN;
  }

  function parseRawCSV(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const delimiter = detectDelimiter(clean);
    const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('CSV must contain at least a header row and one data row.');
    }

    const firstRow = splitLine(lines[0], delimiter);
    const looksLikeDataRow =
      firstRow.length >= 5 &&
      Number.isFinite(parseTimestamp(firstRow[0], 0)) &&
      [1, 2, 3, 4].every((idx) => Number.isFinite(parseNumber(firstRow[idx])));
    const hasHeader = !looksLikeDataRow && firstRow.some((cell) => /[a-zA-Z]/.test(cell));

    let headers;
    let startIdx;
    if (hasHeader) {
      headers = firstRow.map((h, i) => h || `col_${i}`);
      startIdx = 1;
    } else {
      headers = firstRow.map((_, i) => `col_${i}`);
      startIdx = 0;
    }

    const rows = [];
    for (let i = startIdx; i < lines.length; i++) {
      const cols = splitLine(lines[i], delimiter);
      if (cols.length >= 4) rows.push(cols);
    }

    const mapping = autoDetectMapping(headers, hasHeader);
    return { headers, rows, delimiter, mapping, hasHeader };
  }

  function autoDetectMapping(headers, hasHeader) {
    const mapping = { time: -1, open: -1, high: -1, low: -1, close: -1, volume: -1 };
    if (hasHeader) {
      const lower = headers.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9_ /]/g, ''));
      for (const field of Object.keys(HEADER_ALIASES)) {
        const aliases = HEADER_ALIASES[field];
        // Exact match first
        let idx = lower.findIndex((h) => aliases.includes(h));
        if (idx === -1) {
          // Contains match (skip single-letter aliases for contains)
          idx = lower.findIndex((h) =>
            aliases.some((a) => a.length > 2 && h.includes(a))
          );
        }
        if (idx !== -1 && !Object.values(mapping).includes(idx)) {
          mapping[field] = idx;
        }
      }
      // Prefer plain 'close' over 'adj close' if both exist
      const exactClose = lower.findIndex((h) => h === 'close');
      if (exactClose !== -1) mapping.close = exactClose;
    } else if (headers.length >= 5) {
      mapping.time = 0;
      mapping.open = 1;
      mapping.high = 2;
      mapping.low = 3;
      mapping.close = 4;
      if (headers.length >= 6) mapping.volume = 5;
    }
    return mapping;
  }

  function isMappingComplete(mapping) {
    return mapping.time >= 0 && mapping.open >= 0 && mapping.high >= 0 && mapping.low >= 0 && mapping.close >= 0;
  }

  function buildCandles(rows, mapping) {
    const candles = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const time = parseTimestamp(r[mapping.time], i);
      const open = parseNumber(r[mapping.open]);
      const high = parseNumber(r[mapping.high]);
      const low = parseNumber(r[mapping.low]);
      const close = parseNumber(r[mapping.close]);
      const volume = mapping.volume >= 0 ? (parseNumber(r[mapping.volume]) || 0) : 0;

      if (!Number.isFinite(time) || !Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) {
        continue;
      }

      candles.push({
        time,
        open,
        high: Math.max(high, open, close),
        low: Math.min(low, open, close),
        close,
        volume: Math.max(0, volume)
      });
    }

    if (candles.length === 0) {
      throw new Error('No valid OHLC rows could be parsed with the selected columns.');
    }

    // Sort chronologically & deduplicate identical timestamps
    candles.sort((a, b) => a.time - b.time);
    const deduped = [];
    for (const c of candles) {
      if (deduped.length > 0 && deduped[deduped.length - 1].time === c.time) {
        deduped[deduped.length - 1] = c;
      } else {
        deduped.push(c);
      }
    }
    return deduped;
  }

  function inferTimeframe(candles) {
    if (candles.length < 2) return '1D';
    const diffs = [];
    const step = Math.max(1, Math.floor(candles.length / 40));
    for (let i = step; i < candles.length; i += step) {
      const d = candles[i].time - candles[i - 1].time;
      if (d > 0) diffs.push(d);
    }
    if (!diffs.length) return '1D';
    diffs.sort((a, b) => a - b);
    const median = diffs[Math.floor(diffs.length / 2)];
    if (median < 120) return '1m';
    if (median < 240) return '3m';
    if (median < 600) return '5m';
    if (median < 1800) return '15m';
    if (median < 3000) return '30m';
    if (median < 7200) return '1H';
    if (median < 18000) return '4H';
    if (median < 172800) return '1D';
    if (median < 1209600) return '1W';
    return '1M';
  }

  function generateSampleData() {
    // Deterministic seeded PRNG so demo chart looks crisp & realistic every load
    let seed = 421337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const count = 220;
    const tfSec = 3 * 60; // 3m candles
    const endTs = Math.floor(Date.UTC(2026, 11, 20, 12, 0, 0) / 1000);
    const startTs = endTs - count * tfSec;

    const candles = [];
    let price = 61200;

    // Structured swings so trendlines, fib retracement & RR positions look natural
    for (let i = 0; i < count; i++) {
      let drift = 0;
      if (i < 42) drift = 220;        // initial rally
      else if (i < 74) drift = -180;  // pullback
      else if (i < 125) drift = 280;  // breakout impulse
      else if (i < 158) drift = -210; // healthy retracement to ~0.5/0.618
      else if (i < 192) drift = 165;  // recovery wave
      else drift = 60;                // consolidation / expansion

      const volFactor = 320 + rand() * 540;
      const open = price;
      const change = drift + (rand() - 0.5) * volFactor * 2.1;
      const close = Math.max(40000, open + change);
      const wickUp = rand() * volFactor * 0.95;
      const wickDn = rand() * volFactor * 0.95;
      const high = Math.max(open, close) + wickUp;
      const low = Math.min(open, close) - wickDn;
      const volume = Math.round((Math.abs(change) / 300 + 0.6 + rand() * 1.4) * 1850);

      candles.push({
        time: startTs + i * tfSec,
        open: round2(open),
        high: round2(high),
        low: round2(low),
        close: round2(close),
        volume
      });
      price = close;
    }

    return candles;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function candlesToCSV(candles) {
    const lines = ['time,open,high,low,close,volume'];
    for (const c of candles) {
      const iso = new Date(c.time * 1000).toISOString().replace('.000Z', 'Z');
      lines.push(`${iso},${c.open},${c.high},${c.low},${c.close},${c.volume}`);
    }
    return lines.join('\n');
  }

  const TIMEFRAMES = [
    { label: '1m',  seconds: 60 },
    { label: '3m',  seconds: 180 },
    { label: '5m',  seconds: 300 },
    { label: '15m', seconds: 900 },
    { label: '30m', seconds: 1800 },
    { label: '1H',  seconds: 3600 },
    { label: '4H',  seconds: 14400 },
    { label: '1D',  seconds: 86400 },
    { label: '1W',  seconds: 604800 },
    { label: '1M',  seconds: 2592000 }
  ];

  function timeframeSeconds(tf) {
    const found = TIMEFRAMES.find((t) => t.label === tf);
    return found ? found.seconds : 60;
  }

  function getBucketTime(ts, targetTf, targetSec) {
    if (targetTf === '1W') {
      const d = new Date(ts * 1000);
      const diffToMon = (d.getUTCDay() + 6) % 7;
      return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon) / 1000);
    }
    if (targetTf === '1M') {
      const d = new Date(ts * 1000);
      return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
    }
    return Math.floor(ts / targetSec) * targetSec;
  }

  function resampleCandles(candles, targetTf, baseTf) {
    if (!Array.isArray(candles) || candles.length === 0) return [];
    const targetSec = timeframeSeconds(targetTf);
    const baseSec = timeframeSeconds(baseTf || inferTimeframe(candles));
    if (targetTf === baseTf || targetSec <= baseSec) return candles;

    const out = [];
    let cur = null;

    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const bucket = getBucketTime(c.time, targetTf, targetSec);
      if (!cur || cur.time !== bucket) {
        if (cur) out.push(cur);
        cur = {
          time: bucket,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume || 0
        };
      } else {
        if (c.high > cur.high) cur.high = c.high;
        if (c.low < cur.low) cur.low = c.low;
        cur.close = c.close;
        cur.volume += c.volume || 0;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  TC.CSV = {
    TIMEFRAMES,
    parseRawCSV,
    isMappingComplete,
    buildCandles,
    inferTimeframe,
    timeframeSeconds,
    resampleCandles,
    generateSampleData,
    candlesToCSV
  };
})(window);
