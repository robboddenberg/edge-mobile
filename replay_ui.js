/* Edge (MNQ): Mobile-First Replay-Trainer (Touch-Canvas 15m/5m), 6-Gate-Readiness & 1-Klick-Sync (0 innerHTML) */

import {
  add5MinHHMM,
  aggregateBars15m,
  evaluateReplayTrade,
  previewReplayOrder,
  priceToTicks,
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
  STOP_IN_CORRIDOR: "Stop im Korridor (12..25 Pkt.)",
  STOP_EXCEEDS_MAX: "Stop > 25 Pkt. (Pflicht-SKIP, Note C)",
  STOP_TOO_TIGHT: "Stop < 12 Pkt. (zu eng)",
  RED_DAY_VIOLATION: "Trade an Roter Ampel (Note C)",
  FREE_SPACE_OK: "Freiraum >= 1,5 R OK",
  OBSTACLE_TOO_CLOSE: "Hindernis < 1,5 R entfernt",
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

function findIbEndIndex(bars) {
  const idx = (bars || []).findIndex((b) => b.t === "09:55");
  return idx >= 0 ? idx : Math.min(5, Math.max(0, (bars || []).length - 1));
}

/**
 * Zeichnet einen ruhigen, gestochen scharfen HiDPI-Canvas-Chart (15m Live-Aggregation oder 5m).
 */
function drawReplayChart(canvas, session, revealedCount, uiState, previewOrder, activeResult) {
  if (!canvas || !session) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.max(300, canvas.clientWidth || 340);
  const cssH = canvas.clientHeight || 270;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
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

  const revealed5m = (session.bars_5m || []).slice(0, Math.max(1, revealedCount));
  let bars = revealed5m;
  if (uiState.timeframe === "15m") {
    bars = aggregateBars15m(revealed5m).bars15m;
  }
  // Zeige maximal die letzten 36 Kerzen fuer gute Daumen-Lesbarkeit am Handy
  const visible = bars.slice(-36);
  if (!visible.length) return;

  const padL = 10;
  const padR = 58;
  const padT = 14;
  const padB = 22;
  const plotW = cssW - padL - padR;
  const plotH = cssH - padT - padB;
  const usedLabelYs = [];

  const prices = [];
  for (const b of visible) {
    prices.push(Number(b.h), Number(b.l));
    if (uiState.overlays.vwap && b.vwap != null) prices.push(Number(b.vwap));
  }
  const lvls = session.levels || {};
  if (uiState.overlays.ib && lvls.ib_high != null && lvls.ib_low != null) {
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

  const yOf = (p) => padT + ((maxP - p) / (maxP - minP)) * plotH;
  const stepX = plotW / Math.max(visible.length, 8);
  const candleW = Math.max(3, Math.min(12, stepX * 0.64));

  // Horizontales Gitter (sanft gestrichelt) & Preis-Achse rechts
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

  // Initial Balance Box (09:30 bis 10:00 ET)
  if (uiState.overlays.ib && lvls.ib_high != null && lvls.ib_low != null) {
    const yH = yOf(Number(lvls.ib_high));
    const yL = yOf(Number(lvls.ib_low));
    ctx.fillStyle = ibFillCol;
    ctx.fillRect(padL, yH, plotW, Math.max(1, yL - yH));
    drawHLine(ctx, yH, padL, cssW - padR, accCol, "IBH", [4, 3], usedLabelYs, padT, cssH - padB);
    drawHLine(ctx, yL, padL, cssW - padR, accCol, "IBL", [4, 3], usedLabelYs, padT, cssH - padB);
  }

  // Optionale Key-Levels (nur wenn im sichtbaren Preisfenster)
  const drawOptionalLevel = (val, col, lbl, dash) => {
    if (val == null) return;
    const num = Number(val);
    if (num < minP || num > maxP) return;
    drawHLine(ctx, yOf(num), padL, cssW - padR, col, lbl, dash, usedLabelYs, padT, cssH - padB);
  };
  if (uiState.overlays.eu) {
    drawOptionalLevel(lvls.eu_high, warnCol, "EUH", [2, 3]);
    drawOptionalLevel(lvls.eu_low, warnCol, "EUL", [2, 3]);
  }
  if (uiState.overlays.asia) {
    drawOptionalLevel(lvls.asia_high, asiaCol, "AsiaH", [2, 4]);
    drawOptionalLevel(lvls.asia_low, asiaCol, "AsiaL", [2, 4]);
  }
  if (uiState.overlays.pdhl) {
    drawOptionalLevel(lvls.pdh, pdhlCol, "PDH", [6, 3]);
    drawOptionalLevel(lvls.pdl, pdhlCol, "PDL", [6, 3]);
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

  // Kerzen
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

    // Zeit-Beschriftungen unten alle ~6 Kerzen (stets in deutscher Europa-Uhrzeit, Rand-Labels innen ausgerichtet)
    if (i === 0 || i === visible.length - 1 || i % 6 === 0) {
      const timeLabelDe = etClockToBerlin(session.trading_date, b.t);
      ctx.fillStyle = txtCol;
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

  // Aktueller Schlusskurs-Marker rechts auf der Preis-Achse
  const lastBar = visible[visible.length - 1];
  if (lastBar) {
    const lastClose = Number(lastBar.c);
    const lastBull = lastClose >= Number(lastBar.o);
    const lastY = Math.max(padT + 8, Math.min(cssH - padB - 8, yOf(lastClose)));
    const tagH = 16;
    const tagW = padR - 4;
    ctx.fillStyle = lastBull ? posCol : negCol;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(cssW - padR + 2, lastY - tagH / 2, tagW, tagH, 4);
    } else {
      ctx.rect(cssW - padR + 2, lastY - tagH / 2, tagW, tagH);
    }
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 9.5px ui-monospace, Menlo, Consolas, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(lastClose.toFixed(0), cssW - 5, lastY + 0.5);
  }

  // Order-Vorschau oder Ergebnis-Linien (Entry, SL, TP)
  const orderLines = activeResult || previewOrder;
  if (orderLines) {
    drawHLine(ctx, yOf(Number(orderLines.entry_price)), padL, cssW - padR, accCol, "Entry", [], usedLabelYs, padT, cssH - padB);
    drawHLine(ctx, yOf(Number(orderLines.stop_price)), padL, cssW - padR, negCol, "SL", [3, 3], usedLabelYs, padT, cssH - padB);
    drawHLine(ctx, yOf(Number(orderLines.tp_price)), padL, cssW - padR, posCol, "TP", [3, 3], usedLabelYs, padT, cssH - padB);
  }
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
  let labelY = Math.max((minY || 12) + 10, y - 2);
  if (Array.isArray(usedLabelYs)) {
    const minGap = 11;
    let tries = 0;
    while (usedLabelYs.some((uy) => Math.abs(uy - labelY) < minGap) && tries < 8) {
      labelY += minGap;
      tries += 1;
    }
    if (maxY && labelY > maxY - 2) {
      labelY = Math.max((minY || 12) + 10, y - 2 - minGap);
    }
    usedLabelYs.push(labelY);
  }
  ctx.fillText(label, x1 + 3, labelY);
  ctx.restore();
}

export function renderReplayView(container, ctx) {
  const { el, clearNode, replayState, getPack, getConfig, getProgress, saveProgress, getReadiness, refreshReplayData, apiFetch, toast } = ctx;
  clearNode(container);

  const pack = getPack();
  const sessions = (pack && pack.sessions) || [];
  const progress = getProgress();
  const readiness = getReadiness();
  const cfg = getConfig() || {};
  const completedBlind = new Set((progress && progress.completed_blind_sessions) || []);

  // Kopf & 3 Sub-Tabs
  const hero = el("section", { class: "card learn-hero-card" }, [
    el("div", { class: "card-head replay-mobile-hide" }, [
      el("div", {}, [
        el("span", {
          class: "eyebrow",
          text: isStandalonePwa()
            ? `Handy-Offline-PWA · ${sessions.length} echte NQ=F Handelstage`
            : `Lokaler Server · ${sessions.length} echte NQ=F Handelstage`,
        }),
        el("h1", { id: "nav-replay-title", text: "Replay-Trainer & Readiness" }),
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

  // Aktive Session auswaehlen (im Blind-Modus automatisch erste ungespielte)
  let session = sessions.find((s) => s.session_id === replayState.sessionId);
  if (!session || (replayState.mode === "BLIND" && completedBlind.has(session.session_id) && !replayState.lastResult)) {
    const nextOpen = sessions.find((s) => !completedBlind.has(s.session_id)) || sessions[0];
    session = nextOpen;
    replayState.sessionId = session.session_id;
    replayState.orderDirection = null;
    replayState.lastResult = null;
    const savedIdx =
      replayState.mode === "BLIND" &&
      progress &&
      progress.active_blind_progress &&
      progress.active_blind_progress[session.session_id];
    const ibEnd = findIbEndIndex(session.bars_5m);
    replayState.revealedIndex =
      typeof savedIdx === "number" && savedIdx >= ibEnd ? savedIdx : ibEnd;
  }

  const bars = session.bars_5m || [];
  const ibEndIdx = findIbEndIndex(bars);
  if (replayState.revealedIndex < ibEndIdx) replayState.revealedIndex = ibEndIdx;
  if (replayState.revealedIndex >= bars.length) replayState.revealedIndex = bars.length - 1;

  const isBlind = replayState.mode === "BLIND";
  const isLocked = isBlind && completedBlind.has(session.session_id);
  const sessionWin = getBerlinSessionWindows(session.trading_date);
  const currentBar = bars[replayState.revealedIndex];
  const currentCloseEt = currentBar ? add5MinHHMM(currentBar.t) : "10:00";
  const currentCloseDe = etClockToBerlinWithTz(session.trading_date, currentCloseEt);
  const canPlaceOrder =
    !isLocked && !replayState.lastResult && currentBar && currentBar.t >= "10:00" && currentBar.t <= "11:35";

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
            const nextOpen = sessions.find((s) => !completedBlind.has(s.session_id)) || sessions[0];
            replayState.sessionId = nextOpen.session_id;
            const savedIdx =
              progress &&
              progress.active_blind_progress &&
              progress.active_blind_progress[nextOpen.session_id];
            const ibIdx = findIbEndIndex(nextOpen.bars_5m);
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
              "aria-label": "Historischen Handelstag wählen",
              onChange: (e) => {
                replayState.sessionId = e.target.value;
                const chosen = sessions.find((s) => s.session_id === replayState.sessionId) || sessions[0];
                replayState.revealedIndex = findIbEndIndex(chosen.bars_5m);
                replayState.orderDirection = null;
                replayState.lastResult = null;
                renderReplayView(container, ctx);
              },
            },
            sessions.map((s) =>
              el("option", {
                value: s.session_id,
                selected: s.session_id === session.session_id,
                text: `${s.trading_date} (${s.traffic_light})`,
              })
            )
          )
        : el("span", {
            class: "badge badge-accent tabular",
            text: `${session.blind_label} · ${completedBlind.size}/${sessions.length} gelöst`,
          }),
    ]),
    // Pre-Market-Kontext-Streifen
    el("div", { class: "replay-meta-strip" }, [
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
        text: `IB: ${session.levels.ib_size_points || "?"}\u00A0Pkt.`,
      }),
      session.atr_consumed_pct
        ? el("span", { class: "tag-chip tabular", text: `ATR: ${session.atr_consumed_pct}\u00A0%` })
        : null,
      session.atr5m_at_open_points
        ? el("span", { class: "tag-chip tabular", text: `5m-ATR: ${session.atr5m_at_open_points}` })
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
          direction: replayState.orderDirection,
          entry_bar_index: replayState.revealedIndex,
          stop_buffer_points: replayState.stopBuffer,
          stop_anchor: replayState.stopAnchor,
          target_rr: cfg.default_replay_rr || "2.0",
          contracts: 1,
        },
        cfg
      );
    } catch (err) {
      previewErr = err.message;
    }
  }

  // Chart-Karte mit 15m/5m-Toggle & Fokus-Filter
  const aggInfo = aggregateBars15m(bars.slice(0, replayState.revealedIndex + 1));
  const chartCanvas = el("canvas", {
    class: "replay-canvas",
    "aria-label": "Historischer MNQ Kerzenchart",
  });

  const overlayDefs = [
    ["vwap", "VWAP"],
    ["ib", "IB"],
    ["eu", "EU"],
    ["asia", "Asia"],
    ["pdhl", "PDH/PDL"],
  ];

  if (typeof replayState.showOverlays !== "boolean") {
    replayState.showOverlays = window.innerWidth > 640;
  }
  const activeOverlayCount = overlayDefs.filter(([key]) => Boolean(replayState.overlays[key])).length;

  const chartCard = el("section", { class: "card replay-chart-card" }, [
    el("div", { class: "replay-chart-toolbar" }, [
      el("div", { class: "segmented compact" }, [
        el("button", {
          type: "button",
          class: `seg-btn ${replayState.timeframe === "15m" ? "is-active" : ""}`,
          text:
            replayState.timeframe === "15m" && aggInfo.partialCount < 3
              ? `15m (${aggInfo.partialCount}/3)`
              : "15m Struktur",
          onClick: () => {
            replayState.timeframe = "15m";
            renderReplayView(container, ctx);
          },
        }),
        el("button", {
          type: "button",
          class: `seg-btn ${replayState.timeframe === "5m" ? "is-active" : ""}`,
          text: "5m Einstieg",
          onClick: () => {
            replayState.timeframe = "5m";
            renderReplayView(container, ctx);
          },
        }),
      ]),
      el("div", { class: "replay-toolbar-right" }, [
        el("span", {
          class: "mono small replay-clock-badge",
          text: `${currentCloseDe}${sessionWin.is_dst_mismatch ? " · DST -1 Std." : ""} · ${currentBar ? currentBar.c : ""}`,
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
              onClick: () => {
                replayState.overlays[key] = !replayState.overlays[key];
                renderReplayView(container, ctx);
              },
            })
          )
        )
      : null,
    el("div", { class: "replay-canvas-wrap" }, [chartCanvas]),
  ]);

  // Daumen-Aktionsleiste direkt unter dem Chart
  const atEnd = replayState.revealedIndex >= bars.length - 1;
  const controlsRow = el("div", { class: "replay-thumb-bar" }, [
    el("button", {
      type: "button",
      class: "btn btn-primary thumb-btn",
      text: atEnd ? `${sessionWin.time_stop} ${sessionWin.tz_label} erreicht` : "+1 Kerze (5m)",
      disabled: atEnd || Boolean(replayState.lastResult) || isLocked,
      onClick: async () => {
        if (replayState.revealedIndex < bars.length - 1) {
          replayState.revealedIndex += 1;
          replayState.orderDirection = null;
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
        renderReplayView(container, ctx);
      },
    }),
    el("button", {
      type: "button",
      class: `btn ${replayState.orderDirection === "SHORT" ? "btn-danger" : "btn-secondary thumb-short"} thumb-btn`,
      text: "Short",
      disabled: !canPlaceOrder,
      onClick: () => {
        replayState.orderDirection = replayState.orderDirection === "SHORT" ? null : "SHORT";
        renderReplayView(container, ctx);
      },
    }),
    el("button", {
      type: "button",
      class: "btn btn-secondary thumb-btn",
      text: "No-Trade",
      disabled: Boolean(replayState.lastResult) || isLocked,
      onClick: async () => {
        try {
          const revs = (readiness && readiness.revisions) || { journal: 0, learn_progress: 0 };
          await apiFetch("/api/replay/commit-daylog", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              session_id: session.session_id,
              replay_mode: replayState.mode,
              entry_type: "NO_TRADE",
              if_revision_journal: revs.journal || 0,
              if_revision_learn: revs.learn_progress || 0,
              emotion_chips: Array.from(replayState.selectedChips),
              notes: replayState.noteDraft || "Bewusster No-Trade im Replay.",
            }),
          });
          toast("Bewusster No-Trade als Disziplin-Sieg gespeichert (+1 Streak)!", "ok");
          replayState.noteDraft = "";
          replayState.orderDirection = null;
          replayState.sessionId = null;
          await refreshReplayData();
          renderReplayView(container, ctx);
        } catch (err) {
          toast(`No-Trade fehlgeschlagen: ${err.message}`, "err");
        }
      },
    }),
  ]);
  chartCard.appendChild(controlsRow);
  container.appendChild(chartCard);

  // Zeichne Canvas nach Layout-Pass
  requestAnimationFrame(() => {
    const showIdx = replayState.lastResult ? bars.length : replayState.revealedIndex + 1;
    drawReplayChart(chartCanvas, session, showIdx, replayState, previewOrder, replayState.lastResult);
  });

  // Live-Coach-Assistent (streng NUR im Coach-Modus!)
  if (!isBlind && !replayState.lastResult && currentBar) {
    const aboveVwap = Number(currentBar.c) >= Number(currentBar.vwap);
    const ibH = session.levels.ib_high ? Number(session.levels.ib_high) : null;
    const ibL = session.levels.ib_low ? Number(session.levels.ib_low) : null;
    const hadLongBreak =
      ibH !== null &&
      bars.slice(0, replayState.revealedIndex + 1).some((b) => b.t >= "10:00" && Number(b.c) > ibH);
    const hadShortBreak =
      ibL !== null &&
      bars.slice(0, replayState.revealedIndex + 1).some((b) => b.t >= "10:00" && Number(b.c) < ibL);

    container.appendChild(
      el("section", { class: "card coach-hint-card" }, [
        el("span", { class: "eyebrow", text: "Geführter Coach · Live-Check (in Blind-Prüfung deaktiviert)" }),
        el("div", { class: "learn-context-chips" }, [
          el("span", {
            class: `tag-chip ${aboveVwap ? "pos" : "neg"}`,
            text: aboveVwap ? "Kurs über VWAP (Long-Zone)" : "Kurs unter VWAP (Short-Zone)",
          }),
          el("span", {
            class: "tag-chip",
            text: hadLongBreak
              ? "5m-Close über IBH erfolgt"
              : hadShortBreak
                ? "5m-Close unter IBL erfolgt"
                : "Noch kein 5m-IB-Ausbruch",
          }),
          el("span", {
            class: "tag-chip",
            text:
              currentBar.t < "10:00"
                ? `Noch ${sessionWin.ib_end}-Uhr-Pause abwarten (+1 Kerze)`
                : `Handelsfenster aktiv (${sessionWin.entry_start} bis ${sessionWin.time_stop} ${sessionWin.tz_label})`,
          }),
        ]),
      ])
    );
  }

  // Regelwerk-Bracket-Order-Drawer
  if (replayState.orderDirection && canPlaceOrder) {
    const isSkipBlockedInCoach =
      !isBlind &&
      ((previewOrder && previewOrder.corridorStatus === "SKIP_REQUIRED") || session.traffic_light === "RED");

    container.appendChild(
      el("section", { class: "card replay-order-card" }, [
        el("div", { class: "card-head" }, [
          el("h2", {
            text: `${replayState.orderDirection} Bracket-Order (Set-and-Forget ${cfg.default_replay_rr || "2.0"}:1)`,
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
            el("span", { class: "small muted", text: "Setup:" }),
            el("div", { class: "chip-row" }, [
              el("button", {
                type: "button",
                class: `chip ${replayState.setup === "IB_RETEST_B" ? "is-active" : ""}`,
                text: "Variante B (IB)",
                onClick: () => {
                  replayState.setup = "IB_RETEST_B";
                  renderReplayView(container, ctx);
                },
              }),
              el("button", {
                type: "button",
                class: `chip ${replayState.setup === "VWAP_PULLBACK_A" ? "is-active" : ""}`,
                text: "Variante A (VWAP)",
                onClick: () => {
                  replayState.setup = "VWAP_PULLBACK_A";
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
              text: "Coach-Schutz aktiv: Stop > 25 Pkt. oder Rote Tages-Ampel bedeutet Pflicht-SKIP / No-Trade!",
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
                      session_id: session.session_id,
                      replay_mode: "BLIND",
                      setup: replayState.setup,
                      direction: replayState.orderDirection,
                      entry_bar_index: replayState.revealedIndex,
                      stop_buffer_points: replayState.stopBuffer,
                      stop_anchor: replayState.stopAnchor,
                      target_rr: cfg.default_replay_rr || "2.0",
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
                  await refreshReplayData();
                  toast("Blind-Trade verbindlich gebucht! Session gesperrt.", "ok");
                  renderReplayView(container, ctx);
                } else {
                  const res = evaluateReplayTrade(
                    session,
                    {
                      session_id: session.session_id,
                      replay_mode: replayState.mode,
                      setup: replayState.setup,
                      direction: replayState.orderDirection,
                      entry_bar_index: replayState.revealedIndex,
                      stop_buffer_points: replayState.stopBuffer,
                      stop_anchor: replayState.stopAnchor,
                      target_rr: cfg.default_replay_rr || "2.0",
                      contracts: 1,
                    },
                    cfg
                  );
                  replayState.lastResult = res;
                  replayState.lastCommittedTradeId = null;
                  replayState.lastCommittedTargetRev = null;
                  replayState.lastEntryIndex = replayState.revealedIndex;
                  replayState.orderDirection = null;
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

  // Sofort-Auswertung & 10-Sekunden-Abschluss nach simuliertem Trade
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
              text: `${res.exit_reason}: ${fmtUsdCents(res.net_pnl_usd_cents)} (${res.net_r}\u00A0R netto)`,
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
                d.includes("VIOLATION") || d.includes("EXCEEDS") || d.includes("COUNTER")
                  ? "neg"
                  : d.includes("OK") || d.includes("CONFIRMED") || d.includes("CORRIDOR") || d.includes("ALIGNED")
                    ? "pos"
                    : "warn"
              }`,
              text: DIAG_LABELS[d] || d,
            })
          )
        ),
        el("span", { class: "small muted", text: "20-Sekunden-Mikro-Journal · 1. Markttag (1 Tap):" }),
        el(
          "div",
          { class: "chip-row" },
          MARKET_DAY_CHIPS.map((md) =>
            el("button", {
              type: "button",
              class: `chip small-chip ${replayState.selectedMarketDayChip === md ? "is-active" : ""}`,
              text: md,
              onClick: () => {
                replayState.selectedMarketDayChip = replayState.selectedMarketDayChip === md ? null : md;
                renderReplayView(container, ctx);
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
              onClick: () => {
                if (replayState.selectedChips.has(ch)) replayState.selectedChips.delete(ch);
                else replayState.selectedChips.add(ch);
                renderReplayView(container, ctx);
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
                  await refreshReplayData();
                  renderReplayView(container, ctx);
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
                await refreshReplayData();
                renderReplayView(container, ctx);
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

  const fileInput = el("input", {
    type: "file",
    accept: ".json,application/json",
    class: "sr-only",
    onChange: async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        toast("Import fehlgeschlagen: JSON-Datei überschreitet das 5-MB-Limit.", "err");
        e.target.value = "";
        return;
      }
      try {
        const text = await file.text();
        const bundle = JSON.parse(text);
        if (isStandalonePwa()) {
          const res = await importBackupIntoStandalone(bundle);
          toast(
            `Backup eingelesen: +${res.addedBlind} Blind-Trades, +${res.addedCoach} Coach-Übungen, +${res.addedLogs} Journal-Einträge.`,
            "ok"
          );
        } else {
          const fresh = await apiFetch("/api/readiness");
          const resp = await apiFetch("/api/mobile-sync/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              schema_version: 1,
              exported_at: bundle.exported_at || new Date().toISOString(),
              if_revisions: fresh.revisions,
              blind_trades: bundle.blind_trades || [],
              coach_trades: bundle.coach_trades || [],
              day_logs: bundle.day_logs || [],
              briefing_reviews: bundle.briefing_reviews || [],
              learn_progress: bundle.learn_progress || null,
            }),
          });
          toast(
            `PC-Sync fertig: +${resp.imported_blind_trades} Blind-Trades, +${resp.imported_day_logs} Logs, +${resp.imported_briefing_reviews || 0} Briefing-Reviews, ${resp.merged_cards} SM-2-Karten gemerged!`,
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
      el("span", { class: "eyebrow", text: "100 % privat · Kein Cloud-Konto nötig" }),
      el("h2", { text: "1-Klick Backup & PC-Sync (JSON)" }),
      el("p", {
        class: "muted small",
        text: isStandalonePwa()
          ? "Alle deine Handy-Trades, Journal-Einträge und SM-2-Drills liegen doppelt gesichert in IndexedDB + localStorage. Exportiere sie regelmäßig als JSON (z. B. direkt in deinen Google-Drive-Ordner) und importiere die Datei am PC in dein lokales Edge."
          : "Importiere hier deinen Handy-Export (edge_mobile_sync_*.json) verlustfrei und dedupliziert in deinen lokalen Stufenplan-Tresor.",
      }),
      el("div", { class: "learn-actions-row" }, [
        el("button", {
          type: "button",
          class: "btn btn-primary",
          text: "1-Klick Backup exportieren (JSON)",
          onClick: async () => {
            try {
              const bundle = await buildMobileSyncExportBundle();
              const fname = `edge_mobile_sync_${new Date().toISOString().slice(0, 10)}.json`;
              const jsonStr = JSON.stringify(bundle, null, 2);
              const blob = new Blob([jsonStr], { type: "application/json" });
              if (navigator.share && navigator.canShare) {
                const file = new File([blob], fname, { type: "application/json" });
                if (navigator.canShare({ files: [file] })) {
                  await navigator.share({ title: "Edge Mobile Backup", files: [file] });
                  toast("Backup über Teilen-Menü exportiert!", "ok");
                  return;
                }
              }
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = fname;
              a.click();
              URL.revokeObjectURL(url);
              toast(`Backup ${fname} heruntergeladen!`, "ok");
            } catch (err) {
              toast(`Export abgebrochen: ${err.message}`, "err");
            }
          },
        }),
        el("button", {
          type: "button",
          class: "btn btn-secondary",
          text: isStandalonePwa() ? "JSON-Backup wiederherstellen" : "Handy-Export am PC importieren (JSON)",
          onClick: () => fileInput.click(),
        }),
        fileInput,
      ]),
      readiness
        ? el("p", {
            class: "small muted tabular",
            text: `Aktueller Stand: ${readiness.blind_trade_count} Blind-Trades, ${readiness.blind_no_trade_count} No-Trades, ${readiness.coach_trade_count} Coach-Übungen.`,
          })
        : null,
    ])
  );
}
