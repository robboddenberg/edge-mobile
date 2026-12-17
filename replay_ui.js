/* Edge (MNQ): Mobile-First Replay-Trainer (Touch-Canvas 15m/5m, Crosshair, Offscreen-Levels), 6-Gate-Readiness & 1-Klick-Sync (0 innerHTML) */

import { DEFAULT_PLAYBOOK_ID, getPlaybookSpec } from "./playbooks.js";
import {
  add5MinHHMM,
  aggregateBars15m,
  computeOrb15LevelsFromBars,
  evaluateReplayTrade,
  orderBlindSessionsDeterministic,
  previewReplayOrder,
} from "./replay_engine.js";
import {
  buildMobileSyncExportBundle,
  importBackupIntoStandalone,
  isStandalonePwa,
} from "./shim.js";
import {
  etClockToBerlin,
  etClockToBerlinWithTz,
  getBerlinSessionWindows,
} from "./time_display.js";

const DIAG_LABELS = {
  VWAP_ALIGNED: "VWAP-Seite OK",
  COUNTER_VWAP: "Gegen VWAP (Note C)",
  IB_BREAK_CONFIRMED: "5m-IB-Close bestätigt",
  NO_IB_CLOSE: "Kein vorheriger 5m-IB-Close",
  IB_RETEST_CONFIRMED: "IB-Retest bestätigt",
  NO_IB_RETEST: "Kein Rücklauf an IB (Runaway)",
  ORB_BREAK_CONFIRMED: "5m-OR-Close bestätigt",
  ORB_DIRECT_BREAK_OK: "Direkter 5m-OR-Ausbruch OK",
  NO_ORB_CLOSE: "Kein 5m-OR-Ausbruch bestätigt",
  ORB_RETEST_CONFIRMED: "OR-15m-Retest bestätigt",
  NO_ORB_RETEST: "Kein Rücklauf an OR 15m (Runaway)",
  VWAP_PULLBACK_CONFIRMED: "VWAP-Pullback bestätigt",
  NO_VWAP_PULLBACK: "Kein Rücklauf an VWAP",
  CONFIRMATION_CANDLE_OK: "Bestätigungskerze OK",
  NO_CONFIRMATION_CANDLE: "Keine Bestätigungskerze",
  STOP_IN_CORRIDOR: "Stop im Korridor OK",
  STOP_EXCEEDS_MAX: "Stop über Maximum (Pflicht-SKIP, Note C)",
  STOP_TOO_TIGHT: "Stop < 12 Pkt. (zu eng)",
  RED_DAY_VIOLATION: "Trade an Roter Ampel (Note C)",
  NEWS_1000_VIOLATION: "Einstieg vor 10:00-ET-High-News (Note C)",
  FREE_SPACE_OK: "Freiraum >= 1,5 R OK",
  OBSTACLE_TOO_CLOSE: "Hindernis < 1,5 R entfernt",
  VWAP_MAGNET_OK: "VWAP-Magnet-Richtung OK",
  NO_VWAP_MAGNET: "Gegen VWAP-Magnet (Note C)",
  IB_FAKEOUT_CONFIRMED: "IB-Fakeout zurück in IB bestätigt",
  NO_IB_FAKEOUT: "Kein bestätigter IB-Fakeout",
  WALL_REJECT_CONFIRMED: "Wand-Abweisung (PDH/PDL/EU/Asia) bestätigt",
  NO_WALL_REJECT: "Kein Wand-Kontakt (<= 3 Pkt.)",
  VWAP_SPACE_OK: "VWAP-Abstand >= 1,0 R OK",
  VWAP_TOO_CLOSE: "VWAP < 1,0 R entfernt (zu nah)",
};

const MARKET_DAY_CHIPS = ["Trend-Tag", "IB-Fakeout", "Chop / Seitwärts", "Runaway", "News-Volatil"];
const QUICK_CHIPS = ["Ruhig", "Geduldig", "Fokussiert", "Unsicher", "FOMO", "Ungeduldig"];

function fmtUsdCents(cents) {
  const num = Number(cents || 0) / 100;
  const sign = num > 0 ? "+" : "";
  return `${sign}${num.toFixed(2).replace(".", ",")}\u00A0$`;
}

function getCssVar(name, fallback) {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

function findRangeEndIndex(bars, playbookSpec = null) {
  const targetStart = playbookSpec && playbookSpec.id === "orb_15m" ? "09:40" : "09:55";
  const idx = (bars || []).findIndex((b) => b.t === targetStart);
  return idx >= 0 ? idx : Math.min(5, Math.max(0, (bars || []).length - 1));
}

function getChartBarsSlice(session, revealedCount, uiState) {
  const revealed5m = (session.bars_5m || []).slice(0, Math.max(1, revealedCount));
  const bars = uiState.timeframe === "15m" ? aggregateBars15m(revealed5m).bars15m : revealed5m;
  const windowSize = uiState.zoomBars === 16 ? 16 : 36;
  const maxPan = Math.max(0, bars.length - windowSize);
  const pan = Math.max(0, Math.min(maxPan, uiState.panOffset || 0));
  const end = bars.length - pan;
  const start = Math.max(0, end - windowSize);
  return { visible: bars.slice(start, end), total: bars.length, maxPan };
}

function formatOhlcLine(session, bar, activeIndex, totalVisible, uiState = null, orbLvls = null) {
  if (!bar) return "Tippen oder ziehen auf dem Chart für exakte Kerzenwerte (OHLCV).";
  const timeDe = etClockToBerlin(session.trading_date, bar.t);
  const lvls = session.levels || {};
  const isOrb = Boolean(uiState && uiState.activePlaybookId === "orb_15m");
  const parts = [
    `${timeDe} Uhr`,
    `O ${Number(bar.o).toFixed(0)}`,
    `H ${Number(bar.h).toFixed(0)}`,
    `L ${Number(bar.l).toFixed(0)}`,
    `C ${Number(bar.c).toFixed(0)}`,
  ];
  if (bar.v != null) {
    parts.push(`Vol ${Number(bar.v).toLocaleString("de-DE")}`);
  }
  if (isOrb) {
    if (orbLvls && orbLvls.or_high != null) {
      const diffOrh = Number(bar.c) - Number(orbLvls.or_high);
      const sign = diffOrh >= 0 ? "+" : "";
      parts.push(`ORH ${sign}${diffOrh.toFixed(1).replace(".", ",")}`);
    }
  } else if (lvls.ib_high != null) {
    const diffIbh = Number(bar.c) - Number(lvls.ib_high);
    const sign = diffIbh >= 0 ? "+" : "";
    parts.push(`IBH ${sign}${diffIbh.toFixed(1).replace(".", ",")}`);
  }
  if (activeIndex != null && totalVisible) {
    parts.push(`#${activeIndex + 1}/${totalVisible}`);
  }
  return parts.join(" · ");
}

/**
 * Zeichnet einen interaktiven HiDPI-Canvas-Chart (15m/5m, Volumen, Offscreen-Hindernisse, Entry/Exit-Marker, Crosshair).
 */
function drawReplayChart(canvas, session, revealedCount, uiState, previewOrder, activeResult, ohlcEl) {
  if (!canvas || !session) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.max(280, canvas.clientWidth || 340);
  const cssH = Math.max(200, canvas.clientHeight || 270);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);

  const bg = getCssVar("--chart-bg", "#080A0F");
  const gridCol = getCssVar("--chart-grid", "rgba(255,255,255,0.045)");
  const axisLineCol = getCssVar("--chart-axis-line", "rgba(255,255,255,0.09)");
  const txtCol = getCssVar("--chart-axis-text", "#7D889D");
  const posCol = getCssVar("--chart-bull", "#22C58B");
  const posWickCol = getCssVar("--chart-bull-wick", "rgba(34,197,139,0.68)");
  const negCol = getCssVar("--chart-bear", "#EF5B67");
  const negWickCol = getCssVar("--chart-bear-wick", "rgba(239,91,103,0.68)");
  const accCol = getCssVar("--accent", "#4F7CFF");
  const warnCol = getCssVar("--warning", "#E5A035");
  const vwapCol = getCssVar("--chart-vwap", "#60A5FA");
  const ibFillCol = getCssVar("--chart-ib-fill", "rgba(79,124,255,0.075)");
  const asiaCol = getCssVar("--chart-level-asia", "#8B96AA");
  const pdhlCol = getCssVar("--chart-level-pdhl", "#A8B3C5");

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cssW, cssH);

  const { visible } = getChartBarsSlice(session, revealedCount, uiState);
  if (!visible.length) return null;

  const padL = 8;
  const padR = 56;
  const padT = 18;
  const padB = 22;
  const plotW = cssW - padL - padR;
  const plotH = cssH - padT - padB;
  const volBandH = Math.round(plotH * 0.16);
  const candlePlotH = plotH - volBandH - 4;
  const usedLabelYs = [];

  const prices = [];
  let maxVol = 0;
  for (const b of visible) {
    prices.push(Number(b.h), Number(b.l));
    if (uiState.overlays.vwap && b.vwap != null) prices.push(Number(b.vwap));
    if (b.v != null && Number(b.v) > maxVol) maxVol = Number(b.v);
  }
  const lvls = session.levels || {};
  const isOrbPlaybook = uiState.activePlaybookId === "orb_15m";
  const revealed5mForOrb = (session.bars_5m || []).slice(0, Math.max(1, revealedCount));
  const orbLvls = isOrbPlaybook ? computeOrb15LevelsFromBars(revealed5mForOrb) : null;
  if (isOrbPlaybook) {
    if (uiState.overlays.ib && orbLvls) {
      prices.push(Number(orbLvls.or_high), Number(orbLvls.or_low));
    }
  } else if (uiState.overlays.ib && lvls.ib_high != null && lvls.ib_low != null) {
    prices.push(Number(lvls.ib_high), Number(lvls.ib_low));
  }
  if (previewOrder) {
    prices.push(Number(previewOrder.entry_price), Number(previewOrder.stop_price), Number(previewOrder.tp_price));
  }
  if (activeResult) {
    prices.push(Number(activeResult.entry_price), Number(activeResult.stop_price), Number(activeResult.tp_price));
  }

  let minP = Math.min(...prices);
  let maxP = Math.max(...prices);
  const span = Math.max(10, maxP - minP);
  minP -= span * 0.08;
  maxP += span * 0.08;

  const yOf = (p) => padT + ((maxP - p) / (maxP - minP)) * candlePlotH;
  const stepX = plotW / Math.max(visible.length, 8);
  const candleW = Math.max(3, Math.min(14, stepX * 0.64));

  // Horizontales Gitter & Preis-Achse rechts
  ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= 4; i += 1) {
    const p = minP + ((maxP - minP) * i) / 4;
    const y = Math.round(yOf(p)) + 0.5;
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(cssW - padR, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = txtCol;
    ctx.fillText(p.toFixed(0), cssW - 4, y);
  }

  // Vertikale Trennlinie zur Preis-Achse
  const axisX = Math.round(cssW - padR) + 0.5;
  ctx.strokeStyle = axisLineCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(axisX, padT);
  ctx.lineTo(axisX, cssH - padB);
  ctx.stroke();

  // Opening Range (ORB 15m) oder Initial Balance (IB 30m) Box (streng ohne Look-Ahead)
  if (isOrbPlaybook) {
    if (uiState.overlays.ib && orbLvls) {
      const yH = yOf(Number(orbLvls.or_high));
      const yL = yOf(Number(orbLvls.or_low));
      ctx.fillStyle = ibFillCol;
      ctx.fillRect(padL, yH, plotW, Math.max(1, yL - yH));
      drawHLine(ctx, yH, padL, cssW - padR, accCol, `ORH ${Number(orbLvls.or_high).toFixed(0)}`, [4, 3], usedLabelYs, padT, padT + candlePlotH);
      drawHLine(ctx, yL, padL, cssW - padR, accCol, `ORL ${Number(orbLvls.or_low).toFixed(0)}`, [4, 3], usedLabelYs, padT, padT + candlePlotH);
    }
  } else if (uiState.overlays.ib && lvls.ib_high != null && lvls.ib_low != null) {
    const yH = yOf(Number(lvls.ib_high));
    const yL = yOf(Number(lvls.ib_low));
    ctx.fillStyle = ibFillCol;
    ctx.fillRect(padL, yH, plotW, Math.max(1, yL - yH));
    drawHLine(ctx, yH, padL, cssW - padR, accCol, `IBH ${Number(lvls.ib_high).toFixed(0)}`, [4, 3], usedLabelYs, padT, padT + candlePlotH);
    drawHLine(ctx, yL, padL, cssW - padR, accCol, `IBL ${Number(lvls.ib_low).toFixed(0)}`, [4, 3], usedLabelYs, padT, padT + candlePlotH);
  }

  // Optionale Key-Levels + Offscreen-Hindernis-Erfassung (Loesung der 1,5-R-Falle)
  const offscreenAbove = [];
  const offscreenBelow = [];
  const lastBar = visible[visible.length - 1];
  const refPrice = previewOrder ? Number(previewOrder.entry_price) : lastBar ? Number(lastBar.c) : null;

  const inspectOrDrawLevel = (val, col, lbl, dash, isEnabled) => {
    if (val == null) return;
    const num = Number(val);
    if (num >= minP && num <= maxP) {
      if (isEnabled) {
        drawHLine(ctx, yOf(num), padL, cssW - padR, col, `${lbl} ${num.toFixed(0)}`, dash, usedLabelYs, padT, padT + candlePlotH);
      }
      return;
    }
    if (refPrice !== null && (isEnabled || Boolean(previewOrder))) {
      const dist = Math.abs(num - refPrice);
      if (num > maxP) offscreenAbove.push({ lbl, price: num, dist, col });
      else if (num < minP) offscreenBelow.push({ lbl, price: num, dist, col });
    }
  };

  inspectOrDrawLevel(lvls.eu_high, warnCol, "EUH", [2, 3], Boolean(uiState.overlays.eu));
  inspectOrDrawLevel(lvls.eu_low, warnCol, "EUL", [2, 3], Boolean(uiState.overlays.eu));
  inspectOrDrawLevel(lvls.asia_high, asiaCol, "AsiaH", [2, 4], Boolean(uiState.overlays.asia));
  inspectOrDrawLevel(lvls.asia_low, asiaCol, "AsiaL", [2, 4], Boolean(uiState.overlays.asia));
  inspectOrDrawLevel(lvls.pdh, pdhlCol, "PDH", [6, 3], Boolean(uiState.overlays.pdhl));
  inspectOrDrawLevel(lvls.pdl, pdhlCol, "PDL", [6, 3], Boolean(uiState.overlays.pdhl));

  // Volumen-Histogramm am unteren Rand
  if (maxVol > 0) {
    const volBaseY = cssH - padB;
    ctx.save();
    visible.forEach((b, i) => {
      const v = Number(b.v || 0);
      if (v <= 0) return;
      const cx = padL + i * stepX + stepX / 2;
      const vh = Math.max(2, (v / maxVol) * volBandH);
      const bull = Number(b.c) >= Number(b.o);
      ctx.fillStyle = bull ? "rgba(34,197,139,0.22)" : "rgba(239,91,103,0.22)";
      ctx.fillRect(cx - candleW / 2, volBaseY - vh, candleW, vh);
    });
    ctx.restore();
  }

  // Session-VWAP Linie
  if (uiState.overlays.vwap) {
    ctx.strokeStyle = vwapCol;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([]);
    ctx.beginPath();
    visible.forEach((b, i) => {
      const cx = padL + i * stepX + stepX / 2;
      const cy = yOf(Number(b.vwap));
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }

  // Kerzen + Zeitachse
  visible.forEach((b, i) => {
    const cx = padL + i * stepX + stepX / 2;
    const o = Number(b.o);
    const h = Number(b.h);
    const l = Number(b.l);
    const c = Number(b.c);
    const bull = c >= o;
    const col = bull ? posCol : negCol;
    const wickCol = bull ? posWickCol : negWickCol;

    ctx.strokeStyle = wickCol;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx, yOf(h));
    ctx.lineTo(cx, yOf(l));
    ctx.stroke();

    const topY = yOf(Math.max(o, c));
    const botY = yOf(Math.min(o, c));
    ctx.fillStyle = col;
    ctx.fillRect(cx - candleW / 2, topY, candleW, Math.max(2, botY - topY));

    const timeStep = visible.length <= 16 ? 4 : 6;
    if (i === 0 || i === visible.length - 1 || i % timeStep === 0) {
      const timeLabelDe = etClockToBerlin(session.trading_date, b.t);
      ctx.fillStyle = txtCol;
      ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
      if (i === 0) {
        ctx.textAlign = "left";
        ctx.fillText(timeLabelDe, padL, cssH - 8);
      } else if (i === visible.length - 1) {
        ctx.textAlign = "right";
        ctx.fillText(timeLabelDe, cssW - padR, cssH - 8);
      } else {
        ctx.textAlign = "center";
        ctx.fillText(timeLabelDe, cx, cssH - 8);
      }
    }
  });

  // Entry- & Exit-Zeitachsen-Marker nach Aufloesung
  if (activeResult && uiState.timeframe === "5m") {
    const entryBarT = activeResult.entry_bar_t;
    const exitMinus5 = (() => {
      if (!activeResult.exit_bar_time_et) return null;
      const [hh, mm] = activeResult.exit_bar_time_et.split(":").map(Number);
      const tot = hh * 60 + mm - 5;
      return `${String(Math.floor(tot / 60)).padStart(2, "0")}:${String(tot % 60).padStart(2, "0")}`;
    })();
    const drawMarker = (barIdx, tag, color) => {
      if (barIdx < 0) return;
      const cx = padL + barIdx * stepX + stepX / 2;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, cssH - padB);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.font = "bold 9px ui-monospace, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.fillText(tag, cx, padT + 8);
      ctx.restore();
    };
    drawMarker(visible.findIndex((b) => b.t === entryBarT), "IN", accCol);
    if (exitMinus5) {
      drawMarker(
        visible.findIndex((b) => b.t === exitMinus5),
        activeResult.exit_reason === "TP" ? "TP" : activeResult.exit_reason === "SL" ? "SL" : "TS",
        activeResult.exit_reason === "TP" ? posCol : activeResult.exit_reason === "SL" ? negCol : warnCol
      );
    }
  }

  // Offscreen-Hindernis-Pille oben/unten (schuetzt vor unsichtbaren Waenden < 1,5 R)
  const stopPtsPreview = previewOrder ? Number(previewOrder.stop_points) : null;
  const drawOffscreenPill = (items, isTop) => {
    if (!items.length) return;
    items.sort((a, b) => a.dist - b.dist);
    const nearest = items[0];
    let text = `${isTop ? "▲" : "▼"} ${nearest.lbl} ${nearest.price.toFixed(0)} (+${nearest.dist.toFixed(0)} Pkt.)`;
    let pillBg = getCssVar("--bg-elevated", "#141A24");
    let pillBorder = nearest.col;
    let pillText = nearest.col;
    if (stopPtsPreview && stopPtsPreview > 0) {
      const rDist = nearest.dist / stopPtsPreview;
      const isDanger =
        rDist < 1.5 &&
        ((isTop && previewOrder.direction === "LONG") || (!isTop && previewOrder.direction === "SHORT"));
      text = `${isTop ? "▲" : "▼"} ${nearest.lbl} ${nearest.price.toFixed(0)} (${rDist.toFixed(1).replace(".", ",")} R${isDanger ? " < 1,5 R!" : ""})`;
      if (isDanger) {
        pillBg = "rgba(229, 160, 53, 0.22)";
        pillBorder = warnCol;
        pillText = warnCol;
      }
    }
    ctx.save();
    ctx.font = "bold 9.5px ui-monospace, Menlo, Consolas, monospace";
    const tw = ctx.measureText(text).width;
    const pw = Math.min(plotW - 8, tw + 14);
    const ph = 16;
    const px = cssW - padR - pw - 4;
    const py = isTop ? 2 : padT + candlePlotH - ph - 2;
    ctx.fillStyle = pillBg;
    ctx.strokeStyle = pillBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(px, py, pw, ph, 4);
    else ctx.rect(px, py, pw, ph);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pillText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + pw / 2, py + ph / 2 + 0.5);
    ctx.restore();
  };
  drawOffscreenPill(offscreenAbove, true);
  drawOffscreenPill(offscreenBelow, false);

  // Aktueller Schlusskurs-Marker rechts auf der Preis-Achse
  if (lastBar) {
    const lastClose = Number(lastBar.c);
    const lastBull = lastClose >= Number(lastBar.o);
    const lastY = Math.max(padT + 8, Math.min(padT + candlePlotH - 8, yOf(lastClose)));
    const tagH = 16;
    const tagW = padR - 4;
    ctx.fillStyle = lastBull ? posCol : negCol;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cssW - padR + 2, lastY - tagH / 2, tagW, tagH, 4);
    else ctx.rect(cssW - padR + 2, lastY - tagH / 2, tagW, tagH);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 9.5px ui-monospace, Menlo, Consolas, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(lastClose.toFixed(0), cssW - 5, lastY + 0.5);
  }

  // Order-Vorschau oder Ergebnis-Linien (Entry, SL, TP mit exaktem Preiswert)
  const orderLines = activeResult || previewOrder;
  if (orderLines) {
    drawHLine(ctx, yOf(Number(orderLines.entry_price)), padL, cssW - padR, accCol, `Entry ${Number(orderLines.entry_price).toFixed(0)}`, [], usedLabelYs, padT, padT + candlePlotH);
    drawHLine(ctx, yOf(Number(orderLines.stop_price)), padL, cssW - padR, negCol, `SL ${Number(orderLines.stop_price).toFixed(0)}`, [3, 3], usedLabelYs, padT, padT + candlePlotH);
    drawHLine(ctx, yOf(Number(orderLines.tp_price)), padL, cssW - padR, posCol, `TP ${Number(orderLines.tp_price).toFixed(0)}`, [3, 3], usedLabelYs, padT, padT + candlePlotH);
  }

  // Aktiver Tap-/Drag-Crosshair
  if (typeof uiState.crosshairIdx === "number" && visible[uiState.crosshairIdx]) {
    const idx = uiState.crosshairIdx;
    const cb = visible[idx];
    const cx = Math.round(padL + idx * stepX + stepX / 2) + 0.5;
    const cy = Math.round(yOf(Number(cb.c))) + 0.5;
    ctx.save();
    ctx.strokeStyle = accCol;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, cssH - padB);
    ctx.moveTo(padL, cy);
    ctx.lineTo(cssW - padR, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = accCol;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (ohlcEl) ohlcEl.textContent = formatOhlcLine(session, cb, idx, visible.length, uiState, orbLvls);
  } else if (ohlcEl && lastBar) {
    ohlcEl.textContent = formatOhlcLine(session, lastBar, null, visible.length, uiState, orbLvls);
  }

  return { padL, stepX, count: visible.length };
}

function drawHLine(ctx, y, x1, x2, color, label, dash, usedLabelYs, minY, maxY) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.setLineDash(dash || []);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.font = "9.5px ui-monospace, Menlo, Consolas, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  let labelY = Math.max((minY || 14) + 10, y - 2);
  if (Array.isArray(usedLabelYs)) {
    const minGap = 11;
    let tries = 0;
    while (usedLabelYs.some((uy) => Math.abs(uy - labelY) < minGap) && tries < 8) {
      labelY += minGap;
      tries += 1;
    }
    if (maxY && labelY > maxY - 2) {
      labelY = Math.max((minY || 14) + 10, y - 2 - minGap);
    }
    usedLabelYs.push(labelY);
  }
  ctx.fillText(label, x1 + 3, labelY);
  ctx.restore();
}

export function renderReplayView(container, ctx) {
  const { el, clearNode, replayState, getPack, getConfig, getProgress, saveProgress, getReadiness, refreshReplayData, apiFetch, toast } = ctx;
  const playbookId = ctx.playbookId || DEFAULT_PLAYBOOK_ID;
  const playbookSpec = ctx.playbookSpec || getPlaybookSpec(playbookId);
  const isOrb = playbookSpec.id === "orb_15m";
  replayState.activePlaybookId = playbookSpec.id;
  if (!playbookSpec.replay_setups.includes(replayState.setup)) {
    replayState.setup = playbookSpec.primary_setup;
  }
  clearNode(container);

  const pack = getPack();
  const sessions = (pack && pack.sessions) || [];
  const blindOrderedSessions = orderBlindSessionsDeterministic(sessions);
  const progress = getProgress();
  const readiness = getReadiness();
  const cfg = getConfig() || {};
  const completedBlind = new Set((progress && progress.completed_blind_sessions) || []);
  if (!(replayState.coachPreviewed instanceof Set)) {
    replayState.coachPreviewed = new Set();
  }
  if (!replayState.targetRr) {
    replayState.targetRr = cfg.default_replay_rr || "2.0";
  }

  const pickNextBlindSession = () => {
    const cleanNext = blindOrderedSessions.find(
      (s) => !completedBlind.has(s.session_id) && !replayState.coachPreviewed.has(s.session_id)
    );
    return cleanNext || blindOrderedSessions.find((s) => !completedBlind.has(s.session_id)) || blindOrderedSessions[0];
  };

  // Kopf & 3 Sub-Tabs (im Fokus-Modus automatisch ausgeblendet via .secondary-panel)
  const hero = el("section", { class: "card learn-hero-card secondary-panel" }, [
    el("div", { class: "card-head replay-mobile-hide" }, [
      el("div", {}, [
        el("span", {
          class: "eyebrow",
          text: isStandalonePwa()
            ? `Handy-Offline-PWA · ${sessions.length} echte NQ=F Handelstage`
            : `Lokaler Server · ${sessions.length} echte NQ=F Handelstage`,
        }),
        el("h1", { id: "nav-replay-title", text: `Replay-Trainer (${playbookSpec.short_label})` }),
      ]),
      readiness
        ? el("span", {
            class: `badge ${readiness.overall_ready ? "badge-pos" : "badge-warn"} tabular`,
            text: readiness.overall_ready
              ? "BEREIT FÜR PHASE 2"
              : `${readiness.passed_gates} / ${readiness.total_gates} Gates`,
          })
        : null,
    ]),
    el("div", { class: "learn-subnav", role: "tablist", "aria-label": "Replay Bereiche" }, [
      el("button", {
        type: "button",
        role: "tab",
        "aria-selected": String(replayState.subTab === "deck"),
        class: `btn-pill ${replayState.subTab === "deck" ? "is-active" : ""}`,
        text: "Replay-Deck",
        onClick: () => {
          replayState.subTab = "deck";
          renderReplayView(container, ctx);
        },
      }),
      el("button", {
        type: "button",
        role: "tab",
        "aria-selected": String(replayState.subTab === "readiness"),
        class: `btn-pill ${replayState.subTab === "readiness" ? "is-active" : ""}`,
        text: readiness ? `Readiness (${readiness.passed_gates}/6)` : "Readiness (6 Gates)",
        onClick: () => {
          replayState.subTab = "readiness";
          renderReplayView(container, ctx);
        },
      }),
      el("button", {
        type: "button",
        role: "tab",
        "aria-selected": String(replayState.subTab === "sync"),
        class: `btn-pill ${replayState.subTab === "sync" ? "is-active" : ""}`,
        text: "Backup & PC-Sync",
        onClick: () => {
          replayState.subTab = "sync";
          renderReplayView(container, ctx);
        },
      }),
    ]),
  ]);
  container.appendChild(hero);

  if (replayState.subTab === "readiness") {
    renderReadinessSection(container, ctx, readiness);
    return;
  }
  if (replayState.subTab === "sync") {
    renderSyncSection(container, ctx, readiness);
    return;
  }

  if (!sessions.length) {
    container.appendChild(
      el("section", { class: "card" }, [
        el("h2", { text: "Kein Replay-Rohdatenpaket geladen" }),
        el("p", {
          class: "muted",
          text: "Erzeuge das Paket mit scripts/build_replay_pack.py oder prüfe die Datei frontend/replay_pack.json.",
        }),
      ])
    );
    return;
  }

  // Aktive Session auswaehlen (im Blind-Modus deterministisch quer ueber alle Monate gemischt)
  let session = sessions.find((s) => s.session_id === replayState.sessionId);
  if (
    !session ||
    (replayState.mode === "BLIND" &&
      completedBlind.has(session.session_id) &&
      !replayState.lastResult &&
      !replayState.pendingNoTrade)
  ) {
    session = replayState.mode === "BLIND" ? pickNextBlindSession() : sessions[sessions.length - 1];
    replayState.sessionId = session.session_id;
    replayState.orderDirection = null;
    replayState.lastResult = null;
    replayState.pendingNoTrade = false;
    replayState.noTradeRevealed = false;
    replayState.crosshairIdx = null;
    replayState.panOffset = 0;
    const savedIdx =
      replayState.mode === "BLIND" &&
      progress &&
      progress.active_blind_progress &&
      progress.active_blind_progress[session.session_id];
    const ibEnd = findRangeEndIndex(session.bars_5m, playbookSpec);
    replayState.revealedIndex =
      typeof savedIdx === "number" && savedIdx >= ibEnd ? savedIdx : ibEnd;
  }

  const bars = session.bars_5m || [];
  const ibEndIdx = findRangeEndIndex(bars, playbookSpec);
  if (replayState.revealedIndex < ibEndIdx) replayState.revealedIndex = ibEndIdx;
  if (replayState.revealedIndex >= bars.length) replayState.revealedIndex = bars.length - 1;

  const isBlind = replayState.mode === "BLIND";
  if (!isBlind && !completedBlind.has(session.session_id)) {
    replayState.coachPreviewed.add(session.session_id);
  }
  const isLocked = isBlind && completedBlind.has(session.session_id);
  const sessionWin = getBerlinSessionWindows(session.trading_date);
  const currentBar = bars[replayState.revealedIndex];
  const currentCloseEt = currentBar ? add5MinHHMM(currentBar.t) : playbookSpec.entry_start_et;
  const currentCloseDe = etClockToBerlinWithTz(session.trading_date, currentCloseEt);
  const canPlaceOrder =
    !isLocked &&
    !replayState.lastResult &&
    !replayState.pendingNoTrade &&
    currentBar &&
    currentBar.t >= playbookSpec.entry_start_et &&
    currentBar.t <= playbookSpec.entry_end_et;
  const has1000NewsToday = (session.news_events || []).some(
    (ev) => ev.impact === "HIGH" && ev.time_et === "10:00"
  );
  const is1000NewsBlockedNow =
    Boolean(playbookSpec.has_1000_news_guard) &&
    has1000NewsToday &&
    Boolean(currentBar && currentBar.t < "10:00");
  const orbLevelsNow = isOrb ? computeOrb15LevelsFromBars(bars.slice(0, replayState.revealedIndex + 1)) : null;

  // Coach-Auswahl: bereits gespielte Blind-Sessions + letzte 15 Tage als Uebungsblock zuerst
  const coachPool = sessions.filter(
    (s, idx) => completedBlind.has(s.session_id) || idx >= Math.max(0, sessions.length - 15)
  );
  const coachOptions = coachPool.length ? coachPool : sessions;

  // Modus-Umschalter & Session-Kopf
  const modeCard = el("section", { class: "card replay-header-card" }, [
    el("div", { class: "replay-mode-row" }, [
      el("div", { class: "segmented" }, [
        el("button", {
          type: "button",
          class: `seg-btn ${replayState.mode === "COACH" ? "is-active" : ""}`,
          text: "Geführter Coach",
          onClick: () => {
            replayState.mode = "COACH";
            replayState.orderDirection = null;
            replayState.lastResult = null;
            replayState.pendingNoTrade = false;
            replayState.noTradeRevealed = false;
            replayState.crosshairIdx = null;
            replayState.panOffset = 0;
            const coachDefault = coachOptions[coachOptions.length - 1] || sessions[sessions.length - 1];
            replayState.sessionId = coachDefault.session_id;
            replayState.revealedIndex = findRangeEndIndex(coachDefault.bars_5m, playbookSpec);
            renderReplayView(container, ctx);
          },
        }),
        el("button", {
          type: "button",
          class: `seg-btn ${replayState.mode === "BLIND" ? "is-active" : ""}`,
          text: "Blind-Prüfung (Phase 2)",
          onClick: () => {
            replayState.mode = "BLIND";
            replayState.orderDirection = null;
            replayState.lastResult = null;
            replayState.pendingNoTrade = false;
            replayState.noTradeRevealed = false;
            replayState.crosshairIdx = null;
            replayState.panOffset = 0;
            const nextOpen = pickNextBlindSession();
            replayState.sessionId = nextOpen.session_id;
            const savedIdx =
              progress &&
              progress.active_blind_progress &&
              progress.active_blind_progress[nextOpen.session_id];
            const ibIdx = findRangeEndIndex(nextOpen.bars_5m, playbookSpec);
            replayState.revealedIndex = typeof savedIdx === "number" && savedIdx >= ibIdx ? savedIdx : ibIdx;
            renderReplayView(container, ctx);
          },
        }),
      ]),
      !isBlind
        ? el(
            "select",
            {
              class: "replay-session-select",
              "aria-label": "Übungstag wählen (ungespielte Blind-Sessions geschützt)",
              onChange: (e) => {
                replayState.sessionId = e.target.value;
                const chosen = sessions.find((s) => s.session_id === replayState.sessionId) || sessions[0];
                replayState.revealedIndex = findRangeEndIndex(chosen.bars_5m, playbookSpec);
                replayState.orderDirection = null;
                replayState.lastResult = null;
                replayState.pendingNoTrade = false;
                replayState.noTradeRevealed = false;
                replayState.crosshairIdx = null;
                replayState.panOffset = 0;
                renderReplayView(container, ctx);
              },
            },
            coachOptions.map((s) =>
              el("option", {
                value: s.session_id,
                selected: s.session_id === session.session_id,
                text: `${s.trading_date} (${s.traffic_light})${completedBlind.has(s.session_id) ? " · Review" : " · Übung"}`,
              })
            )
          )
        : el("span", {
            class: "badge badge-accent tabular",
            text: `${session.blind_label} · ${completedBlind.size}/${sessions.length} gelöst`,
          }),
    ]),
    // Pre-Market-Kontext-Streifen (im Fokus-Modus einklappbar via .secondary-panel)
    el("div", { class: "replay-meta-strip secondary-panel" }, [
      el("span", {
        class: `badge ${
          session.traffic_light === "GREEN"
            ? "badge-pos"
            : session.traffic_light === "RED"
              ? "badge-neg"
              : "badge-warn"
        }`,
        text: `Ampel ${session.traffic_light === "GREEN" ? "GRÜN" : session.traffic_light === "RED" ? "ROT" : "GELB"}`,
      }),
      el("span", {
        class: "tag-chip tabular",
        text: `M/W/T: ${session.trends.monthly[0]}/${session.trends.weekly[0]}/${session.trends.daily[0]}`,
      }),
      el("span", {
        class: "tag-chip tabular",
        text: isOrb
          ? `OR 15m: ${orbLevelsNow ? orbLevelsNow.or_size_points : "?"}\u00A0Pkt.`
          : `IB: ${session.levels.ib_size_points || "?"}\u00A0Pkt.`,
      }),
      session.atr_consumed_pct
        ? el("span", { class: "tag-chip tabular", text: `ATR: ${session.atr_consumed_pct}\u00A0%` })
        : null,
      session.atr5m_at_open_points
        ? el("span", {
            class: `tag-chip tabular${Number(session.atr5m_at_open_points) > 25 ? " warn" : ""}`,
            text: `5m-ATR: ${session.atr5m_at_open_points}`,
          })
        : null,
      (session.news_events || []).length
        ? el("span", {
            class: "tag-chip warn",
            text: `News: ${session.news_events.map((n) => n.title).join(", ")}`,
          })
        : null,
    ]),
  ]);
  container.appendChild(modeCard);

  // Order-Vorschau berechnen, falls Drawer offen
  let previewOrder = null;
  let previewErr = null;
  if (replayState.orderDirection && canPlaceOrder) {
    try {
      previewOrder = previewReplayOrder(
        session,
        {
          playbook_id: playbookSpec.id,
          setup: replayState.setup,
          direction: replayState.orderDirection,
          entry_bar_index: replayState.revealedIndex,
          stop_buffer_points: replayState.stopBuffer,
          stop_anchor: replayState.stopAnchor,
          target_rr: replayState.targetRr || cfg.default_replay_rr || playbookSpec.default_rr || "2.0",
          contracts: 1,
        },
        cfg
      );
    } catch (err) {
      previewErr = err.message;
    }
  }

  // Chart-Karte mit 15m/5m, 16K/36K Zoom, Levels-Toggle & OHLCV-Crosshair-Leiste
  const aggInfo = aggregateBars15m(bars.slice(0, replayState.revealedIndex + 1));
  const chartCanvas = el("canvas", {
    class: "replay-canvas",
    "aria-label": "Historischer MNQ Kerzenchart (antippen oder ziehen für OHLCV-Werte)",
  });
  const ohlcLineEl = el("div", {
    class: "replay-ohlc-bar mono",
    text: formatOhlcLine(session, currentBar, null, null, replayState, orbLevelsNow),
  });

  const overlayDefs = [
    ["vwap", "VWAP"],
    ["ib", isOrb ? "OR 15m" : "IB"],
    ["eu", "EU"],
    ["asia", "Asia"],
    ["pdhl", "PDH/PDL"],
  ];

  if (typeof replayState.showOverlays !== "boolean") {
    replayState.showOverlays = window.innerWidth > 640;
  }
  const activeOverlayCount = overlayDefs.filter(([key]) => Boolean(replayState.overlays[key])).length;
  const showFullSession = Boolean(replayState.lastResult) || Boolean(replayState.noTradeRevealed);
  const showCount = showFullSession ? bars.length : replayState.revealedIndex + 1;

  const redrawCanvasNow = () => {
    return drawReplayChart(
      chartCanvas,
      session,
      showCount,
      replayState,
      previewOrder,
      replayState.lastResult,
      ohlcLineEl
    );
  };

  const chartCard = el("section", { class: "card replay-chart-card" }, [
    el("div", { class: "replay-chart-toolbar" }, [
      el("div", { class: "segmented compact" }, [
        el("button", {
          type: "button",
          class: `seg-btn ${replayState.timeframe === "15m" ? "is-active" : ""}`,
          text:
            replayState.timeframe === "15m" && aggInfo.partialCount < 3
              ? `15m (${aggInfo.partialCount}/3)`
              : "15m",
          onClick: () => {
            replayState.timeframe = "15m";
            replayState.crosshairIdx = null;
            replayState.panOffset = 0;
            renderReplayView(container, ctx);
          },
        }),
        el("button", {
          type: "button",
          class: `seg-btn ${replayState.timeframe === "5m" ? "is-active" : ""}`,
          text: "5m",
          onClick: () => {
            replayState.timeframe = "5m";
            replayState.crosshairIdx = null;
            replayState.panOffset = 0;
            renderReplayView(container, ctx);
          },
        }),
      ]),
      el("div", { class: "replay-toolbar-right" }, [
        el("span", {
          class: "mono small replay-clock-badge",
          text: `${currentCloseDe}${sessionWin.is_dst_mismatch ? " · DST" : ""}`,
        }),
        el("button", {
          type: "button",
          class: `btn btn-sm btn-nowrap${replayState.zoomBars === 16 ? " btn-accent-outline" : ""}`,
          text: replayState.zoomBars === 16 ? "Zoom 16K" : "Zoom 36K",
          onClick: () => {
            replayState.zoomBars = replayState.zoomBars === 16 ? 36 : 16;
            replayState.panOffset = 0;
            replayState.crosshairIdx = null;
            renderReplayView(container, ctx);
          },
        }),
        el("button", {
          type: "button",
          class: `btn btn-sm btn-nowrap${replayState.showOverlays ? " btn-accent-outline" : ""}`,
          "aria-expanded": String(replayState.showOverlays),
          text: `Levels (${activeOverlayCount})`,
          onClick: () => {
            replayState.showOverlays = !replayState.showOverlays;
            renderReplayView(container, ctx);
          },
        }),
      ]),
    ]),
    replayState.showOverlays
      ? el(
          "div",
          { class: "replay-overlay-chips" },
          overlayDefs.map(([key, lbl]) =>
            el("button", {
              type: "button",
              class: `chip small-chip ${replayState.overlays[key] ? "is-active" : ""}`,
              text: lbl,
              onClick: (ev) => {
                replayState.overlays[key] = !replayState.overlays[key];
                ev.currentTarget.classList.toggle("is-active", Boolean(replayState.overlays[key]));
                redrawCanvasNow();
              },
            })
          )
        )
      : null,
    ohlcLineEl,
    el("div", { class: "replay-canvas-wrap" }, [chartCanvas]),
  ]);

  // Daumen-Aktionsleiste direkt unter dem Chart
  const atEnd = replayState.revealedIndex >= bars.length - 1;
  const controlsRow = el("div", { class: "replay-thumb-bar" }, [
    el("button", {
      type: "button",
      class: "btn btn-primary thumb-btn",
      text: atEnd ? `${sessionWin.time_stop} ${sessionWin.tz_label} erreicht` : "+1 Kerze (5m)",
      disabled: atEnd || Boolean(replayState.lastResult) || Boolean(replayState.pendingNoTrade) || isLocked,
      onClick: async () => {
        if (replayState.revealedIndex < bars.length - 1) {
          replayState.revealedIndex += 1;
          replayState.orderDirection = null;
          replayState.crosshairIdx = null;
          replayState.panOffset = 0;
          if (isBlind && progress) {
            const nextProg = {
              ...progress,
              updated_at: new Date().toISOString(),
              active_blind_progress: {
                ...(progress.active_blind_progress || {}),
                [session.session_id]: replayState.revealedIndex,
              },
            };
            await saveProgress(nextProg);
          }
          renderReplayView(container, ctx);
        }
      },
    }),
    el("button", {
      type: "button",
      class: `btn ${replayState.orderDirection === "LONG" ? "btn-pos" : "btn-secondary thumb-long"} thumb-btn`,
      text: "Long",
      disabled: !canPlaceOrder,
      onClick: () => {
        replayState.orderDirection = replayState.orderDirection === "LONG" ? null : "LONG";
        replayState.pendingNoTrade = false;
        renderReplayView(container, ctx);
        if (replayState.orderDirection) {
          const orderCard = container.querySelector(".replay-order-card");
          if (orderCard) orderCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      },
    }),
    el("button", {
      type: "button",
      class: `btn ${replayState.orderDirection === "SHORT" ? "btn-danger" : "btn-secondary thumb-short"} thumb-btn`,
      text: "Short",
      disabled: !canPlaceOrder,
      onClick: () => {
        replayState.orderDirection = replayState.orderDirection === "SHORT" ? null : "SHORT";
        replayState.pendingNoTrade = false;
        renderReplayView(container, ctx);
        if (replayState.orderDirection) {
          const orderCard = container.querySelector(".replay-order-card");
          if (orderCard) orderCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      },
    }),
    el("button", {
      type: "button",
      class: `btn ${replayState.pendingNoTrade ? "btn-accent-outline" : "btn-secondary"} thumb-btn`,
      text: "No-Trade",
      disabled: Boolean(replayState.lastResult) || Boolean(replayState.noTradeRevealed) || isLocked,
      onClick: () => {
        replayState.pendingNoTrade = !replayState.pendingNoTrade;
        replayState.noTradeRevealed = false;
        replayState.orderDirection = null;
        renderReplayView(container, ctx);
        if (replayState.pendingNoTrade) {
          const ntCard = container.querySelector(".replay-notrade-card");
          if (ntCard) ntCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      },
    }),
  ]);
  chartCard.appendChild(controlsRow);
  container.appendChild(chartCard);

  // Canvas-Rendering, Touch-Crosshair & ResizeObserver fuer Querformat
  let layoutMeta = null;
  let dragging = false;
  const updateCrosshairFromClientX = (clientX) => {
    if (!layoutMeta || layoutMeta.count <= 0) return;
    const rect = chartCanvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const rawIdx = Math.floor((x - layoutMeta.padL) / layoutMeta.stepX);
    const clamped = Math.max(0, Math.min(layoutMeta.count - 1, rawIdx));
    if (replayState.crosshairIdx !== clamped) {
      replayState.crosshairIdx = clamped;
      layoutMeta = redrawCanvasNow();
    }
  };
  chartCanvas.addEventListener("pointerdown", (ev) => {
    dragging = true;
    updateCrosshairFromClientX(ev.clientX);
  });
  chartCanvas.addEventListener("pointermove", (ev) => {
    if (!dragging && ev.pointerType === "touch") return;
    if (dragging || ev.pointerType === "mouse") {
      updateCrosshairFromClientX(ev.clientX);
    }
  });
  chartCanvas.addEventListener("pointerup", () => {
    dragging = false;
  });
  chartCanvas.addEventListener("pointerleave", () => {
    dragging = false;
    if (replayState.crosshairIdx !== null) {
      replayState.crosshairIdx = null;
      layoutMeta = redrawCanvasNow();
    }
  });

  requestAnimationFrame(() => {
    layoutMeta = redrawCanvasNow();
  });
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (!document.body.contains(chartCanvas)) {
        ro.disconnect();
        return;
      }
      layoutMeta = redrawCanvasNow();
    });
    ro.observe(chartCanvas);
  }

  // Sicherer No-Trade-Dialog mit Aufloesung & ehrlicher Unterscheidung No-Trade vs. Verpasstes Setup
  if (replayState.pendingNoTrade && !replayState.lastResult) {
    const isEarlyNoTrade = currentBar && currentBar.t < "10:45" && session.traffic_light !== "RED";
    const noteInputNt = el("input", {
      type: "text",
      class: "learn-search-input",
      placeholder: "Kurze Begründung (z. B. kein Retest, Stop > 25 Pkt., Rote Ampel) ...",
      value: replayState.noteDraft || "",
      onInput: (e) => {
        replayState.noteDraft = e.target.value;
      },
    });

    const commitReplayDayLog = async (entryType) => {
      try {
        const fresh = await apiFetch("/api/readiness");
        const revs = (fresh && fresh.revisions) || (readiness && readiness.revisions) || { journal: 0, learn_progress: 0 };
        await apiFetch("/api/replay/commit-daylog", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            playbook_id: playbookSpec.id,
            session_id: session.session_id,
            replay_mode: replayState.mode,
            entry_type: entryType,
            if_revision_journal: revs.journal || 0,
            if_revision_learn: revs.learn_progress || 0,
            emotion_chips: Array.from(replayState.selectedChips),
            market_day_chip: replayState.selectedMarketDayChip || null,
            notes:
              (replayState.noteDraft || "").trim() ||
              (entryType === "NO_TRADE"
                ? "Bewusster No-Trade nach Session-Prüfung."
                : "Setup im Rückblick übersehen (Verpasstes Setup)."),
          }),
        });
        toast(
          entryType === "NO_TRADE"
            ? "Bewusster No-Trade als Disziplin-Sieg gespeichert (+1 Streak)!"
            : "Als Verpasstes Setup gespeichert (ehrlich, neutral zur Streak).",
          "ok"
        );
        replayState.noteDraft = "";
        replayState.selectedChips = new Set();
        replayState.selectedMarketDayChip = null;
        replayState.pendingNoTrade = false;
        replayState.noTradeRevealed = false;
        replayState.sessionId = null;
        replayState.crosshairIdx = null;
        await refreshReplayData();
        renderReplayView(container, ctx);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (err) {
        toast(`Speichern fehlgeschlagen: ${err.message}`, "err");
      }
    };

    const ntChildren = [
      el("div", { class: "card-head" }, [
        el("div", {}, [
          el("span", {
            class: "eyebrow",
            text: replayState.noTradeRevealed
              ? `Auflösung · Echter Handelstag ${session.trading_date}`
              : "No-Trade Sicherheits-Check",
          }),
          el("h2", {
            text: replayState.noTradeRevealed
              ? "Rückblick prüfen: War No-Trade die richtige Entscheidung?"
              : "Session ohne Trade abschließen?",
          }),
        ]),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-secondary",
          text: "Zurück",
          disabled: Boolean(replayState.noTradeRevealed),
          onClick: () => {
            replayState.pendingNoTrade = false;
            renderReplayView(container, ctx);
          },
        }),
      ]),
    ];

    if (!replayState.noTradeRevealed) {
      if (isEarlyNoTrade) {
        ntChildren.push(
          el("p", {
            class: "warn small",
            text: "Du bist noch früh im Handelsfenster (vor 16:45 MEZ) und die Ampel ist nicht Rot. Klicke nur auf Auflösen, wenn du den Tag wirklich bewusst auslässt.",
          })
        );
      } else {
        ntChildren.push(
          el("p", {
            class: "small muted",
            text: "Nach Bestätigung werden alle Kerzen bis zum Zeit-Stop aufgedeckt, damit du ehrlich prüfen kannst, ob du richtig gewartet oder ein A+ Setup übersehen hast.",
          })
        );
      }
      ntChildren.push(
        el("div", { class: "learn-actions-row" }, [
          el("button", {
            type: "button",
            class: "btn btn-primary",
            text: "Chart bis Ende aufdecken & ehrlich bewerten",
            onClick: async () => {
              // Blind-Integritaet: Vor dem Aufdecken der Zukunfts-Kerzen monoton bis 11:40 ET vorspulen,
              // sodass canPlaceOrder (<= 11:35 ET) auch nach Reload dauerhaft gesperrt bleibt.
              replayState.revealedIndex = bars.length - 1;
              if (isBlind && progress) {
                const nextProg = {
                  ...progress,
                  updated_at: new Date().toISOString(),
                  active_blind_progress: {
                    ...(progress.active_blind_progress || {}),
                    [session.session_id]: bars.length - 1,
                  },
                };
                await saveProgress(nextProg);
              }
              replayState.noTradeRevealed = true;
              renderReplayView(container, ctx);
            },
          }),
          el("button", {
            type: "button",
            class: "btn btn-secondary",
            text: "Abbrechen, weiter steppen",
            onClick: () => {
              replayState.pendingNoTrade = false;
              renderReplayView(container, ctx);
            },
          }),
        ])
      );
    } else {
      ntChildren.push(
        el("span", { class: "small muted", text: "1. Markttag (1 Tap):" }),
        el(
          "div",
          { class: "chip-row" },
          MARKET_DAY_CHIPS.map((md) =>
            el("button", {
              type: "button",
              class: `chip small-chip ${replayState.selectedMarketDayChip === md ? "is-active" : ""}`,
              text: md,
              onClick: (ev) => {
                replayState.selectedMarketDayChip = replayState.selectedMarketDayChip === md ? null : md;
                ev.currentTarget.parentElement.querySelectorAll(".chip").forEach((c) => {
                  c.classList.toggle("is-active", c.textContent === replayState.selectedMarketDayChip);
                });
              },
            })
          )
        ),
        el("span", { class: "small muted", text: "2. Dein Zustand:" }),
        el(
          "div",
          { class: "chip-row" },
          QUICK_CHIPS.map((ch) =>
            el("button", {
              type: "button",
              class: `chip small-chip ${replayState.selectedChips.has(ch) ? "is-active" : ""}`,
              text: ch,
              onClick: (ev) => {
                if (replayState.selectedChips.has(ch)) replayState.selectedChips.delete(ch);
                else replayState.selectedChips.add(ch);
                ev.currentTarget.classList.toggle("is-active", replayState.selectedChips.has(ch));
              },
            })
          )
        ),
        noteInputNt,
        el("div", { class: "learn-actions-row" }, [
          el("button", {
            type: "button",
            class: "btn btn-pos",
            text: "Richtig gewartet (Bewusster No-Trade)",
            onClick: () => commitReplayDayLog("NO_TRADE"),
          }),
          el("button", {
            type: "button",
            class: "btn btn-secondary",
            text: "Setup übersehen (Verpasstes Setup)",
            onClick: () => commitReplayDayLog("MISSED_SETUP"),
          }),
        ])
      );
    }
    container.appendChild(el("section", { class: "card replay-notrade-card" }, ntChildren));
  }

  // Live-Coach-Assistent (streng NUR im Coach-Modus!)
  if (!isBlind && !replayState.lastResult && !replayState.pendingNoTrade && currentBar) {
    const isMr = playbookSpec.id === "mean_reversion";
    const aboveVwap = Number(currentBar.c) >= Number(currentBar.vwap);
    const strictlyAboveVwap = Number(currentBar.c) > Number(currentBar.vwap);
    const strictlyBelowVwap = Number(currentBar.c) < Number(currentBar.vwap);
    const rngH = isOrb
      ? (orbLevelsNow ? Number(orbLevelsNow.or_high) : null)
      : (session.levels.ib_high ? Number(session.levels.ib_high) : null);
    const rngL = isOrb
      ? (orbLevelsNow ? Number(orbLevelsNow.or_low) : null)
      : (session.levels.ib_low ? Number(session.levels.ib_low) : null);
    const rngTag = isOrb ? "OR" : "IB";
    const hadLongBreak =
      rngH !== null &&
      bars
        .slice(0, replayState.revealedIndex + 1)
        .some((b) => b.t >= playbookSpec.entry_start_et && Number(b.c) > rngH);
    const hadShortBreak =
      rngL !== null &&
      bars
        .slice(0, replayState.revealedIndex + 1)
        .some((b) => b.t >= playbookSpec.entry_start_et && Number(b.c) < rngL);
    const winStartDe = etClockToBerlin(session.trading_date, playbookSpec.entry_start_et);
    const winEndDe = etClockToBerlin(session.trading_date, playbookSpec.time_stop_et);

    const vwapDistPts = Math.abs(Number(currentBar.c) - Number(currentBar.vwap)).toFixed(1).replace(".", ",");
    const prevBarNow = replayState.revealedIndex > 0 ? bars[replayState.revealedIndex - 1] : null;
    const hasMrShortFakeoutNow =
      isMr &&
      rngH !== null &&
      (Number(currentBar.h) > rngH || (prevBarNow && prevBarNow.t >= "10:00" && Number(prevBarNow.c) > rngH)) &&
      Number(currentBar.c) < rngH &&
      Number(currentBar.c) < Number(currentBar.o);
    const hasMrLongFakeoutNow =
      isMr &&
      rngL !== null &&
      (Number(currentBar.l) < rngL || (prevBarNow && prevBarNow.t >= "10:00" && Number(prevBarNow.c) < rngL)) &&
      Number(currentBar.c) > rngL &&
      Number(currentBar.c) > Number(currentBar.o);

    container.appendChild(
      el("section", { class: "card coach-hint-card secondary-panel" }, [
        el("span", { class: "eyebrow", text: `Geführter Coach (${playbookSpec.short_label}) · in Blind-Prüfung deaktiviert` }),
        el("div", { class: "learn-context-chips" }, [
          isMr
            ? el("span", {
                class: `tag-chip ${strictlyAboveVwap ? "warn" : strictlyBelowVwap ? "pos" : ""}`,
                text: strictlyAboveVwap
                  ? `Kurs über VWAP (+${vwapDistPts} Pkt. · Short-Fade zum VWAP)`
                  : strictlyBelowVwap
                    ? `Kurs unter VWAP (-${vwapDistPts} Pkt. · Long-Fade zum VWAP)`
                    : "Kurs direkt am VWAP (kein Magnet-Raum)",
              })
            : el("span", {
                class: `tag-chip ${aboveVwap ? "pos" : "neg"}`,
                text: aboveVwap ? "Kurs über VWAP (Long-Zone)" : "Kurs unter VWAP (Short-Zone)",
              }),
          isMr
            ? el("span", {
                class: `tag-chip ${hasMrShortFakeoutNow || hasMrLongFakeoutNow ? "pos" : ""}`,
                text: hasMrShortFakeoutNow
                  ? "IB-Fakeout Short erkannt (Close zurück < IBH)"
                  : hasMrLongFakeoutNow
                    ? "IB-Fakeout Long erkannt (Close zurück > IBL)"
                    : "IBH/IBL & Wände (PDH/PDL/EU/Asia) auf Abweisung prüfen",
              })
            : el("span", {
                class: "tag-chip",
                text: hadLongBreak
                  ? `5m-Close über ${rngTag}H erfolgt`
                  : hadShortBreak
                    ? `5m-Close unter ${rngTag}L erfolgt`
                    : `Noch kein 5m-${rngTag}-Ausbruch`,
              }),
          is1000NewsBlockedNow
            ? el("span", {
                class: "tag-chip neg",
                text: "10:00-ET-High-News-Sperre: Erst ab 16:00 MEZ einsteigen!",
              })
            : el("span", {
                class: "tag-chip",
                text:
                  currentBar.t < playbookSpec.entry_start_et
                    ? `Noch ${winStartDe}-Uhr-Pause abwarten (+1 Kerze)`
                    : `Handelsfenster aktiv (${winStartDe} bis ${winEndDe} ${sessionWin.tz_label})`,
              }),
        ]),
      ])
    );
  }

  // Regelwerk-Bracket-Order-Drawer (inkl. CRV-Wahl 2,0:1 vs. 1,5:1)
  if (replayState.orderDirection && canPlaceOrder) {
    const isSkipBlockedInCoach =
      !isBlind &&
      ((previewOrder && previewOrder.corridorStatus === "SKIP_REQUIRED") ||
        session.traffic_light === "RED" ||
        is1000NewsBlockedNow);
    const maxStopPtsLabel = (cfg.stop_max_ticks || playbookSpec.stop_max_ticks) / 4;

    container.appendChild(
      el("section", { class: "card replay-order-card" }, [
        el("div", { class: "card-head" }, [
          el("h2", {
            text: `${replayState.orderDirection} Bracket-Order (Set-and-Forget ${replayState.targetRr}:1)`,
          }),
          el("span", {
            class: `badge ${
              previewOrder && previewOrder.corridorStatus === "OK"
                ? "badge-pos"
                : previewOrder && previewOrder.corridorStatus === "SKIP_REQUIRED"
                  ? "badge-neg"
                  : "badge-warn"
            }`,
            text: previewOrder ? `Stop ${previewOrder.stop_points}\u00A0Pkt.` : "Prüfen",
          }),
        ]),
        el("div", { class: "replay-order-grid" }, [
          el("div", {}, [
            el("span", { class: "small muted", text: "Setup & Ziel-CRV:" }),
            el("div", { class: "chip-row" }, [
              el("button", {
                type: "button",
                class: `chip ${replayState.setup === playbookSpec.primary_setup ? "is-active" : ""}`,
                text: playbookSpec.primary_setup_label,
                onClick: () => {
                  replayState.setup = playbookSpec.primary_setup;
                  renderReplayView(container, ctx);
                },
              }),
              el("button", {
                type: "button",
                class: `chip ${replayState.setup === playbookSpec.control_setup ? "is-active" : ""}`,
                text: playbookSpec.control_setup_label,
                onClick: () => {
                  replayState.setup = playbookSpec.control_setup;
                  renderReplayView(container, ctx);
                },
              }),
              el("button", {
                type: "button",
                class: `chip ${replayState.targetRr === "2.0" ? "is-active" : ""}`,
                text: "CRV 2,0:1",
                onClick: () => {
                  replayState.targetRr = "2.0";
                  renderReplayView(container, ctx);
                },
              }),
              el("button", {
                type: "button",
                class: `chip ${replayState.targetRr === "1.5" ? "is-active" : ""}`,
                text: "CRV 1,5:1",
                onClick: () => {
                  replayState.targetRr = "1.5";
                  renderReplayView(container, ctx);
                },
              }),
            ]),
          ]),
          el("div", {}, [
            el("span", { class: "small muted", text: "Struktur-Puffer (Regelwerk 3..5 Pkt.):" }),
            el("div", { class: "chip-row" }, [
              ...["3.00", "4.00", "5.00"].map((buf) =>
                el("button", {
                  type: "button",
                  class: `chip ${replayState.stopBuffer === buf ? "is-active" : ""}`,
                  text: `${buf.replace(".", ",")}\u00A0Pkt.`,
                  onClick: () => {
                    replayState.stopBuffer = buf;
                    renderReplayView(container, ctx);
                  },
                })
              ),
              el("button", {
                type: "button",
                class: `chip ${replayState.stopAnchor === "PREV_BAR" ? "is-active" : ""}`,
                text: replayState.stopAnchor === "PREV_BAR" ? "Anker: Vorherige Kerze" : "Anker: Aktuelle Kerze",
                onClick: () => {
                  replayState.stopAnchor = replayState.stopAnchor === "CURRENT_BAR" ? "PREV_BAR" : "CURRENT_BAR";
                  renderReplayView(container, ctx);
                },
              }),
            ]),
          ]),
        ]),
        previewErr
          ? el("p", { class: "neg small", text: previewErr })
          : previewOrder
            ? el("div", { class: "learn-kpi-grid" }, [
                el("div", { class: "mini-kpi" }, [
                  el("span", { class: "mini-kpi-lbl", text: "Entry (5m-Close)" }),
                  el("strong", { class: "mono", text: previewOrder.entry_price }),
                ]),
                el("div", { class: "mini-kpi" }, [
                  el("span", { class: "mini-kpi-lbl", text: "Hard-Stop (1 R)" }),
                  el("strong", {
                    class: "mono neg",
                    text: `${previewOrder.stop_price} (${fmtUsdCents(-previewOrder.risk_usd_cents)})`,
                  }),
                ]),
                el("div", { class: "mini-kpi" }, [
                  el("span", { class: "mini-kpi-lbl", text: `Take-Profit (${previewOrder.targetRr}:1)` }),
                  el("strong", { class: "mono pos", text: previewOrder.tp_price }),
                ]),
              ])
            : null,
        isSkipBlockedInCoach
          ? el("p", {
              class: "neg small",
              text: is1000NewsBlockedNow
                ? "Coach-Schutz aktiv: High-Impact-News um 10:00 ET (16:00 MEZ) verbieten ORB-Einstiege vor 10:00 ET!"
                : `Coach-Schutz aktiv: Stop > ${maxStopPtsLabel} Pkt. oder Rote Tages-Ampel bedeutet Pflicht-SKIP / No-Trade!`,
            })
          : null,
        el("div", { class: "learn-actions-row" }, [
          el("button", {
            type: "button",
            class: "btn btn-primary",
            text: isBlind
              ? "Bracket-Order verbindlich platzieren (Blind)"
              : "Bracket-Order platzieren (Set-and-Forget)",
            disabled: Boolean(previewErr) || !previewOrder || isSkipBlockedInCoach,
            onClick: async () => {
              try {
                if (isBlind) {
                  // Blind-Integritaet: Erst verbindlich verbuchen & sperren, danach Zukunfts-Kerzen aufdecken
                  const fresh = await apiFetch("/api/readiness");
                  const revs = (fresh && fresh.revisions) || {
                    trades_backtest: 0,
                    replay_coach: 0,
                    learn_progress: 0,
                  };
                  const commitRes = await apiFetch("/api/replay/commit-trade", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      playbook_id: playbookSpec.id,
                      session_id: session.session_id,
                      replay_mode: "BLIND",
                      setup: replayState.setup,
                      direction: replayState.orderDirection,
                      entry_bar_index: replayState.revealedIndex,
                      stop_buffer_points: replayState.stopBuffer,
                      stop_anchor: replayState.stopAnchor,
                      target_rr: replayState.targetRr || cfg.default_replay_rr || playbookSpec.default_rr || "2.0",
                      contracts: 1,
                      if_revision_target: revs.trades_backtest || 0,
                      if_revision_learn: revs.learn_progress || 0,
                      process_grade: "A",
                      emotion_chips: [],
                      notes: "",
                    }),
                  });
                  replayState.lastResult = commitRes.evaluation;
                  replayState.lastCommittedTradeId = commitRes.trade ? commitRes.trade.id : null;
                  replayState.lastCommittedTargetRev = commitRes.target_revision;
                  replayState.lastEntryIndex = replayState.revealedIndex;
                  replayState.orderDirection = null;
                  replayState.selectedChips = new Set();
                  replayState.selectedMarketDayChip = null;
                  replayState.noteDraft = "";
                  replayState.crosshairIdx = null;
                  await refreshReplayData();
                  toast("Blind-Trade verbindlich gebucht! Session gesperrt.", "ok");
                  renderReplayView(container, ctx);
                } else {
                  const res = evaluateReplayTrade(
                    session,
                    {
                      playbook_id: playbookSpec.id,
                      session_id: session.session_id,
                      replay_mode: replayState.mode,
                      setup: replayState.setup,
                      direction: replayState.orderDirection,
                      entry_bar_index: replayState.revealedIndex,
                      stop_buffer_points: replayState.stopBuffer,
                      stop_anchor: replayState.stopAnchor,
                      target_rr: replayState.targetRr || cfg.default_replay_rr || "2.0",
                      contracts: 1,
                    },
                    cfg
                  );
                  replayState.lastResult = res;
                  replayState.lastCommittedTradeId = null;
                  replayState.lastCommittedTargetRev = null;
                  replayState.lastEntryIndex = replayState.revealedIndex;
                  replayState.orderDirection = null;
                  replayState.crosshairIdx = null;
                  renderReplayView(container, ctx);
                }
              } catch (err) {
                toast(err.message, "err");
              }
            },
          }),
          el("button", {
            type: "button",
            class: "btn btn-secondary",
            text: "Abbrechen (SKIP)",
            onClick: () => {
              replayState.orderDirection = null;
              renderReplayView(container, ctx);
            },
          }),
        ]),
      ])
    );
  }

  // Sofort-Auswertung & 20-Sekunden-Mikro-Journal (ohne Fokus-Verlust bei Chip-Taps!)
  if (replayState.lastResult) {
    const res = replayState.lastResult;
    const isWin = res.net_pnl_usd_cents > 0;
    const noteInput = el("input", {
      type: "text",
      class: "learn-search-input",
      placeholder: "Kurze ehrliche Notiz aus dem Moment (optional) ...",
      value: replayState.noteDraft || "",
      onInput: (e) => {
        replayState.noteDraft = e.target.value;
      },
    });

    container.appendChild(
      el("section", { class: "card replay-result-card" }, [
        el("div", { class: "card-head" }, [
          el("div", {}, [
            el("span", {
              class: "eyebrow",
              text: `Auflösung · Echter Handelstag ${session.trading_date} · Exit ${etClockToBerlinWithTz(session.trading_date, res.exit_bar_time_et)}`,
            }),
            el("h2", {
              text: `${res.exit_reason}: ${fmtUsdCents(res.net_pnl_usd_cents)} (${res.net_r}\u00A0R netto${res.net_r_slip2 ? ` · ${res.net_r_slip2}\u00A0R inkl. 2T Slip.` : ""})`,
            }),
          ]),
          el("span", {
            class: `badge ${res.recommended_grade === "A" ? "badge-pos" : res.recommended_grade === "C" ? "badge-neg" : "badge-warn"}`,
            text: `Prozess-Note ${res.recommended_grade}`,
          }),
        ]),
        el("div", { class: "learn-kpi-grid" }, [
          el("div", { class: "mini-kpi" }, [
            el("span", { class: "mini-kpi-lbl", text: "1,5:1 Hypothese" }),
            el("strong", {
              class: res.hypotheses.hit_1_5r ? "pos" : "neg",
              text: res.hypotheses.hit_1_5r ? "Getroffen" : "Nicht getroffen",
            }),
          ]),
          el("div", { class: "mini-kpi" }, [
            el("span", { class: "mini-kpi-lbl", text: "2,0:1 Hypothese" }),
            el("strong", {
              class: res.hypotheses.hit_2_0r ? "pos" : "neg",
              text: res.hypotheses.hit_2_0r ? "Getroffen" : "Nicht getroffen",
            }),
          ]),
          el("div", { class: "mini-kpi" }, [
            el("span", { class: "mini-kpi-lbl", text: "BE (+1 R)" }),
            el("strong", {
              class: res.hypotheses.be_stopped_out ? "warn" : "muted",
              text: res.hypotheses.be_stopped_out ? "Auf BE ausgestoppt" : "Kein BE-Stopout",
            }),
          ]),
        ]),
        el(
          "div",
          { class: "learn-context-chips" },
          (res.diagnostics || []).map((d) =>
            el("span", {
              class: `tag-chip ${
                d.includes("VIOLATION") || d.includes("EXCEEDS") || d.includes("COUNTER") || d === "NO_VWAP_MAGNET"
                  ? "neg"
                  : d.includes("OK") || d.includes("CONFIRMED") || d.includes("CORRIDOR") || d.includes("ALIGNED")
                    ? "pos"
                    : "warn"
              }`,
              text: DIAG_LABELS[d] || d,
            })
          )
        ),
        res.nearest_obstacle
          ? el("p", {
              class: "small muted tabular",
              text: `Nächstes Hindernis in Trade-Richtung: ${res.nearest_obstacle.label} (${res.nearest_obstacle.distance_points}\u00A0Pkt. = ${res.nearest_obstacle.distance_r}\u00A0R).`,
            })
          : null,
        el("span", { class: "small muted", text: "20-Sekunden-Mikro-Journal · 1. Markttag (1 Tap):" }),
        el(
          "div",
          { class: "chip-row" },
          MARKET_DAY_CHIPS.map((md) =>
            el("button", {
              type: "button",
              class: `chip small-chip ${replayState.selectedMarketDayChip === md ? "is-active" : ""}`,
              text: md,
              onClick: (ev) => {
                replayState.selectedMarketDayChip = replayState.selectedMarketDayChip === md ? null : md;
                ev.currentTarget.parentElement.querySelectorAll(".chip").forEach((c) => {
                  c.classList.toggle("is-active", c.textContent === replayState.selectedMarketDayChip);
                });
              },
            })
          )
        ),
        el("span", { class: "small muted", text: "2. Dein Zustand im Moment:" }),
        el(
          "div",
          { class: "chip-row" },
          QUICK_CHIPS.map((ch) =>
            el("button", {
              type: "button",
              class: `chip small-chip ${replayState.selectedChips.has(ch) ? "is-active" : ""}`,
              text: ch,
              onClick: (ev) => {
                if (replayState.selectedChips.has(ch)) replayState.selectedChips.delete(ch);
                else replayState.selectedChips.add(ch);
                ev.currentTarget.classList.toggle("is-active", replayState.selectedChips.has(ch));
              },
            })
          )
        ),
        noteInput,
        el("div", { class: "learn-actions-row" }, [
          el("button", {
            type: "button",
            class: `btn ${isWin ? "btn-pos" : "btn-primary"}`,
            text: isBlind
              ? "Mikro-Journal sichern & nächste Session"
              : "Im Coach-Log speichern & weiter üben",
            onClick: async () => {
              try {
                if (isBlind) {
                  const chips = Array.from(replayState.selectedChips);
                  const noteText = (replayState.noteDraft || "").trim();
                  const marketChip = replayState.selectedMarketDayChip || null;
                  if (replayState.lastCommittedTradeId && (chips.length > 0 || noteText || marketChip)) {
                    const fresh = await apiFetch("/api/readiness");
                    const btRev =
                      (fresh && fresh.revisions && fresh.revisions.trades_backtest) ??
                      replayState.lastCommittedTargetRev ??
                      0;
                    await apiFetch(`/api/trades/${encodeURIComponent(replayState.lastCommittedTradeId)}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        mode: "BACKTEST",
                        if_revision: btRev,
                        emotion_chips: chips,
                        market_day_chip: marketChip,
                        notes: noteText,
                      }),
                    });
                    toast("Mikro-Journal gespeichert! Weiter zur nächsten Blind-Session.", "ok");
                  }
                  replayState.lastResult = null;
                  replayState.lastCommittedTradeId = null;
                  replayState.lastCommittedTargetRev = null;
                  replayState.noteDraft = "";
                  replayState.selectedChips = new Set();
                  replayState.selectedMarketDayChip = null;
                  replayState.sessionId = null;
                  replayState.crosshairIdx = null;
                  await refreshReplayData();
                  renderReplayView(container, ctx);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  return;
                }
                const fresh = await apiFetch("/api/readiness");
                const revs = (fresh && fresh.revisions) || {
                  trades_backtest: 0,
                  replay_coach: 0,
                  learn_progress: 0,
                };
                await apiFetch("/api/replay/commit-trade", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    playbook_id: playbookSpec.id,
                    session_id: session.session_id,
                    replay_mode: replayState.mode,
                    setup: res.setup,
                    direction: res.direction,
                    entry_bar_index: replayState.lastEntryIndex,
                    stop_buffer_points: replayState.stopBuffer,
                    stop_anchor: replayState.stopAnchor,
                    target_rr: res.target_rr,
                    contracts: res.contracts,
                    if_revision_target: revs.replay_coach || 0,
                    if_revision_learn: revs.learn_progress || 0,
                    process_grade: res.recommended_grade,
                    emotion_chips: Array.from(replayState.selectedChips),
                    market_day_chip: replayState.selectedMarketDayChip || null,
                    notes: replayState.noteDraft || "",
                  }),
                });
                toast("Coach-Übung gespeichert (getrennt vom Phase-2-Gate).", "ok");
                replayState.lastResult = null;
                replayState.noteDraft = "";
                replayState.selectedChips = new Set();
                replayState.selectedMarketDayChip = null;
                replayState.crosshairIdx = null;
                await refreshReplayData();
                renderReplayView(container, ctx);
                window.scrollTo({ top: 0, behavior: "smooth" });
              } catch (err) {
                toast(`Speichern fehlgeschlagen: ${err.message}`, "err");
              }
            },
          }),
        ]),
      ])
    );
  }
}

function renderReadinessSection(container, ctx, readiness) {
  const { el } = ctx;
  if (!readiness) {
    container.appendChild(el("section", { class: "card" }, [el("p", { text: "Readiness-Daten werden geladen ..." })]));
    return;
  }

  const gateLabels = {
    theory_drills: "Gate 1 · Theorie & SM-2 Drills",
    blind_sample: "Gate 2 · Blind-Stichprobe (>= 50)",
    net_edge_stress: "Gate 3 · Netto-Kante & 2x-Stress",
    stats_oos: "Gate 4 · t-Statistik, OOS & Regime",
    discipline: "Gate 5 · Prozess-Disziplin (>= 90 %)",
    hypothesis_clarity: "Gate 6 · Hypothesen-Klarheit",
  };

  container.appendChild(
    el("section", { class: "card" }, [
      el("div", { class: "card-head" }, [
        el("div", {}, [
          el("span", { class: "eyebrow", text: "Objektives Aufstiegs-Urteil (nur Blind-Prüfung zählt)" }),
          el("h2", {
            text: readiness.overall_ready
              ? "BEREIT FÜR PHASE 2 (LIVE-SIM)"
              : `Noch im Training (${readiness.passed_gates} von ${readiness.total_gates} Gates erfüllt)`,
          }),
        ]),
        el("span", {
          class: `badge ${readiness.overall_ready ? "badge-pos" : "badge-warn"} tabular`,
          text: `${readiness.blind_trade_count} Blind · ${readiness.blind_no_trade_count} No-Trade · ${readiness.coach_trade_count} Coach`,
        }),
      ]),
      el(
        "div",
        { class: "readiness-gate-grid" },
        Object.entries(gateLabels).map(([key, title]) => {
          const g = readiness.gates[key];
          return el("article", { class: `readiness-gate-card ${g.passed ? "is-pass" : "is-open"}` }, [
            el("div", { class: "learn-mod-top" }, [
              el("strong", { text: title }),
              el("span", {
                class: `badge ${g.passed ? "badge-pos" : "badge-neutral"}`,
                text: g.passed ? "ERFÜLLT" : "OFFEN",
              }),
            ]),
            el("p", { class: "small muted", text: `Ziel: ${g.target}` }),
            el("p", { class: "small", text: g.reason }),
            g.warning ? el("p", { class: "small warn", text: `Hinweis: ${g.warning}` }) : null,
          ]);
        })
      ),
    ])
  );
}

function renderSyncSection(container, ctx, readiness) {
  const { el, apiFetch, refreshReplayData, toast } = ctx;
  const isStandalone = isStandalonePwa();

  const fileInput = el("input", {
    type: "file",
    accept: ".json,application/json",
    class: "sr-only",
    onChange: async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const raw = await file.text();
        const parsed = JSON.parse(raw);
        if (isStandalone) {
          const impRes = await importBackupIntoStandalone(parsed);
          toast(`Backup verlustfrei im Handy-Speicher wiederhergestellt (${impRes.playbookId})!`, "ok");
        } else {
          const targetPb = parsed.playbook_id || ctx.playbookId || DEFAULT_PLAYBOOK_ID;
          const fresh = await apiFetch("/api/readiness", { playbookId: targetPb });
          const revs = (fresh && fresh.revisions) || {
            trades_backtest: 0,
            replay_coach: 0,
            journal: 0,
            learn_progress: 0,
            briefings: 0,
          };
          const res = await apiFetch("/api/mobile-sync/import", {
            method: "POST",
            playbookId: targetPb,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              playbook_id: targetPb,
              exported_at: parsed.exported_at || new Date().toISOString(),
              if_revisions: revs,
              blind_trades: parsed.blind_trades || [],
              coach_trades: parsed.coach_trades || [],
              day_logs: parsed.day_logs || [],
              learn_progress: parsed.learn_progress || null,
              briefing_reviews: parsed.briefing_reviews || [],
            }),
          });
          toast(
            `PC-Sync (${targetPb}) erfolgreich: +${res.imported_blind_trades} Blind-Trades, +${res.imported_coach_trades} Coach, +${res.imported_day_logs} Logs, +${res.imported_briefing_reviews || 0} Briefing-Checks.`,
            "ok"
          );
        }
        await refreshReplayData();
        renderReplayView(container, ctx);
      } catch (err) {
        toast(`Import fehlgeschlagen: ${err.message}`, "err");
      } finally {
        e.target.value = "";
      }
    },
  });

  container.appendChild(
    el("section", { class: "card" }, [
      el("div", { class: "card-head" }, [
        el("div", {}, [
          el("span", { class: "eyebrow", text: "Datensicherheit & PC-Transfer (Zero-PII auf GitHub)" }),
          el("h2", { text: "1-Klick Backup & Heim-PC Sync" }),
        ]),
        el("span", {
          class: "badge badge-neutral",
          text: isStandalone ? "Offline-Speicher (IndexedDB)" : "Lokaler Server aktiv",
        }),
      ]),
      el("p", {
        class: "muted",
        text: isStandalone
          ? "Alle deine Fortschritte, Drills, Blind-Trades und Notizen liegen ausschließlich lokal auf deinem Handy. Speichere regelmäßig ein Backup in Google Drive und importiere es zu Hause mit einem Klick in Edge."
          : "Importiere hier dein Handy-Sync-JSON aus Google Drive. Alle Blind-Trades, Coach-Übungen, No-Trades und SM-2-Drills werden idempotent, dedupliziert und mit 409-Schutz in deine lokalen Edge-Stores übernommen.",
      }),
      el("div", { class: "learn-actions-row" }, [
        isStandalone
          ? el("button", {
              type: "button",
              class: "btn btn-primary",
              text: "Sync-Backup herunterladen / teilen (.json)",
              onClick: async () => {
                try {
                  const syncPb = ctx.playbookId || DEFAULT_PLAYBOOK_ID;
                  const bundle = await buildMobileSyncExportBundle(syncPb);
                  const jsonStr = JSON.stringify(bundle, null, 2);
                  const filename = `edge_mobile_sync_${syncPb}_${new Date().toISOString().slice(0, 10)}.json`;
                  const blob = new Blob([jsonStr], { type: "application/json" });
                  if (navigator.share && navigator.canShare) {
                    const shareFile = new File([blob], filename, { type: "application/json" });
                    if (navigator.canShare({ files: [shareFile] })) {
                      await navigator.share({
                        title: "Edge Mobile Sync Backup",
                        files: [shareFile],
                      });
                      toast("Sync-Backup geteilt!", "ok");
                      return;
                    }
                  }
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = filename;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                  toast(`Backup '${filename}' heruntergeladen.`, "ok");
                } catch (err) {
                  toast(`Export abgebrochen: ${err.message}`, "err");
                }
              },
            })
          : null,
        el("button", {
          type: "button",
          class: isStandalone ? "btn btn-secondary" : "btn btn-primary",
          text: isStandalone ? "Backup wiederherstellen (.json)" : "Handy-Sync-JSON in Edge importieren",
          onClick: () => fileInput.click(),
        }),
        fileInput,
      ]),
      readiness
        ? el("p", {
            class: "small muted tabular",
            text: `Aktueller Stand: ${readiness.blind_trade_count} Blind-Trades · ${readiness.blind_no_trade_count} No-Trades · ${readiness.coach_trade_count} Coach-Übungen · ${readiness.passed_gates}/6 Gates erfüllt.`,
          })
        : null,
    ])
  );
}
