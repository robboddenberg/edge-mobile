/* Edge (MNQ): Interaktive Lern-Akademie, Nachschlagewerk & SM-2-Drills (0 innerHTML) */

import {
  DRILL_CARDS,
  DRILL_CATEGORY_LABELS,
  GLOSSARY_ITEMS,
  INDICATOR_GUIDE,
  LEARN_MODULES,
  TIMEFRAME_MATRIX,
} from "./learn_data.js";
import {
  ORB15_DRILL_CARDS,
  ORB15_DRILL_CATEGORY_LABELS,
  ORB15_GLOSSARY,
  ORB15_INDICATOR_GUIDE,
  ORB15_LEARN_MODULES,
  ORB15_TIMEFRAME_MATRIX,
} from "./learn_data_orb15.js";
import {
  MR_DRILL_CARDS,
  MR_DRILL_CATEGORY_LABELS,
  MR_GLOSSARY,
  MR_INDICATOR_GUIDE,
  MR_LEARN_MODULES,
  MR_TIMEFRAME_MATRIX,
} from "./learn_data_mr.js";
import { DEFAULT_PLAYBOOK_ID, getPlaybookSpec } from "./playbooks.js";
import {
  buildDueDrillQueue,
  computeTheoryGateSummary,
  createEmptyLearnProgress,
  rateDrillCard,
  todayIsoUtc,
} from "./sm2.js";

function getCurriculumForPlaybook(playbookId) {
  if (playbookId === "orb_15m") {
    return {
      modules: ORB15_LEARN_MODULES,
      drills: ORB15_DRILL_CARDS,
      categoryLabels: ORB15_DRILL_CATEGORY_LABELS,
      indicators: ORB15_INDICATOR_GUIDE,
      mtf: ORB15_TIMEFRAME_MATRIX,
      glossary: ORB15_GLOSSARY,
    };
  }
  if (playbookId === "mean_reversion") {
    return {
      modules: MR_LEARN_MODULES,
      drills: MR_DRILL_CARDS,
      categoryLabels: MR_DRILL_CATEGORY_LABELS,
      indicators: MR_INDICATOR_GUIDE,
      mtf: MR_TIMEFRAME_MATRIX,
      glossary: MR_GLOSSARY,
    };
  }
  return {
    modules: LEARN_MODULES,
    drills: DRILL_CARDS,
    categoryLabels: DRILL_CATEGORY_LABELS,
    indicators: INDICATOR_GUIDE,
    mtf: TIMEFRAME_MATRIX,
    glossary: GLOSSARY_ITEMS,
  };
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    node.setAttribute(k, String(v));
  }
  for (const ch of children) {
    if (ch) node.appendChild(ch);
  }
  return node;
}

function svgText(x, y, text, attrs = {}) {
  const node = svgEl("text", { x, y, ...attrs });
  node.textContent = text;
  return node;
}

function drawCandle(x, o, h, l, c, bullish) {
  const col = bullish ? "var(--positive)" : "var(--negative)";
  const top = Math.min(o, c);
  const bodyH = Math.max(4, Math.abs(c - o));
  return svgEl("g", {}, [
    svgEl("line", { x1: x, y1: h, x2: x, y2: l, stroke: col, "stroke-width": "1.8" }),
    svgEl("rect", {
      x: x - 6,
      y: top,
      width: 12,
      height: bodyH,
      rx: 2,
      fill: col,
      stroke: col,
      "stroke-width": "1",
    }),
  ]);
}

/**
 * Erzeugt ruhige, selbsterklaerende SVG-Chart-Visuals fuer Lektionen & Drill-Karten (Tag/Nacht-faehig).
 */
export function buildLearnSvgVisual(visualType) {
  const W = 340;
  const H = 138;
  const children = [
    svgEl("rect", {
      x: 0,
      y: 0,
      width: W,
      height: H,
      rx: 10,
      fill: "var(--bg-canvas)",
      stroke: "var(--border-hairline)",
    }),
  ];

  const hLine = (y, color, label, dash = "") => {
    children.push(
      svgEl("line", {
        x1: 12,
        y1: y,
        x2: W - 12,
        y2: y,
        stroke: color,
        "stroke-width": "1.4",
        ...(dash ? { "stroke-dasharray": dash } : {}),
      })
    );
    if (label) {
      children.push(
        svgText(W - 14, y - 4, label, {
          fill: color,
          "font-size": "9.5",
          "font-weight": "700",
          "text-anchor": "end",
        })
      );
    }
  };

  if (visualType === "fakeout_wick" || visualType === "fakeout_reclaim") {
    children.push(
      svgEl("rect", {
        x: 12,
        y: 56,
        width: 120,
        height: 52,
        fill: "var(--accent-soft)",
        stroke: "var(--accent)",
        "stroke-width": "1",
      })
    );
    hLine(56, "var(--accent)", "IBH");
    hLine(96, "#38BDF8", "VWAP", "4 3");
    children.push(drawCandle(44, 92, 76, 98, 80, true));
    children.push(drawCandle(74, 80, 62, 85, 68, true));
    if (visualType === "fakeout_wick") {
      // Langer Docht ueber IBH, Close zurueck darunter
      children.push(drawCandle(148, 66, 22, 72, 62, false));
      children.push(
        svgText(328, 30, "Docht ohne 5m-Close = Fakeout", {
          fill: "var(--negative)",
          "font-size": "9.5",
          "font-weight": "700",
          "text-anchor": "end",
        })
      );
    } else {
      children.push(drawCandle(148, 62, 40, 65, 44, true));
      children.push(drawCandle(182, 46, 44, 114, 108, false));
      children.push(
        svgText(202, 114, "Bruch unter VWAP", {
          fill: "var(--negative)",
          "font-size": "10",
          "font-weight": "700",
        })
      );
    }
  } else if (visualType === "clean_long_b" || visualType === "vis_setup_b") {
    children.push(
      svgEl("rect", {
        x: 12,
        y: 66,
        width: 96,
        height: 44,
        fill: "var(--accent-soft)",
        stroke: "var(--accent)",
      })
    );
    hLine(66, "var(--accent)", "IBH");
    hLine(104, "#38BDF8", "VWAP", "4 3");
    hLine(24, "var(--positive)", "Ziel 2:1", "3 3");
    hLine(82, "var(--negative)", "Stop (12..25 Pkt.)", "3 3");
    children.push(drawCandle(40, 96, 80, 100, 84, true));
    children.push(drawCandle(74, 84, 68, 88, 72, true));
    children.push(drawCandle(128, 70, 48, 72, 52, true)); // Voller 5m-Close ueber IBH
    children.push(drawCandle(160, 52, 50, 70, 65, false)); // Ruhiger Retest
    children.push(drawCandle(192, 65, 44, 69, 48, true)); // Bestaetigungskerze
    children.push(
      svgText(210, 48, "Einstieg (5m-Close)", {
        fill: "var(--positive)",
        "font-size": "10",
        "font-weight": "700",
      })
    );
  } else if (visualType === "clean_short_b") {
    children.push(
      svgEl("rect", {
        x: 12,
        y: 28,
        width: 96,
        height: 42,
        fill: "var(--accent-soft)",
        stroke: "var(--accent)",
      })
    );
    hLine(70, "var(--accent)", "IBL");
    hLine(34, "#38BDF8", "VWAP", "4 3");
    hLine(118, "var(--positive)", "Ziel 2:1", "3 3");
    children.push(drawCandle(44, 42, 36, 56, 52, false));
    children.push(drawCandle(78, 52, 48, 68, 64, false));
    children.push(drawCandle(132, 66, 62, 92, 86, false));
    children.push(drawCandle(164, 86, 68, 88, 73, true));
    children.push(drawCandle(196, 73, 70, 98, 94, false));
    children.push(
      svgText(214, 96, "Short-Bestätigung", {
        fill: "var(--negative)",
        "font-size": "10",
        "font-weight": "700",
      })
    );
  } else if (visualType === "obstacle_close") {
    hLine(28, "var(--warning)", "PDH / EU-Hoch (< 1,5 R!)");
    hLine(66, "var(--accent)", "IBH");
    hLine(98, "var(--negative)", "Struktur-Stop", "3 3");
    children.push(drawCandle(90, 74, 54, 78, 58, true));
    children.push(drawCandle(128, 58, 56, 70, 66, false));
    children.push(drawCandle(166, 66, 46, 69, 48, true));
    children.push(
      svgEl("line", { x1: 186, y1: 48, x2: 186, y2: 28, stroke: "var(--warning)", "stroke-width": "2" })
    );
    children.push(
      svgText(196, 42, "Wand zu nah -> SKIP", {
        fill: "var(--warning)",
        "font-size": "10",
        "font-weight": "700",
      })
    );
  } else if (visualType === "stop_too_wide" || visualType === "stop_too_tight") {
    const wide = visualType === "stop_too_wide";
    hLine(42, "var(--accent)", "Einstieg");
    hLine(wide ? 116 : 58, "var(--negative)", wide ? "Stop > 25 Pkt. (SKIP!)" : "Stop < 12 Pkt. (zu eng)", "3 3");
    children.push(drawCandle(110, 62, 46, 76, 52, true));
    children.push(drawCandle(152, 52, 38, wide ? 106 : 52, 42, true));
    children.push(
      svgEl("line", {
        x1: 184,
        y1: 42,
        x2: 184,
        y2: wide ? 116 : 58,
        stroke: "var(--negative)",
        "stroke-width": "2",
      })
    );
    children.push(
      svgText(328, wide ? 86 : 54, wide ? "Pflicht-SKIP (> 25 Pkt.)" : "Rauschen stoppt dich aus", {
        fill: "var(--negative)",
        "font-size": "9.5",
        "font-weight": "700",
        "text-anchor": "end",
      })
    );
  } else if (visualType === "runaway_long" || visualType === "runaway_short") {
    const isLong = visualType === "runaway_long";
    hLine(isLong ? 92 : 42, "var(--accent)", isLong ? "IBH" : "IBL");
    if (isLong) {
      children.push(drawCandle(76, 98, 70, 102, 74, true));
      children.push(drawCandle(114, 74, 42, 76, 46, true));
      children.push(drawCandle(152, 46, 18, 48, 22, true));
    } else {
      children.push(drawCandle(76, 36, 32, 66, 62, false));
      children.push(drawCandle(114, 62, 60, 92, 88, false));
      children.push(drawCandle(152, 88, 86, 120, 116, false));
    }
    children.push(
      svgText(180, 68, "Kein Retest -> nicht jagen!", {
        fill: "var(--warning)",
        "font-size": "10.5",
        "font-weight": "700",
      })
    );
  } else if (visualType === "setup_a_pullback" || visualType === "vis_setup_a") {
    children.push(
      svgEl("path", {
        d: "M 18 112 Q 160 84 320 46",
        stroke: "#38BDF8",
        "stroke-width": "2",
        fill: "none",
      })
    );
    children.push(svgText(318, 38, "Steigender VWAP", { fill: "#38BDF8", "font-size": "9.5", "font-weight": "700", "text-anchor": "end" }));
    children.push(drawCandle(66, 94, 70, 96, 74, true));
    children.push(drawCandle(102, 74, 54, 76, 58, true));
    children.push(drawCandle(138, 58, 56, 82, 78, false)); // Pullback an VWAP
    children.push(drawCandle(174, 78, 52, 80, 56, true)); // Bestaetigung am VWAP
    children.push(
      svgText(328, 60, "Variante A: VWAP-Pullback", {
        fill: "var(--positive)",
        "font-size": "9.5",
        "font-weight": "700",
        "text-anchor": "end",
      })
    );
  } else if (visualType === "counter_vwap") {
    hLine(34, "#38BDF8", "Session-VWAP");
    hLine(74, "var(--accent)", "IBH");
    children.push(drawCandle(112, 82, 60, 86, 64, true));
    children.push(drawCandle(152, 64, 52, 72, 56, true));
    children.push(
      svgText(176, 58, "Long UNTER VWAP = Note C", {
        fill: "var(--negative)",
        "font-size": "10",
        "font-weight": "700",
      })
    );
  } else if (visualType === "mr_vwap_magnet") {
    hLine(72, "#38BDF8", "Session-VWAP (Magnet)");
    children.push(drawCandle(88, 34, 24, 52, 46, false));
    children.push(
      svgText(104, 42, "Short ÜBER VWAP (>= 1,0 R)", {
        fill: "var(--negative)",
        "font-size": "9.5",
        "font-weight": "700",
      })
    );
    children.push(drawCandle(88, 114, 96, 122, 102, true));
    children.push(
      svgText(104, 112, "Long UNTER VWAP (>= 1,0 R)", {
        fill: "var(--positive)",
        "font-size": "9.5",
        "font-weight": "700",
      })
    );
  } else if (visualType === "mr_wall_reject") {
    hLine(34, "#CBD5E1", "Wand (PDH / EUH / AsiaH)", "4 4");
    hLine(104, "#38BDF8", "VWAP (Ziel-Magnet)");
    children.push(drawCandle(96, 56, 42, 62, 44, true));
    children.push(drawCandle(136, 44, 30, 60, 54, false));
    children.push(
      svgText(158, 56, "Wand-Abweisung (<= 3 Pkt.)", {
        fill: "var(--warning)",
        "font-size": "9.5",
        "font-weight": "700",
      })
    );
    children.push(
      svgText(158, 74, "Close < Wand -> Fade zum VWAP", {
        fill: "var(--positive)",
        "font-size": "9.5",
        "font-weight": "700",
      })
    );
  } else if (visualType === "mr_stop_too_wide") {
    hLine(58, "var(--accent)", "IBH / ORH");
    children.push(drawCandle(112, 32, 20, 102, 92, false));
    children.push(
      svgEl("line", {
        x1: 112,
        y1: 20,
        x2: 112,
        y2: 92,
        stroke: "var(--negative)",
        "stroke-width": "2.4",
        "stroke-dasharray": "3 2",
      })
    );
    children.push(
      svgText(134, 48, "Stop > 30 Pkt. (Pflicht-SKIP!)", {
        fill: "var(--negative)",
        "font-size": "10.5",
        "font-weight": "800",
      })
    );
    children.push(
      svgText(134, 68, "Korridor: 12 bis max. 30 Pkt.", {
        fill: "var(--text-secondary)",
        "font-size": "9.5",
        "font-weight": "600",
      })
    );
  } else if (visualType === "red_news" || visualType === "yellow_atr") {
    const isRed = visualType === "red_news";
    const col = isRed ? "var(--negative)" : "var(--warning)";
    children.push(
      svgEl("rect", {
        x: 24,
        y: 26,
        width: 292,
        height: 86,
        rx: 10,
        fill: isRed ? "var(--negative-soft)" : "var(--warning-soft)",
        stroke: col,
        "stroke-width": "1.5",
      })
    );
    children.push(
      svgText(170, 58, isRed ? "ROTE AMPEL · HANDELSVERBOT" : "GELBE AMPEL · NUR A+ SETUPS", {
        fill: col,
        "font-size": "12",
        "font-weight": "800",
        "text-anchor": "middle",
      })
    );
    children.push(
      svgText(170, 84, isRed ? "Bewusster No-Trade = +1 Disziplin-Sieg" : "ATR > 70 %, MIXED-Trend oder Kalender-Check", {
        fill: "var(--text-primary)",
        "font-size": "10",
        "text-anchor": "middle",
      })
    );
  } else {
    // Top-Down Multi-Timeframe / Uhr / Gates Uebersichts-Diagramm
    const boxes =
      visualType === "vis_clock" || visualType === "null_click" || visualType === "late_retest"
        ? [
            { x: 16, w: 92, t1: "15:30 bis 16:00", t2: "Null-Klick IB", c: "var(--negative)" },
            { x: 122, w: 112, t1: "16:05 bis 17:40", t2: "Handelsfenster", c: "var(--positive)" },
            { x: 248, w: 76, t1: "17:45 MEZ", t2: "Zeit-Stop", c: "var(--warning)" },
          ]
        : [
            { x: 16, w: 94, t1: "1M / 1W / 1D", t2: "OB? (Ampel)", c: "var(--accent)" },
            { x: 124, w: 94, t1: "15m Chart", t2: "WO? (Raum)", c: "var(--positive)" },
            { x: 232, w: 92, t1: "5m Chart", t2: "WANN? (Entry)", c: "var(--warning)" },
          ];
    for (const b of boxes) {
      children.push(
        svgEl("rect", {
          x: b.x,
          y: 34,
          width: b.w,
          height: 68,
          rx: 8,
          fill: "var(--bg-surface)",
          stroke: b.c,
          "stroke-width": "1.6",
        })
      );
      children.push(
        svgText(b.x + b.w / 2, 62, b.t1, {
          fill: b.c,
          "font-size": "10",
          "font-weight": "700",
          "text-anchor": "middle",
        })
      );
      children.push(
        svgText(b.x + b.w / 2, 82, b.t2, {
          fill: "var(--text-primary)",
          "font-size": "9.5",
          "text-anchor": "middle",
        })
      );
    }
  }

  return svgEl(
    "svg",
    {
      viewBox: `0 0 ${W} ${H}`,
      class: "learn-svg-visual",
      role: "img",
      "aria-label": `Chart-Schema ${visualType}`,
    },
    children
  );
}

/**
 * Rendert den kompletten Tab 'Lernen' (Nachschlagewerk + 8 Micro-Lektionen + 24 SM-2-Drills).
 */
export function renderLearnView(container, ctx) {
  const { el, clearNode, learnState, getProgress, saveProgress, toast } = ctx;
  const playbookId = ctx.playbookId || DEFAULT_PLAYBOOK_ID;
  const playbookSpec = ctx.playbookSpec || getPlaybookSpec(playbookId);
  const curriculum = getCurriculumForPlaybook(playbookId);
  clearNode(container);

  const progress = getProgress() || createEmptyLearnProgress();
  const gate1 = computeTheoryGateSummary(progress, playbookId);

  // Kopf: Gate-1-Fortschritt & Modus-Umschalter
  const headerCard = el("section", { class: "card learn-hero-card" }, [
    el("div", { class: "card-head" }, [
      el("div", {}, [
        el("span", { class: "eyebrow", text: `${playbookSpec.short_label} Akademie · Offline-fähig` }),
        el("h1", { id: "nav-learn-title", text: `Lernen & SM-2 Drills (${playbookSpec.short_label})` }),
      ]),
      el("span", {
        class: `badge ${gate1.passed ? "badge-pos" : "badge-warn"} tabular`,
        text: gate1.passed ? "Gate 1 BESTANDEN" : `Gate 1: ${gate1.masteryPct} %`,
      }),
    ]),
    el("div", { class: "learn-progress-strip" }, [
      el("div", { class: "small muted tabular", style: "display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;" }, [
        el("span", {
          text: `${gate1.completedModules}/${gate1.totalModules} Module · ${gate1.masteredDrills}/${gate1.totalDrills} Drills beherrscht`,
        }),
        el("strong", {
          class: gate1.dueDrills > 0 ? "warn" : "pos",
          text: `${gate1.dueDrills} heute fällig`,
        }),
      ]),
      el("div", { class: "meter" }, [
        el("div", {
          class: `meter-fill ${gate1.passed ? "is-pos" : "is-accent"}`,
          style: `width:${Math.min(100, Math.max(0, gate1.masteryPct))}%`,
        }),
      ]),
    ]),
    el("div", { class: "learn-subnav", role: "tablist", "aria-label": "Lernbereiche" }, [
      el("button", {
        type: "button",
        role: "tab",
        "aria-selected": String(learnState.subTab === "modules"),
        class: `btn-pill ${learnState.subTab === "modules" ? "is-active" : ""}`,
        text: `Lernpfad (${gate1.completedModules}/${gate1.totalModules})`,
        onClick: () => {
          learnState.subTab = "modules";
          renderLearnView(container, ctx);
        },
      }),
      el("button", {
        type: "button",
        role: "tab",
        "aria-selected": String(learnState.subTab === "drills"),
        class: `btn-pill ${learnState.subTab === "drills" ? "is-active" : ""}`,
        text: `SM-2 Drills (${gate1.dueDrills} fällig)`,
        onClick: () => {
          learnState.subTab = "drills";
          learnState.drillSessionQueue = null;
          renderLearnView(container, ctx);
        },
      }),
      el("button", {
        type: "button",
        role: "tab",
        "aria-selected": String(learnState.subTab === "reference"),
        class: `btn-pill ${learnState.subTab === "reference" ? "is-active" : ""}`,
        text: "Nachschlagewerk",
        onClick: () => {
          learnState.subTab = "reference";
          renderLearnView(container, ctx);
        },
      }),
    ]),
  ]);

  container.appendChild(headerCard);

  if (learnState.subTab === "modules") {
    renderModulesSection(container, ctx, progress, curriculum);
  } else if (learnState.subTab === "drills") {
    renderDrillsSection(container, ctx, progress, curriculum);
  } else {
    renderReferenceSection(container, ctx, curriculum);
  }
}

function renderModulesSection(container, ctx, progress, curriculum) {
  const { el, learnState, saveProgress, toast } = ctx;
  const completedSet = new Set(progress.completed_modules || []);
  const modulesList = curriculum.modules;

  // Modul-Auswahl (kompaktes Snap-Karussell am Handy, Grid am Desktop)
  const listWrap = el("div", {
    class: "learn-module-grid",
    role: "listbox",
    "aria-label": `${modulesList.length} Micro-Lektionen`,
  });
  let selectedBtn = null;
  for (const mod of modulesList) {
    const isDone = completedSet.has(mod.id);
    const isSelected = learnState.activeModuleId === mod.id;
    const modBtn = el(
      "button",
      {
        type: "button",
        role: "option",
        "aria-selected": String(isSelected),
        class: `learn-module-btn ${isSelected ? "is-selected" : ""} ${isDone ? "is-done" : ""}`,
        onClick: () => {
          learnState.activeModuleId = mod.id;
          learnState.moduleQuizAnswers = {};
          renderLearnView(container, ctx);
        },
      },
      [
        el("div", { class: "learn-mod-top" }, [
          el("span", { class: "mono small muted", text: `Modul ${mod.num}` }),
          el("span", {
            class: `badge ${isDone ? "badge-pos" : "badge-neutral"}`,
            text: isDone ? "Erledigt" : mod.duration,
          }),
        ]),
        el("strong", { text: mod.title }),
        el("span", { class: "small muted", text: mod.subtitle }),
      ]
    );
    if (isSelected) selectedBtn = modBtn;
    listWrap.appendChild(modBtn);
  }
  container.appendChild(listWrap);
  if (selectedBtn && window.innerWidth <= 640) {
    requestAnimationFrame(() => {
      try {
        selectedBtn.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
      } catch (_) {}
    });
  }

  const activeMod = modulesList.find((m) => m.id === learnState.activeModuleId) || modulesList[0];
  if (!activeMod) return;
  const isDone = completedSet.has(activeMod.id);

  const detailCard = el("section", { class: "card learn-detail-card" }, [
    el("div", { class: "card-head" }, [
      el("div", {}, [
        el("span", { class: "eyebrow", text: `3-Minuten-Micro-Lektion · Modul ${activeMod.num}` }),
        el("h2", { text: activeMod.title }),
      ]),
      el("span", {
        class: `badge ${isDone ? "badge-pos" : "badge-accent"}`,
        text: isDone ? "Abgeschlossen" : activeMod.duration,
      }),
    ]),
    el("div", { class: "learn-tldr" }, [
      el("strong", { text: "Merksatz: " }),
      el("span", { text: activeMod.tldr }),
    ]),
    el("div", { class: "learn-visual-box" }, [buildLearnSvgVisual(activeMod.visualId)]),
    ...activeMod.sections.map((sec) =>
      el("div", { class: "learn-section-block" }, [
        el("h3", { text: sec.heading }),
        el(
          "ul",
          { class: "learn-bullet-list" },
          sec.points.map((pt) => el("li", { text: pt }))
        ),
      ])
    ),
    el("div", { class: "learn-pitfall-box" }, [
      el("strong", { text: "Typische Falle: " }),
      el("span", { text: activeMod.pitfall }),
    ]),
  ]);

  // 2 schnelle Verstaendnisfragen
  const quizWrap = el("div", { class: "learn-check-wrap" }, [
    el("h3", { text: "Schnell-Check (2 Verständnisfragen)" }),
  ]);

  let allCorrect = true;
  activeMod.checkQuestions.forEach((qObj, qIdx) => {
    const key = `${activeMod.id}_${qIdx}`;
    const chosen = learnState.moduleQuizAnswers[key];
    if (chosen !== qObj.correct) allCorrect = false;

    const qBlock = el("div", { class: "learn-check-item" }, [
      el("p", { class: "learn-check-q", text: `${qIdx + 1}. ${qObj.q}` }),
      el(
        "div",
        { class: "learn-option-list" },
        qObj.options.map((opt, optIdx) => {
          let cls = "learn-opt-btn";
          if (chosen === optIdx) {
            cls += optIdx === qObj.correct ? " is-correct" : " is-wrong";
          }
          return el("button", {
            type: "button",
            class: cls,
            text: opt,
            onClick: () => {
              learnState.moduleQuizAnswers[key] = optIdx;
              renderLearnView(container, ctx);
            },
          });
        })
      ),
      chosen !== undefined
        ? el("p", {
            class: `small ${chosen === qObj.correct ? "pos" : "neg"}`,
            text: chosen === qObj.correct ? `Richtig: ${qObj.explain}` : `Noch nicht ganz: ${qObj.explain}`,
          })
        : null,
    ]);
    quizWrap.appendChild(qBlock);
  });

  const currentModIdx = modulesList.findIndex((m) => m.id === activeMod.id);
  const nextMod = currentModIdx >= 0 && currentModIdx + 1 < modulesList.length ? modulesList[currentModIdx + 1] : null;
  const actionRow = el("div", { class: "learn-actions-row" }, [
    el("button", {
      type: "button",
      class: `btn ${isDone ? "btn-secondary" : "btn-primary"}`,
      text: isDone
        ? "Lektion als abgeschlossen gespeichert"
        : allCorrect
          ? "Lektion abschließen (+1 für Gate 1)"
          : "Beide Fragen richtig beantworten zum Abschließen",
      disabled: !isDone && !allCorrect,
      onClick: async () => {
        if (isDone) return;
        const nextModules = Array.from(new Set([...(progress.completed_modules || []), activeMod.id])).sort();
        const updated = {
          ...progress,
          updated_at: new Date().toISOString(),
          completed_modules: nextModules,
        };
        await saveProgress(updated);
        toast(`Modul ${activeMod.num} abgeschlossen!`, "ok");
        renderLearnView(container, ctx);
      },
    }),
    isDone && nextMod
      ? el("button", {
          type: "button",
          class: "btn btn-primary",
          text: `Weiter zu Modul ${nextMod.num}: ${nextMod.title}`,
          onClick: () => {
            learnState.activeModuleId = nextMod.id;
            renderLearnView(container, ctx);
            window.scrollTo({ top: 0, behavior: "smooth" });
          },
        })
      : null,
  ]);

  detailCard.appendChild(quizWrap);
  detailCard.appendChild(actionRow);
  container.appendChild(detailCard);
}

function renderDrillsSection(container, ctx, progress, curriculum) {
  const { el, learnState, saveProgress, toast } = ctx;
  const drillCards = curriculum.drills;
  const catLabels = curriculum.categoryLabels;
  const today = todayIsoUtc();
  const catFilter = learnState.drillCategory || "ALL";

  const filteredCards =
    catFilter === "ALL" ? drillCards : drillCards.filter((c) => c.category === catFilter);

  if (typeof learnState.sprintLimit !== "number") {
    learnState.sprintLimit = 5;
  }

  if (!Array.isArray(learnState.drillSessionQueue) || learnState.drillSessionQueue.length === 0) {
    const fullDue = buildDueDrillQueue(
      filteredCards.map((c) => c.id),
      progress.cards || {},
      today,
      learnState.includeUpcomingDrills
    );
    learnState.drillSessionQueue =
      learnState.sprintLimit > 0 ? fullDue.slice(0, learnState.sprintLimit) : fullDue;
    learnState.drillSessionTotal = learnState.drillSessionQueue.length;
    learnState.drillChosenOption = null;
    learnState.drillRevealed = false;
  }

  // Kategorie- & Sprint-Filterleiste (rahmenlos, horizontal scrollbar am Handy)
  const filterRow = el("div", { class: "learn-filter-strip secondary-panel" }, [
    el("button", {
      type: "button",
      class: `chip ${learnState.sprintLimit === 5 ? "is-active" : ""}`,
      text: learnState.sprintLimit === 5 ? "5er-Sprint (3 Min.)" : "Alle fälligen",
      onClick: () => {
        learnState.sprintLimit = learnState.sprintLimit === 5 ? 0 : 5;
        learnState.drillSessionQueue = null;
        renderLearnView(container, ctx);
      },
    }),
    el("button", {
      type: "button",
      class: `chip ${catFilter === "ALL" ? "is-active" : ""}`,
      text: `Alle (${drillCards.length})`,
      onClick: () => {
        learnState.drillCategory = "ALL";
        learnState.drillSessionQueue = null;
        renderLearnView(container, ctx);
      },
    }),
    ...Object.entries(catLabels).map(([catKey, catLabel]) =>
      el("button", {
        type: "button",
        class: `chip ${catFilter === catKey ? "is-active" : ""}`,
        text: catLabel,
        onClick: () => {
          learnState.drillCategory = catKey;
          learnState.drillSessionQueue = null;
          renderLearnView(container, ctx);
        },
      })
    ),
  ]);

  container.appendChild(filterRow);

  const currentId = learnState.drillSessionQueue[0];
  const card = drillCards.find((c) => c.id === currentId);

  if (!card) {
    container.appendChild(
      el("section", { class: "card learn-empty-card" }, [
        el("h2", { text: "Alle fälligen SM-2-Drills für heute erledigt!" }),
        el("p", {
          class: "muted",
          text: `Stark durchgezogen. Komm morgen für die nächsten fälligen Karten wieder oder übe frei alle ${drillCards.length} Pflicht-Szenarien.`,
        }),
        el("button", {
          type: "button",
          class: "btn btn-primary",
          text: `Alle ${drillCards.length} Pflicht-Drills frei wiederholen`,
          onClick: () => {
            learnState.includeUpcomingDrills = true;
            learnState.drillSessionQueue = null;
            renderLearnView(container, ctx);
          },
        }),
      ])
    );
    return;
  }

  const cardState = (progress.cards || {})[card.id];
  const lightCls =
    card.light === "GREEN" ? "badge-pos" : card.light === "RED" ? "badge-neg" : "badge-warn";
  const lightTxt =
    card.light === "GREEN" ? "Ampel GRÜN" : card.light === "RED" ? "Ampel ROT" : "Ampel GELB";

  const totalInRound = Math.max(learnState.drillSessionTotal || 1, learnState.drillSessionQueue.length);
  const doneInRound = Math.max(0, totalInRound - learnState.drillSessionQueue.length);
  const roundPct = Math.round((doneInRound / totalInRound) * 100);

  const drillCardEl = el("section", { class: "card learn-drill-card" }, [
    el("div", { class: "meter", style: "height:4px;margin-bottom:12px;" }, [
      el("div", { class: "meter-fill is-accent", style: `width:${roundPct}%` }),
    ]),
    el("div", { class: "card-head" }, [
      el("div", {}, [
        el("span", {
          class: "eyebrow",
          text: `${catLabels[card.category] || card.category} · noch ${learnState.drillSessionQueue.length} in dieser Runde`,
        }),
        el("h2", { text: card.title }),
      ]),
      el("span", { class: `badge ${lightCls}`, text: lightTxt }),
    ]),
    el(
      "div",
      { class: "learn-context-chips" },
      card.contextChips.map((chip) => el("span", { class: "tag-chip tabular", text: chip }))
    ),
    el("div", { class: "learn-visual-box" }, [buildLearnSvgVisual(card.visualType)]),
    el("p", { class: "learn-drill-prompt", text: card.prompt }),
  ]);

  // 4 Entscheidungs-Optionen
  const optsWrap = el(
    "div",
    { class: "learn-option-list" },
    card.options.map((opt, idx) => {
      let cls = "learn-opt-btn";
      if (learnState.drillRevealed) {
        if (idx === card.correctIndex) cls += " is-correct";
        else if (idx === learnState.drillChosenOption) cls += " is-wrong";
      }
      return el("button", {
        type: "button",
        class: cls,
        text: opt,
        disabled: learnState.drillRevealed,
        onClick: () => {
          learnState.drillChosenOption = idx;
          learnState.drillRevealed = true;
          renderLearnView(container, ctx);
        },
      });
    })
  );
  drillCardEl.appendChild(optsWrap);

  if (learnState.drillRevealed) {
    const isRight = learnState.drillChosenOption === card.correctIndex;
    const rateAndAdvance = async (rating) => {
      const nowIso = new Date().toISOString();
      const { card: nextState, requeueInSession } = rateDrillCard(cardState, rating, today, nowIso);
      const updated = {
        ...progress,
        updated_at: nowIso,
        cards: { ...(progress.cards || {}), [card.id]: nextState },
      };
      await saveProgress(updated);

      const rest = learnState.drillSessionQueue.slice(1);
      if (requeueInSession) {
        // Karte kommt in dieser Runde bald wieder (Spacing um 2 Karten)
        rest.splice(Math.min(2, rest.length), 0, card.id);
      }
      learnState.drillSessionQueue = rest;
      learnState.drillChosenOption = null;
      learnState.drillRevealed = false;
      renderLearnView(container, ctx);
      const nextCardEl = container.querySelector(".learn-drill-card");
      if (nextCardEl) nextCardEl.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    drillCardEl.appendChild(
      el("div", { class: `learn-feedback-box ${isRight ? "is-pos" : "is-neg"}` }, [
        el("strong", { text: isRight ? "Saubere Entscheidung!" : "Regel-Check beachten!" }),
        el("p", { text: card.explanation }),
        card.ruleRef ? el("span", { class: "small muted", text: `Regel-Anker: ${card.ruleRef}` }) : null,
      ])
    );

    drillCardEl.appendChild(
      el("div", { class: "sm2-rating-wrap" }, [
        el("span", {
          class: "small muted",
          text: isRight
            ? "Wie sicher saß diese Entscheidung? (SM-2 Intervall):"
            : "Antwort war nicht korrekt: Bitte ehrlich mit Nochmal oder Schwer wiederholen.",
        }),
        el("div", { class: "sm2-rating-grid" }, [
          el("button", {
            type: "button",
            class: "btn btn-danger sm2-btn",
            text: "Nochmal (sofort)",
            onClick: () => rateAndAdvance("again"),
          }),
          el("button", {
            type: "button",
            class: "btn btn-secondary sm2-btn",
            text: "Schwer (1 Tag)",
            onClick: () => rateAndAdvance("hard"),
          }),
          el("button", {
            type: "button",
            class: "btn btn-primary sm2-btn",
            text: "Gut (SM-2)",
            disabled: !isRight,
            onClick: () => rateAndAdvance("good"),
          }),
          el("button", {
            type: "button",
            class: "btn btn-pos sm2-btn",
            text: "Leicht (4+ Tage)",
            disabled: !isRight,
            onClick: () => rateAndAdvance("easy"),
          }),
        ]),
      ])
    );
  }

  container.appendChild(drillCardEl);
}

function renderReferenceSection(container, ctx, curriculum) {
  const { el, learnState } = ctx;
  const mtfList = curriculum.mtf;
  const indList = curriculum.indicators;
  const glossaryList = curriculum.glossary;

  // 1. Multi-Timeframe-Matrix (Top-Down)
  const mtfCard = el("section", { class: "card" }, [
    el("div", { class: "card-head" }, [
      el("div", {}, [
        el("span", { class: "eyebrow", text: "Top-Down Entscheidungs-Logik" }),
        el("h2", { text: "Multi-Timeframe-Analyse: Wann achte ich worauf?" }),
      ]),
    ]),
    el(
      "div",
      { class: "learn-mtf-grid" },
      mtfList.map((row) =>
        el("article", { class: `learn-mtf-card tone-${row.tone}` }, [
          el("div", { class: "learn-mod-top" }, [
            el("span", { class: "eyebrow", text: `${row.step} · ${row.tf}` }),
            el("span", { class: "small muted tabular", text: row.window }),
          ]),
          el("h3", { text: row.question }),
          el(
            "ul",
            { class: "learn-bullet-list" },
            row.lookFor.map((item) => el("li", { text: item }))
          ),
          el("p", { class: "small learn-mtf-out", text: `Ergebnis: ${row.output}` }),
        ])
      )
    ),
  ]);
  container.appendChild(mtfCard);

  // 2. Pflicht-Indikatoren im Detail
  const indCard = el("section", { class: "card" }, [
    el("div", { class: "card-head" }, [
      el("div", {}, [
        el("span", { class: "eyebrow", text: "Indikator-Landkarte" }),
        el("h2", { text: `Alle ${indList.length} Indikatoren: Zweck, Regel & Wann ignorieren` }),
      ]),
    ]),
    el(
      "div",
      { class: "learn-ind-grid" },
      indList.map((ind) =>
        el("article", { class: "learn-ind-card" }, [
          el("div", { class: "learn-mod-top" }, [
            el("strong", { text: ind.name }),
            el("span", { class: "badge badge-neutral", text: ind.badge }),
          ]),
          el("span", { class: "small muted", text: `Timeframe: ${ind.timeframe}` }),
          el("p", { class: "small", text: `Berechnung: ${ind.formula}` }),
          el("p", { class: "small", text: `Wofür: ${ind.purpose}` }),
          el("p", { class: "small pos", text: `Handlungsregel: ${ind.actionRule}` }),
          el("p", { class: "small warn", text: `Vorsicht / Ignorieren: ${ind.ignoreWhen}` }),
        ])
      )
    ),
  ]);
  container.appendChild(indCard);

  // 3. Durchsuchbares Glossar (A bis Z)
  const searchTerm = (learnState.glossaryQuery || "").trim().toLowerCase();
  const filteredGlossary = glossaryList.filter(
    (item) =>
      !searchTerm ||
      item.term.toLowerCase().includes(searchTerm) ||
      item.def.toLowerCase().includes(searchTerm)
  );

  const glossList = el(
    "div",
    { class: "learn-glossary-list" },
    filteredGlossary.map((item) =>
      el("div", { class: "learn-glossary-row" }, [
        el("strong", { text: item.term }),
        el("span", { class: "small muted", text: item.def }),
      ])
    )
  );

  const searchInput = el("input", {
    type: "search",
    class: "learn-search-input",
    placeholder: "Begriff im Glossar suchen (z. B. VWAP, OR 15m, IBH, Runaway) ...",
    value: learnState.glossaryQuery || "",
    onInput: (e) => {
      learnState.glossaryQuery = e.target.value;
      const term = learnState.glossaryQuery.trim().toLowerCase();
      while (glossList.firstChild) glossList.removeChild(glossList.firstChild);
      for (const item of glossaryList) {
        if (term && !item.term.toLowerCase().includes(term) && !item.def.toLowerCase().includes(term)) {
          continue;
        }
        glossList.appendChild(
          el("div", { class: "learn-glossary-row" }, [
            el("strong", { text: item.term }),
            el("span", { class: "small muted", text: item.def }),
          ])
        );
      }
    },
  });

  container.appendChild(
    el("section", { class: "card secondary-panel" }, [
      el("div", { class: "card-head" }, [
        el("div", {}, [
          el("span", { class: "eyebrow", text: "Spickzettel A bis Z" }),
          el("h2", { text: "Kompakt-Glossar" }),
        ]),
      ]),
      searchInput,
      glossList,
    ])
  );
}
