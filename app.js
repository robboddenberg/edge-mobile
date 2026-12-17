/* Edge (MNQ): Anti-Slop Editorial Cockpit Frontend (100 % sicheres DOM-Rendering) */

import { renderLearnView } from "./learn_ui.js";
import {
  formatSetupLabel,
  getActivePlaybookId,
  getPlaybookSpec,
  listPlaybookSpecs,
  setActivePlaybookId,
} from "./playbooks.js";
import { renderReplayView } from "./replay_ui.js";
import { detectRuntimeMode, edgeFetch, isStandalonePwa } from "./shim.js";
import { computeTheoryGateSummary, createEmptyLearnProgress } from "./sm2.js";
import {
  etClockToBerlin,
  etClockToBerlinWithTz,
  getBerlinSessionWindows,
} from "./time_display.js";

const VIEW_TITLES = {
  briefing: "Briefing",
  live: "Live-Sim",
  backtest: "Backtest-Studio",
  journal: "Journal",
  vault: "Stufenplan & Rechner",
  learn: "Lernen & Drills",
  replay: "Replay-Trainer",
};

const MARKET_DAY_CHIPS = [
  "Trend-Tag",
  "IB-Fakeout",
  "Chop / Seitwärts",
  "Runaway",
  "News-Volatil",
];

const DEFAULT_EMOTION_CHIPS = [
  "Ruhig",
  "Fokussiert",
  "Hyperfokus",
  "Geduldig",
  "Ungeduldig",
  "FOMO",
  "Zögerlich",
  "Müde",
  "Gestresst",
];

const ORIGIN_LABELS = {
  MANUAL: "Manuell",
  AUTO_START: "Auto-Start",
  AUTO_BACKFILL: "Auto-Backfill",
  CLOUD_JOB: "Cloud-Job",
  IMPORT: "Import",
};

const PHASE_LABELS = {
  PRE_MARKET: "Pre-Market",
  OPEN_PULSE: "Open-Pulse",
  LIVE_DESKTOP: "Live 16:00",
};

const ACCURACY_LABELS = {
  ACCURATE: "Passte",
  PARTIAL: "Teilweise",
  MISSED: "Daneben",
};

const LIGHT_LABELS = {
  GREEN: "GRÜN",
  YELLOW: "GELB",
  RED: "ROT",
};

const state = {
  activePlaybook: getActivePlaybookId(),
  playbooksCatalog: [],
  activeView: "briefing",
  todayEt: "",
  globexTodayEt: "",
  recommendedPhase: "LIVE_DESKTOP",
  healthPhaseInitialized: false,
  configRev: 0,
  config: null,
  briefingRev: 0,
  briefings: [],
  briefingArchive: [],
  autoBriefingAccuracy: null,
  selectedBriefingDate: null,
  selectedBriefingId: null,
  briefingPhase: "LIVE_DESKTOP",
  autoSyncInFlight: false,
  liveMode: "LIVE-SIM",
  tradesRev: { "BACKTEST": 0, "LIVE-SIM": 0, "LIVE": 0 },
  trades: { "BACKTEST": [], "LIVE-SIM": [], "LIVE": [] },
  lockoutToday: {
    "LIVE-SIM": { locked: false, trades_today: 0, daily_limit: 1 },
    "LIVE": { locked: false, trades_today: 0, daily_limit: 1 },
  },
  analytics: { "BACKTEST": null, "LIVE-SIM": null, "LIVE": null },
  journalRev: 0,
  journalEntries: [],
  journalMode: "LIVE-SIM",
  journalFilter: "ALL",
  stageVault: null,
  liveStopCheck: null,
  riskSimInput: { balanceEur: "2500", stopPoints: "20", contracts: "1", streakLen: "6" },
  riskSimResult: null,
  selectedChipsLive: new Set(["Ruhig"]),
  selectedChipsBt: new Set(["Fokussiert"]),
  selectedChipsJournal: new Set(["Geduldig"]),
  selectedMarketDayJournal: null,
  draftScreenshotLive: null,
  draftScreenshotBt: null,
  draftScreenshotJournal: null,
  activePasteCallback: null,
  pendingOverridePayload: null,
  pendingConfirmAction: null,
  pendingEnrichId: { "BACKTEST": null, "LIVE-SIM": null, "LIVE": null },
  lastSessionClosed: false,
  learnRev: 0,
  learnProgress: createEmptyLearnProgress(),
  learnUiState: {
    subTab: "modules",
    activeModuleId: getPlaybookSpec(getActivePlaybookId()).mandatory_module_ids[0] || "mod_01_mnq_math",
    moduleQuizAnswers: {},
    drillCategory: "ALL",
    drillSessionQueue: null,
    drillChosenOption: null,
    drillRevealed: false,
    includeUpcomingDrills: false,
    glossaryQuery: "",
  },
  replayPack: null,
  readinessReport: null,
  replayUiState: {
    subTab: "deck",
    mode: "COACH",
    timeframe: "5m",
    sessionId: null,
    revealedIndex: 0,
    overlays: { vwap: true, ib: true, orb: true, eu: true, asia: false, pdhl: true },
    setup: getPlaybookSpec(getActivePlaybookId()).primary_setup,
    stopBuffer: "4.00",
    stopAnchor: "CURRENT_BAR",
    orderDirection: null,
    lastResult: null,
    lastEntryIndex: 0,
    selectedChips: new Set(["Ruhig"]),
    noteDraft: "",
  },
};

/* -------------------------------------------------------------------------- */
/* Sichere DOM- und Formatierungs-Helfer (niemals rohes innerHTML)            */
/* -------------------------------------------------------------------------- */

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === null || val === undefined || val === false) continue;
    if (key === "class") node.className = val;
    else if (key === "text") node.textContent = String(val);
    else if (key === "dataset") {
      for (const [dk, dv] of Object.entries(val)) node.dataset[dk] = String(dv);
    } else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key === "checked" || key === "disabled" || key === "selected") {
      node[key] = Boolean(val);
    } else {
      node.setAttribute(key, String(val));
    }
  }
  const list = Array.isArray(children) ? children.flat(Infinity) : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  for (const c of children) node.appendChild(c);
  return node;
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function normDec(raw) {
  return String(raw || "").trim().replace(",", ".");
}

function parseNum(raw, fallback = 0) {
  const n = Number(normDec(raw));
  return Number.isFinite(n) ? n : fallback;
}

function fmtUsd(cents) {
  if (cents === null || cents === undefined) return "n/a";
  const val = (Number(cents) / 100).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${val}\u00A0$`;
}

function fmtEur(cents) {
  if (cents === null || cents === undefined) return "n/a";
  const val = (Number(cents) / 100).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${val}\u00A0€`;
}

function fmtPtsFromTicks(ticks) {
  if (ticks === null || ticks === undefined) return "n/a";
  const val = (Number(ticks) * 0.25).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${val}\u00A0Pkt.`;
}

function fmtNum(valStr, suffix = "") {
  if (valStr === null || valStr === undefined || valStr === "") return "n/a";
  const num = Number(valStr);
  if (Number.isNaN(num)) return String(valStr);
  const formatted = num.toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return suffix ? `${formatted}${suffix}` : formatted;
}

function etTimeToBerlin(tradingDateStr, timeEt) {
  return etClockToBerlin(tradingDateStr, timeEt);
}

function fmtAtr5mStatusDe(status) {
  return (
    {
      OK: "Im Korridor",
      TOO_QUIET: "Sehr ruhig (< 6 Pkt.)",
      WIDE_WARNING: "Weite Kerzen (Stop prüfen)",
      CRITICAL_SKIP_RISK: "SKIP-Risiko (Stop > 25 Pkt. wahrscheinlich)",
    }[status] || "n/a"
  );
}

function fmtFreeSpaceDe(dir) {
  if (!dir) return "n/a";
  if (dir.distance_points && dir.nearest_level_name) {
    const tag = { OPEN: "frei", TIGHT: "eng", BLOCKED: "blockiert" }[dir.status] || "";
    return `${fmtNum(dir.distance_points, "\u00A0Pkt.")} bis ${dir.nearest_level_name}${tag ? ` (${tag})` : ""}`;
  }
  return dir.status === "OPEN" ? "Freie Zone" : "n/a";
}

function toast(message, kind = "ok") {
  const region = document.getElementById("toast-region");
  const item = el("div", { class: `toast is-${kind}`, text: message });
  region.appendChild(item);
  setTimeout(() => {
    item.remove();
  }, 4500);
}

function formatApiErrorDetail(body, status) {
  if (body && typeof body === "object") {
    if (Array.isArray(body.detail)) {
      return body.detail
        .map((item) => {
          const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : "";
          return field ? `${field}: ${item.msg}` : String(item.msg || "Eingabefehler");
        })
        .join(" | ");
    }
    if (typeof body.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
  }
  return `HTTP ${status}`;
}

async function apiFetch(url, options = {}) {
  try {
    return await edgeFetch(url, options);
  } catch (err) {
    if (err && err.body !== undefined && err.payload === undefined) {
      err.payload = err.body;
    }
    throw err;
  }
}

function askConfirm(title, text, onConfirm) {
  const dialog = document.getElementById("confirm-dialog");
  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-text").textContent = text;
  state.pendingConfirmAction = onConfirm;
  dialog.showModal();
}

/* -------------------------------------------------------------------------- */
/* Clientseitige Screenshot-Kompression (Strg+V, max 2560px, unter 5 MB)      */
/* -------------------------------------------------------------------------- */

async function compressImageBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  const maxWidth = 2560;
  let w = bitmap.width;
  let h = bitmap.height;
  if (w > maxWidth) {
    h = Math.round((h * maxWidth) / w);
    w = maxWidth;
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const tryEncode = (mime) =>
    new Promise((resolve) => canvas.toBlob((res) => resolve(res), mime, 0.85));

  let out = await tryEncode("image/webp");
  let ext = "webp";
  if (!out || out.type !== "image/webp") {
    out = await tryEncode("image/jpeg");
    ext = "jpg";
  }
  return new File([out], `clipboard.${ext}`, { type: out.type });
}

async function uploadClipboardImage(fileOrBlob) {
  const compressed = await compressImageBlob(fileOrBlob);
  const form = new FormData();
  form.append("file", compressed);
  const res = await apiFetch("/api/screenshots", { method: "POST", body: form });
  return res.screenshot_id;
}

function openLightbox(screenshotId) {
  const dialog = document.getElementById("lightbox-dialog");
  const img = document.getElementById("lightbox-img");
  img.src = `/api/screenshots/${encodeURIComponent(screenshotId)}`;
  dialog.showModal();
}

async function copyAiReviewSnapshot(mode) {
  try {
    const snap = await apiFetch(`/api/export/ai-review-snapshot?mode=${encodeURIComponent(mode)}`);
    const jsonText = JSON.stringify(snap, null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(jsonText);
      toast(`KI-Review-Snapshot (${mode}) in die Zwischenablage kopiert.`, "ok");
    } else {
      const blob = new Blob([jsonText], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = el("a", { href: url, download: `edge_review_${mode.toLowerCase()}.json` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`KI-Review-Snapshot (${mode}) heruntergeladen.`, "ok");
    }
  } catch (err) {
    toast(`Snapshot-Export fehlgeschlagen: ${err.message}`, "err");
  }
}

/* -------------------------------------------------------------------------- */
/* Daten-Synchronisation & Reload                                             */
/* -------------------------------------------------------------------------- */

async function loadHealthAndConfig() {
  const [health, cfgRes] = await Promise.all([
    apiFetch("/api/health"),
    apiFetch("/api/config"),
  ]);
  state.todayEt = health.today_et;
  state.globexTodayEt = health.globex_trading_date_et || health.today_et;
  state.recommendedPhase = health.recommended_briefing_phase || "LIVE_DESKTOP";
  if (!state.healthPhaseInitialized) {
    state.briefingPhase = state.recommendedPhase;
    state.healthPhaseInitialized = true;
  }
  state.configRev = cfgRes.revision;
  state.config = cfgRes.config;
  const etEl = document.getElementById("sidebar-today-et");
  if (etEl) {
    const win = getBerlinSessionWindows(state.globexTodayEt || state.todayEt);
    etEl.textContent = `Fenster: ${win.entry_start} bis ${win.time_stop} ${win.tz_label}${win.is_dst_mismatch ? " (DST -1 Std.)" : ""}`;
  }
}

async function loadBriefings() {
  const [res, arch] = await Promise.all([
    apiFetch("/api/briefings"),
    apiFetch("/api/briefings/archive"),
  ]);
  state.briefingRev = res.revision;
  state.briefings = res.briefings || [];
  state.briefingArchive = arch.days || [];
  state.autoBriefingAccuracy = arch.auto_briefing_accuracy || null;
  if (arch.recommended_phase) state.recommendedPhase = arch.recommended_phase;
  if (arch.globex_trading_date_et) state.globexTodayEt = arch.globex_trading_date_et;
}

async function runAutoBriefingSync(silentIfNone = true, force = false) {
  if (state.autoSyncInFlight) return;
  if (!force && !(state.config && state.config.auto_briefing_on_start)) return;
  state.autoSyncInFlight = true;
  try {
    const attempt = async () => {
      const params = new URLSearchParams({
        if_revision: String(state.briefingRev),
        force: force ? "true" : "false",
      });
      return apiFetch(`/api/briefings/auto-sync?${params.toString()}`, { method: "POST" });
    };

    let res;
    try {
      res = await attempt();
    } catch (err) {
      if (err.status === 409) {
        await loadBriefings();
        res = await attempt();
      } else {
        throw err;
      }
    }

    if (res.created_count > 0) {
      await Promise.all([
        loadBriefings(),
        loadModeData("BACKTEST"),
        loadModeData("LIVE-SIM"),
        loadModeData("LIVE"),
        loadJournal(),
      ]);
      updateEditorialBar();
      renderActiveView();
      toast(`Automatisches Briefing ergänzt (${res.created_count} neu).`, "ok");
    } else if (!silentIfNone) {
      toast(res.skipped_reason || "Alle Briefings der letzten Handelstage sind bereits vorhanden.", "ok");
    }
  } catch (err) {
    if (!silentIfNone) {
      toast(`Auto-Briefing fehlgeschlagen: ${err.message}`, "err");
    }
  } finally {
    state.autoSyncInFlight = false;
  }
}

async function loadModeData(mode) {
  const [tradesRes, analyticsRes] = await Promise.all([
    apiFetch(`/api/trades?mode=${encodeURIComponent(mode)}`),
    apiFetch(`/api/analytics?mode=${encodeURIComponent(mode)}`),
  ]);
  state.tradesRev[mode] = tradesRes.revision;
  state.trades[mode] = tradesRes.trades || [];
  state.lockoutToday[mode] = tradesRes.lockout_today;
  state.analytics[mode] = analyticsRes;
}

async function loadJournal() {
  const res = await apiFetch("/api/journal");
  state.journalRev = res.revision;
  state.journalEntries = res.entries || [];
}

async function loadStageVault() {
  state.stageVault = await apiFetch("/api/stage-vault");
}

async function loadLearnProgress() {
  try {
    const res = await apiFetch("/api/learn/progress");
    state.learnRev = res.revision || 0;
    state.learnProgress = res.progress || createEmptyLearnProgress();
  } catch (_) {
    state.learnProgress = state.learnProgress || createEmptyLearnProgress();
  }
}

async function loadReplayPackAndReadiness() {
  try {
    const [pack, readiness] = await Promise.all([
      state.replayPack ? Promise.resolve(state.replayPack) : apiFetch("/api/replay/pack"),
      apiFetch("/api/readiness"),
    ]);
    state.replayPack = pack;
    state.readinessReport = readiness;
  } catch (_) {
    // Ruhiger Fallback
  }
}

async function refreshReplayAndVault() {
  await Promise.all([
    loadModeData("BACKTEST"),
    loadJournal(),
    loadStageVault(),
    loadLearnProgress(),
    loadReplayPackAndReadiness(),
  ]);
  updateEditorialBar();
}

async function saveLearnProgress(nextProgress) {
  try {
    const res = await apiFetch("/api/learn/progress", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        if_revision: state.learnRev,
        progress: nextProgress,
      }),
    });
    state.learnRev = res.revision;
    state.learnProgress = res.progress;
    if (state.readinessReport && state.readinessReport.revisions) {
      state.readinessReport.revisions.learn_progress = res.revision;
    }
  } catch (err) {
    if (err.status === 409) {
      await loadLearnProgress();
      toast("Lernfortschritt wurde synchronisiert, bitte Aktion erneut ausführen.", "err");
      return;
    }
    toast(`Lernfortschritt konnte nicht gespeichert werden: ${err.message}`, "err");
  }
}

function syncPlaybookSwitchLabels() {
  const spec = getPlaybookSpec(state.activePlaybook);
  const desk = document.getElementById("playbook-desktop-label");
  if (desk) desk.textContent = spec.short_label;
  const mob = document.getElementById("playbook-mobile-label");
  if (mob) mob.textContent = spec.short_label;
}

async function loadPlaybooksCatalog() {
  try {
    const res = await apiFetch("/api/playbooks");
    state.playbooksCatalog = Array.isArray(res.playbooks) ? res.playbooks : [];
  } catch (_) {
    state.playbooksCatalog = listPlaybookSpecs().map((spec) => ({
      ...spec,
      stats: {
        completed_modules: 0,
        total_modules: (spec.mandatory_module_ids || []).length,
        mastered_drills: 0,
        total_drills: (spec.mandatory_drill_ids || []).length,
        blind_trades: 0,
        live_sim_trades: 0,
        passed_gates: 0,
        total_gates: 6,
        overall_ready: false,
      },
    }));
  }
  syncPlaybookSwitchLabels();
}

async function switchPlaybook(playbookId) {
  const spec = getPlaybookSpec(playbookId);
  if (spec.status !== "active") {
    toast(`${spec.short_label} folgt in Session 2.`, "ok");
    return;
  }
  setActivePlaybookId(spec.id);
  state.activePlaybook = spec.id;
  state.learnUiState.activeModuleId = spec.mandatory_module_ids[0] || "";
  state.learnUiState.moduleQuizAnswers = {};
  state.learnUiState.drillCategory = "ALL";
  state.learnUiState.drillSessionQueue = null;
  state.learnUiState.drillChosenOption = null;
  state.learnUiState.drillRevealed = false;
  state.replayUiState.setup = spec.primary_setup;
  state.replayUiState.targetRr = spec.default_rr;
  state.replayUiState.sessionId = null;
  state.replayUiState.revealedIndex = 0;
  state.replayUiState.lastResult = null;
  state.replayUiState.orderDirection = null;
  state.replayUiState.pendingNoTrade = false;
  state.replayUiState.noTradeRevealed = false;
  state.replayUiState.crosshairIdx = null;
  state.replayUiState.panOffset = 0;
  state.replayUiState.coachPreviewed = new Set();
  syncPlaybookSwitchLabels();
  await refreshAll();
  toast(`Playbook aktiv: ${spec.name}`, "ok");
}

async function openPlaybookHub() {
  const dialog = document.getElementById("playbook-hub-dialog");
  const listEl = document.getElementById("playbook-hub-list");
  if (!dialog || !listEl) return;
  await loadPlaybooksCatalog();
  clearNode(listEl);

  const items = state.playbooksCatalog.length ? state.playbooksCatalog : listPlaybookSpecs();
  for (const pb of items) {
    const isSelected = pb.id === state.activePlaybook;
    const isComingSoon = pb.status !== "active";
    const st = pb.stats || {};
    const statusBadge = isComingSoon
      ? el("span", { class: "badge", text: "Session 2" })
      : isSelected
        ? el("span", { class: "badge badge-accent", text: "Aktiv" })
        : el("span", { class: "badge badge-pos", text: "Bereit" });

    const btn = el(
      "button",
      {
        type: "button",
        class: `playbook-hub-item ${isSelected ? "is-selected" : ""} ${isComingSoon ? "is-coming-soon" : ""}`,
        disabled: isComingSoon,
        onClick: async () => {
          if (isComingSoon) return;
          dialog.close();
          if (!isSelected) {
            await switchPlaybook(pb.id);
          }
        },
      },
      [
        el("div", { class: "playbook-hub-item-head" }, [
          el("strong", { text: pb.name }),
          statusBadge,
        ]),
        el("p", { class: "muted", text: pb.tagline }),
        el("div", { class: "playbook-hub-meta tabular" }, [
          el("span", {
            text: `Stop ${pb.stop_min_points} bis ${pb.stop_max_points} Pkt.`,
          }),
          el("span", {
            text: isComingSoon
              ? "Kommt in Session 2"
              : `Module ${st.completed_modules || 0}/${st.total_modules || 0} · Blind ${st.blind_trades || 0}/50 · Gates ${st.passed_gates || 0}/${st.total_gates || 6}`,
          }),
        ]),
      ]
    );
    listEl.appendChild(btn);
  }
  dialog.showModal();
}

async function refreshAll() {
  syncPlaybookSwitchLabels();
  await loadHealthAndConfig();
  await Promise.all([
    loadPlaybooksCatalog(),
    loadBriefings(),
    loadModeData("BACKTEST"),
    loadModeData("LIVE-SIM"),
    loadModeData("LIVE"),
    loadJournal(),
    loadStageVault(),
    loadLearnProgress(),
    loadReplayPackAndReadiness(),
  ]);
  updateEditorialBar();
  renderActiveView();
}

function updateEditorialBar() {
  const lineEl = document.getElementById("editorial-status-line");
  const clockEl = document.getElementById("editorial-clock-line");
  const latest = state.briefings[state.briefings.length - 1];

  const activeSpec = getPlaybookSpec(state.activePlaybook);
  const pbPrefix = `[${activeSpec.short_label}] `;

  if (state.activeView === "briefing") {
    if (!latest) {
      lineEl.textContent = `${pbPrefix}Noch kein Briefing geladen. Bereite die heutige NY-Session per Klick vor.`;
    } else if (latest.traffic_light === "RED") {
      lineEl.textContent = `${pbPrefix}Schutzschranke aktiv: Hohes News-Risiko, Hände stillhalten.`;
    } else if (latest.traffic_light === "YELLOW") {
      lineEl.textContent = `${pbPrefix}Erhöhte Vorsicht: Nur perfekte A+ Setups im engen Korridor.`;
    } else {
      const startDe = etClockToBerlin(state.globexTodayEt || state.todayEt, activeSpec.entry_start_et);
      lineEl.textContent = `${pbPrefix}Die Märkte sind strukturiert. Warte ruhig auf dein Setup ab ${startDe} Uhr.`;
    }
  } else if (state.activeView === "live") {
    const lock = state.lockoutToday[state.liveMode];
    lineEl.textContent = (lock && lock.locked)
      ? `${pbPrefix}1-and-Done ausgelöst. Session für heute geschützt geschlossen.`
      : `${pbPrefix}Session-Cockpit (${state.liveMode}) bereit. Erst prüfen, dann Set-and-Forget per Bracket-Order.`;
  } else if (state.activeView === "backtest") {
    const btCount = (state.analytics.BACKTEST && state.analytics.BACKTEST.summary.complete_trades) || 0;
    const goal = btCount >= 50 ? 100 : 50;
    lineEl.textContent = `${pbPrefix}Hypothesen-Labor: ${btCount} von ${goal} abgeschlossenen Backtest-Trades erfasst.`;
  } else if (state.activeView === "journal") {
    lineEl.textContent = `${pbPrefix}Prozess vor Ergebnis. Jeder saubere No-Trade zählt als voller Disziplin-Sieg.`;
  } else if (state.activeView === "learn") {
    const g1 = computeTheoryGateSummary(state.learnProgress, state.activePlaybook);
    lineEl.textContent = g1.passed
      ? `${pbPrefix}Gate 1 bestanden: Alle ${g1.totalModules} Module und Pflicht-Drills sitzen sicher.`
      : `${pbPrefix}Akademie: ${g1.completedModules}/${g1.totalModules} Module, ${g1.masteredDrills}/${g1.totalDrills} Drills beherrscht (${g1.dueDrills} fällig).`;
  } else if (state.activeView === "replay") {
    const r = state.readinessReport;
    lineEl.textContent = r && r.overall_ready
      ? `${pbPrefix}Alle 6 Readiness-Gates erfüllt: Du bist bereit für Phase 2 (Live-Sim).`
      : `${pbPrefix}Replay-Trainer (${state.replayUiState.mode === "BLIND" ? "Blind-Prüfung" : "Geführter Coach"}): ${r ? r.passed_gates : 0}/6 Phase-2-Gates erfüllt.`;
  } else {
    lineEl.textContent = `${pbPrefix}Objektive Aufstiegs-Gates und ehrliche Risiko-Simulation.`;
  }

  const winNow = getBerlinSessionWindows(state.globexTodayEt || state.todayEt);
  const pbStartDe = etClockToBerlin(state.globexTodayEt || state.todayEt, activeSpec.entry_start_et);
  const pbEndDe = etClockToBerlin(state.globexTodayEt || state.todayEt, activeSpec.time_stop_et);
  const nowBerlin = new Date().toLocaleTimeString("de-DE", {
    timeZone: "Europe/Berlin",
    hour: "2-digit",
    minute: "2-digit",
  });
  clockEl.textContent = `${nowBerlin}\u00A0${winNow.tz_label} · Fenster ${pbStartDe} bis ${pbEndDe}${winNow.is_dst_mismatch ? " · DST -1 Std." : ""}`;

  // 1-Zeilen-Stufen-Kompass (Stufe 0 -> Stufe 1)
  const compassEl = document.getElementById("stage-compass-pill");
  if (compassEl) {
    const r = state.readinessReport;
    if (r) {
      compassEl.hidden = false;
      compassEl.className = `stage-compass-pill tabular ${r.overall_ready ? "is-ready" : ""}`;
      compassEl.textContent = r.overall_ready
        ? "6/6 Gates erfüllt · Bereit für Stufe 1 (Live-Sim am PC)"
        : `Stufe 0 · ${r.passed_gates}/6 Gates · ${r.blind_trade_count}/50 Blind-Trades`;
      compassEl.onclick = () => {
        state.replayUiState.subTab = "readiness";
        setView("replay");
      };
    } else {
      compassEl.hidden = true;
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Wiederverwendbare UI-Bausteine (Chips, Paste-Zone ohne Verlust, SVG-Chart) */
/* -------------------------------------------------------------------------- */

function buildChipSelector(selectedSet, extraKnownChips = [], onChange = null) {
  const allChips = [...DEFAULT_EMOTION_CHIPS];
  for (const c of extraKnownChips) {
    if (c && !allChips.includes(c)) allChips.push(c);
  }
  const wrap = el("div", { class: "stack", style: "gap:8px" });
  const chipBox = el("div", { class: "chip-wrap" });
  let showCustom = false;

  const customRow = el("div", { style: "display:none;gap:8px;align-items:center;" });
  const customInput = el("input", {
    type: "text",
    placeholder: "Eigenen Gefühls-Chip oder Ausdruck ergänzen ...",
    "aria-label": "Eigenen Gefühls-Chip ergänzen",
    maxlength: 40,
  });

  const renderChips = () => {
    clearNode(chipBox);
    for (const chip of allChips) {
      const active = selectedSet.has(chip);
      chipBox.appendChild(
        el("button", {
          type: "button",
          class: `chip-btn${active ? " is-selected" : ""}`,
          "aria-pressed": String(active),
          text: chip,
          onClick: () => {
            if (selectedSet.has(chip)) selectedSet.delete(chip);
            else selectedSet.add(chip);
            renderChips();
            if (onChange) onChange();
          },
        })
      );
    }
    chipBox.appendChild(
      el("button", {
        type: "button",
        class: `chip-btn${showCustom ? " is-selected" : ""}`,
        "aria-expanded": String(showCustom),
        text: showCustom ? "Schließen" : "+ Eigener",
        onClick: () => {
          showCustom = !showCustom;
          customRow.style.display = showCustom ? "flex" : "none";
          renderChips();
          if (showCustom) customInput.focus();
        },
      })
    );
  };
  renderChips();

  const addBtn = el("button", {
    type: "button",
    class: "btn btn-sm btn-nowrap",
    text: "Chip +",
    onClick: () => {
      const val = customInput.value.trim();
      if (!val) return;
      if (!allChips.includes(val)) allChips.push(val);
      selectedSet.add(val);
      customInput.value = "";
      renderChips();
      if (onChange) onChange();
    },
  });
  customRow.appendChild(customInput);
  customRow.appendChild(addBtn);

  wrap.appendChild(chipBox);
  wrap.appendChild(customRow);
  return wrap;
}

function buildPasteZone(getCurrentShot, setShot) {
  const zone = el("div", {
    class: "paste-zone",
    tabindex: "0",
    "aria-label": "Screenshot per Strg+V einfügen oder Bild wählen",
  });

  const renderInner = () => {
    clearNode(zone);
    const currentShotId = getCurrentShot();
    const left = el("div", { class: "stack", style: "gap:4px" }, [
      el("strong", { class: "small", text: "Chart-Screenshot (einfach Strg+V drücken)" }),
      el("span", {
        class: "small muted",
        text: currentShotId
          ? `Angehängt: ${currentShotId}`
          : "Funktioniert überall in dieser Ansicht, komprimiert automatisch unter 5 MB.",
      }),
    ]);

    const right = el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" });
    if (currentShotId) {
      right.appendChild(
        el(
          "button",
          {
            type: "button",
            class: "paste-preview-btn",
            "aria-label": "Screenshot in Großansicht öffnen",
            onClick: () => openLightbox(currentShotId),
          },
          [
            el("img", {
              class: "paste-preview",
              src: `/api/screenshots/${encodeURIComponent(currentShotId)}`,
              alt: "Trade Screenshot Vorschau",
            }),
          ]
        )
      );
      right.appendChild(
        el("button", {
          type: "button",
          class: "btn btn-sm",
          text: "Entfernen",
          onClick: () => {
            setShot(null);
            renderInner();
          },
        })
      );
    }

    const fileInput = el("input", {
      type: "file",
      accept: "image/png,image/jpeg,image/webp",
      hidden: true,
      onChange: async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          toast("Screenshot wird komprimiert und gespeichert ...", "ok");
          const id = await uploadClipboardImage(file);
          setShot(id);
          renderInner();
          toast("Screenshot angehängt.", "ok");
        } catch (err) {
          toast(`Upload fehlgeschlagen: ${err.message}`, "err");
        } finally {
          fileInput.value = "";
        }
      },
    });
    right.appendChild(fileInput);
    right.appendChild(
      el("button", {
        type: "button",
        class: "btn btn-sm btn-nowrap",
        text: "Bild wählen",
        onClick: () => fileInput.click(),
      })
    );

    zone.appendChild(left);
    zone.appendChild(right);
  };

  renderInner();

  // Registriere aktiven Paste-Handler fuer Strg+V ohne Full-View-Rerender
  state.activePasteCallback = (shotId) => {
    setShot(shotId);
    renderInner();
  };

  return zone;
}

function buildHypothesisChart(series) {
  const wrap = el("div", { class: "chart-wrap" });
  if (!series || series.length === 0) {
    wrap.appendChild(
      el("p", {
        class: "muted small",
        text: "Noch keine abgeschlossenen Backtest-Trades mit Stop-Distanz vorhanden. Logge den ersten Trade für die Live-Vergleichskurven.",
      })
    );
    return wrap;
  }

  // Ursprungspunkt (0, 0) voranstellen, damit auch 1 Trade sofort eine sichtbare Linie zeichnet
  const plotSeries = [
    { actual_cum_r: "0", h_1_5r_cum_r: "0", h_2_0r_cum_r: "0", h_be_cum_r: "0" },
    ...series,
  ];

  const W = 760;
  const H = 220;
  const padL = 46;
  const padR = 18;
  const padT = 16;
  const padB = 26;

  const keys = [
    { field: "h_1_5r_cum_r", label: "1,5:1 Ziel", color: "var(--accent)" },
    { field: "h_2_0r_cum_r", label: "2,0:1 Ziel", color: "var(--positive)" },
    { field: "h_be_cum_r", label: "Break-Even (bei +1 R)", color: "var(--warning)" },
    { field: "actual_cum_r", label: "Tatsächlich (Netto R)", color: "var(--text-secondary)" },
  ];

  const allVals = [0];
  for (const pt of plotSeries) {
    for (const k of keys) allVals.push(Number(pt[k.field]));
  }
  let minY = Math.min(...allVals);
  let maxY = Math.max(...allVals);
  if (minY === maxY) {
    minY -= 1;
    maxY += 1;
  } else {
    const margin = (maxY - minY) * 0.12;
    minY -= margin;
    maxY += margin;
  }

  const xFor = (idx) => padL + (idx / (plotSeries.length - 1)) * (W - padL - padR);
  const yFor = (val) => padT + ((maxY - val) / (maxY - minY)) * (H - padT - padB);

  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    style: "width:100%;height:auto;display:block;",
    role: "img",
    "aria-label": "Hypothesen Vergleichskurven in R",
  });

  const zeroY = yFor(0);
  svg.appendChild(
    svgEl("line", {
      x1: padL,
      y1: zeroY,
      x2: W - padR,
      y2: zeroY,
      stroke: "currentColor",
      "stroke-opacity": "0.24",
      "stroke-dasharray": "4 4",
      "stroke-width": "1",
    })
  );

  for (const tickVal of [maxY, 0, minY]) {
    const ty = yFor(tickVal);
    const lbl = svgEl("text", {
      x: padL - 6,
      y: ty + 4,
      "text-anchor": "end",
      fill: "currentColor",
      "fill-opacity": "0.65",
      "font-size": "10",
      stroke: "none",
    });
    lbl.textContent = `${tickVal.toFixed(1)}R`;
    svg.appendChild(lbl);
  }

  for (const k of keys) {
    const pts = plotSeries
      .map((pt, i) => `${xFor(i).toFixed(1)},${yFor(Number(pt[k.field])).toFixed(1)}`)
      .join(" ");
    svg.appendChild(
      svgEl("polyline", {
        points: pts,
        fill: "none",
        stroke: k.color,
        "stroke-width": k.field === "actual_cum_r" ? "1.6" : "2.3",
        "stroke-dasharray": k.field === "actual_cum_r" ? "5 3" : "none",
      })
    );
    // Endpunkt-Marker fuer sofortige Ablesbarkeit
    const lastIdx = plotSeries.length - 1;
    svg.appendChild(
      svgEl("circle", {
        cx: xFor(lastIdx).toFixed(1),
        cy: yFor(Number(plotSeries[lastIdx][k.field])).toFixed(1),
        r: "3.2",
        fill: k.color,
        stroke: "none",
      })
    );
  }

  wrap.appendChild(svg);

  const legend = el("div", { class: "chart-legend" });
  const lastPt = series[series.length - 1];
  for (const k of keys) {
    const endVal = fmtNum(lastPt[k.field], "\u00A0R");
    legend.appendChild(
      el("span", { class: "legend-item tabular" }, [
        el("span", { class: "legend-swatch", style: `background:${k.color}` }),
        `${k.label}: `,
        el("strong", { text: endVal }),
      ])
    );
  }
  wrap.appendChild(legend);
  return wrap;
}

function buildTradeListCard(t, mode, onChanged) {
  const isEnriching = state.pendingEnrichId[mode] === t.id;
  const cardChildren = [
    el("div", { class: "entry-top" }, [
      el("div", {}, [
        el("strong", { class: "tabular", text: `${t.trading_date} · ${t.direction} (${t.setup})` }),
        t.status === "NEEDS_ENRICHMENT"
          ? el("span", { class: "pill pill-warn", style: "margin-left:8px;", text: "Stop nachtragen" })
          : null,
      ]),
      el("span", {
        class: `pill ${t.net_pnl_usd_cents >= 0 ? "pill-pos" : "pill-neg"} tabular`,
        text: `${fmtPtsFromTicks(t.pnl_ticks)} · ${fmtUsd(t.net_pnl_usd_cents)}`,
      }),
    ]),
    el("div", { class: "small muted tabular" }, [
      `Stop: ${t.stop_ticks ? fmtPtsFromTicks(t.stop_ticks) : "offen"} · Net R: ${t.r_metrics && t.r_metrics.net_r ? fmtNum(t.r_metrics.net_r, "\u00A0R") : "n/a"} · Note ${t.process_grade}`,
    ]),
    t.briefing_context
      ? el("div", {
          class: "small muted tabular",
          text: `Briefing: ${LIGHT_LABELS[t.briefing_context.traffic_light] || t.briefing_context.traffic_light} · ATR ${t.briefing_context.atr_consumed_pct !== null && t.briefing_context.atr_consumed_pct !== undefined ? fmtNum(t.briefing_context.atr_consumed_pct, "\u00A0%") : "n/a"} · ${t.briefing_context.trend_alignment}`,
        })
      : null,
    t.guardrail_warning
      ? el("div", { class: "small warn", text: `Hinweis: ${t.guardrail_warning}` })
      : null,
    t.notes ? el("div", { class: "small", text: t.notes }) : null,
  ];

  const actionRow = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;" });
  if (t.status === "NEEDS_ENRICHMENT") {
    actionRow.appendChild(
      el("button", {
        type: "button",
        class: "btn btn-sm btn-primary",
        text: isEnriching ? "Schließen" : "Stop & Hypothesen ergänzen",
        onClick: () => {
          state.pendingEnrichId[mode] = isEnriching ? null : t.id;
          renderActiveView();
        },
      })
    );
  }
  if (t.screenshot_id) {
    actionRow.appendChild(
      el("button", {
        type: "button",
        class: "btn btn-sm",
        text: "Chart-Bild",
        onClick: () => openLightbox(t.screenshot_id),
      })
    );
  }
  actionRow.appendChild(
    el("button", {
      type: "button",
      class: "btn btn-sm btn-danger",
      text: "Löschen",
      onClick: () => {
        askConfirm(
          "Trade wirklich löschen?",
          `Der Trade vom ${t.trading_date} (${t.direction}, ${fmtUsd(t.net_pnl_usd_cents)}) wird endgültig aus ${mode} entfernt.`,
          async () => {
            try {
              await apiFetch(`/api/trades/${encodeURIComponent(t.id)}?mode=${encodeURIComponent(mode)}`, {
                method: "DELETE",
                headers: { "If-Match": String(state.tradesRev[mode]) },
              });
              await onChanged();
              toast("Trade gelöscht.", "ok");
            } catch (err) {
              if (err.status === 409) {
                await onChanged();
                toast("Revision war veraltet, Daten neu geladen.", "err");
              } else {
                toast(`Löschen fehlgeschlagen: ${err.message}`, "err");
              }
            }
          }
        );
      },
    })
  );
  cardChildren.push(actionRow);

  if (isEnriching) {
    const enStop = el("input", { type: "number", step: "0.25", min: "1", value: "20" });
    const en15 = el("input", { type: "checkbox", checked: t.net_pnl_usd_cents > 0 });
    const en20 = el("input", {
      type: "checkbox",
      checked: t.net_pnl_usd_cents > 0,
      onChange: () => {
        if (en20.checked) en15.checked = true;
      },
    });
    en15.addEventListener("change", () => {
      if (!en15.checked) en20.checked = false;
    });
    const enBe = el("input", { type: "checkbox" });
    cardChildren.push(
      el("div", { class: "panel", style: "margin-top:6px;" }, [
        el("div", { class: "form-grid" }, [
          el("label", { class: "field" }, [el("span", { text: "Stop (Punkte)" }), enStop]),
          el("div", { class: "field" }, [
            el("span", { text: "Hypothesen" }),
            el("div", { class: "check-list" }, [
              el("label", { class: "check-item" }, [en15, el("span", { text: "1,5 R erreicht" })]),
              el("label", { class: "check-item" }, [en20, el("span", { text: "2,0 R erreicht" })]),
              el("label", { class: "check-item" }, [enBe, el("span", { text: "BE Stop" })]),
            ]),
          ]),
        ]),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-primary",
          style: "margin-top:8px;",
          text: "Speichern & COMPLETE setzen",
          onClick: async () => {
            const ticks = Math.round(parseNum(enStop.value, 0) * 4);
            if (ticks <= 0) {
              toast("Bitte eine gültige Stop-Distanz größer 0 angeben.", "err");
              return;
            }
            try {
              await apiFetch(`/api/trades/${encodeURIComponent(t.id)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  if_revision: state.tradesRev[mode],
                  mode,
                  stop_ticks: ticks,
                  hypotheses: {
                    hit_1_5r: en15.checked,
                    hit_2_0r: en20.checked,
                    be_stopped_out: enBe.checked,
                  },
                }),
              });
              state.pendingEnrichId[mode] = null;
              await onChanged();
              toast("Trade vervollständigt.", "ok");
            } catch (err) {
              if (err.status === 409) {
                await onChanged();
                toast("Revision war veraltet, Daten neu geladen.", "err");
              } else {
                toast(`Nachpflege fehlgeschlagen: ${err.message}`, "err");
              }
            }
          },
        }),
      ])
    );
  }

  return el("div", { class: "entry-card" }, cardChildren);
}

function buildRegimeAnalyticsPanel(regimeData, modeLabel) {
  if (!regimeData) return null;

  const renderBucketRows = (bucketMap, labelMap) =>
    Object.entries(labelMap).map(([key, label]) => {
      const b = bucketMap && bucketMap[key] ? bucketMap[key] : { trades: 0, sample_sufficient: false, win_rate_pct: "0.00", expectancy_r: null, net_pnl_usd_cents: 0, no_trade_count: 0 };
      const lowTag = b.trades > 0 && !b.sample_sufficient ? " (< 15 T)" : "";
      const rightTxt =
        b.trades > 0
          ? `${b.trades} T${lowTag} · ${fmtNum(b.win_rate_pct, "\u00A0%")} · ${b.expectancy_r !== null ? fmtNum(b.expectancy_r, "\u00A0R") : "n/a"} · ${fmtUsd(b.net_pnl_usd_cents)}${b.no_trade_count > 0 ? ` · ${b.no_trade_count} NT` : ""}`
          : b.no_trade_count > 0
            ? `0 T · ${b.no_trade_count} No-Trade`
            : "0 Trades";
      return el("div", { class: "data-row" }, [
        el("span", { class: "small muted", text: label }),
        el("strong", { class: "small tabular", text: rightTxt }),
      ]);
    });

  const atrWarnLabel = fmtNum(regimeData.atr_warn_threshold_pct || "70", "\u00A0%");
  const rc = regimeData.review_calibration || {};
  const reviewSummaryText =
    rc.total_reviewed > 0
      ? `${rc.total_reviewed} bewertet (${rc.accurate} Passte · ${rc.partial} Teilweise · ${rc.missed} Daneben${rc.accuracy_pct !== null ? ` · ${fmtNum(rc.accuracy_pct, "\u00A0%")} Treffer` : ""})`
      : "Noch keine Briefing-Bewertungen gespeichert.";

  return el("div", { class: "panel secondary-focus", style: "margin-top:16px;" }, [
    el("div", { class: "panel-head" }, [
      el("h2", { class: "panel-title", text: `Performance nach Briefing-Regime (${modeLabel})` }),
      el("span", {
        class: "small muted tabular",
        text: `${regimeData.linked_trades_count || 0} verknüpft · ${regimeData.unlinked_trades_count || 0} ohne Briefing`,
      }),
    ]),
    el("div", { class: "regime-grid" }, [
      el("div", { class: "entry-card" }, [
        el("strong", { class: "small", text: "Nach Tages-Ampel" }),
        el(
          "div",
          { class: "data-list" },
          renderBucketRows(regimeData.by_traffic_light, {
            GREEN: "GRÜN (Regulär)",
            YELLOW: "GELB (Vorsicht)",
            RED: "ROT (Schutzschranke)",
          })
        ),
      ]),
      el("div", { class: "entry-card" }, [
        el("strong", { class: "small", text: "Nach ATR-Verbrauch vor Open" }),
        el(
          "div",
          { class: "data-list" },
          renderBucketRows(regimeData.by_atr_bucket, {
            LOW_UNDER_40: "Unter 40 %",
            MID_40_TO_70: `40 % bis ${atrWarnLabel}`,
            HIGH_70_PLUS: `Ab ${atrWarnLabel}`,
            UNKNOWN: "Ohne Intraday-ATR",
          })
        ),
      ]),
      el("div", { class: "entry-card" }, [
        el("strong", { class: "small", text: "Nach Trend-Ausrichtung (M/W/T)" }),
        el(
          "div",
          { class: "data-list" },
          renderBucketRows(regimeData.by_trend_alignment, {
            ALIGNED_BULL: "Einheitlich Bullish",
            ALIGNED_BEAR: "Einheitlich Bärisch",
            MIXED: "Gemischt (Widerspruch)",
            NEUTRAL: "Neutral / Seitwärts",
          })
        ),
      ]),
      el("div", { class: "entry-card" }, [
        el("strong", { class: "small", text: "US-News & Briefing-Trefferquote" }),
        el(
          "div",
          { class: "data-list" },
          renderBucketRows(regimeData.by_news_day, {
            HIGH_IMPACT_NEWS: "High-Impact News-Tag",
            REGULAR_DAY: "Regulärer Handelstag",
          })
        ),
        el("div", { class: "small muted tabular", style: "margin-top:6px;", text: reviewSummaryText }),
      ]),
    ]),
    regimeData.one_regime_warning
      ? el("div", { class: "entry-card", style: "margin-top:12px;border-color:var(--warning);" }, [
          el("strong", { class: "small warn", text: "Ein-Regime-Warnung" }),
          el("span", { class: "small", text: regimeData.one_regime_warning }),
        ])
      : null,
    regimeData.calibration_hints && regimeData.calibration_hints.length
      ? el("div", { style: "margin-top:12px;padding-top:10px;border-top:1px solid var(--border-hairline);" }, [
          el("div", { class: "small muted", style: "margin-bottom:6px;", text: "Kalibrierungs-Hinweise" }),
          el(
            "div",
            { class: "data-list" },
            regimeData.calibration_hints.map((h) =>
              el("div", { class: "data-row" }, [el("span", { class: "small", text: h })])
            )
          ),
        ])
      : null,
  ]);
}

function buildValidationHygienePanel(hygiene, modeLabel) {
  if (!hygiene) return null;

  const sampleLabels = {
    INSUFFICIENT_SAMPLE: "Zu klein (< 30)",
    EARLY_SIGNAL: "Frühe Tendenz (30 bis 49)",
    BASELINE_READY: "Basis erreicht (50+)",
  };
  const tVerdictLabels = {
    INSUFFICIENT: "ab 30 R-Trades",
    NOISE_RISK: "Rausch-Risiko (< 2,0)",
    PROMISING: "Solide (2,0 bis 3,0)",
    ROBUST: "Robust (>= 3,0)",
  };
  const stress = hygiene.cost_stress_2x || {};
  const oos = hygiene.oos_split || {};
  const stressPillCls =
    stress.edge_survives_stress === true
      ? "pill-pos"
      : stress.edge_survives_stress === false
        ? "pill-neg"
        : "pill-neutral";
  const stressPillText =
    stress.edge_survives_stress === true
      ? "Edge hält"
      : stress.edge_survives_stress === false
        ? "Kostensensitiv"
        : "n/a";

  const oosValText = oos.available
    ? `${oos.in_sample && oos.in_sample.expectancy_r !== null ? fmtNum(oos.in_sample.expectancy_r, "\u00A0R") : "n/a"} vs. ${oos.out_of_sample && oos.out_of_sample.expectancy_r !== null ? fmtNum(oos.out_of_sample.expectancy_r, "\u00A0R") : "n/a"}`
    : `ab ${oos.min_trades_required || 20} Trades`;

  const warningsList = (hygiene.warnings || []).map((w) => {
    const sevCls = w.severity === "CRITICAL" ? "pill-neg" : w.severity === "WARN" ? "pill-warn" : "pill-neutral";
    return el("div", { class: "data-row" }, [
      el("span", { class: "small", text: w.message }),
      el("span", { class: `pill ${sevCls}`, text: w.severity }),
    ]);
  });

  return el("div", { class: "panel secondary-focus", style: "margin-top:16px;" }, [
    el("div", { class: "panel-head" }, [
      el("h2", { class: "panel-title", text: `Statistik- & Backtest-Hygiene (${modeLabel})` }),
      el("span", { class: "small muted", text: "Schutz gegen Overfitting & Scheinkanten" }),
    ]),
    el("div", { class: "kpi-row" }, [
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Stichprobe" }),
        el("span", { class: "kpi-val tabular", text: `${hygiene.sample_size} / 50 Trades` }),
        el("span", { class: "small muted", text: sampleLabels[hygiene.sample_status] || hygiene.sample_status }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "t-Statistik (Signifikanz)" }),
        el("span", {
          class: `kpi-val tabular ${hygiene.t_stat_verdict === "ROBUST" ? "pos" : hygiene.t_stat_verdict === "NOISE_RISK" ? "neg" : ""}`,
          text: hygiene.t_stat !== null ? fmtNum(hygiene.t_stat) : "n/a",
        }),
        el("span", { class: "small muted", text: tVerdictLabels[hygiene.t_stat_verdict] || "" }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "2x-Kosten & Slippage" }),
        el("span", {
          class: `kpi-val tabular ${stress.edge_survives_stress === true ? "pos" : stress.edge_survives_stress === false ? "neg" : ""}`,
          text: stress.stressed_expectancy_r !== null && stress.stressed_expectancy_r !== undefined
            ? fmtNum(stress.stressed_expectancy_r, "\u00A0R")
            : "n/a",
        }),
        el("span", { class: `pill ${stressPillCls}`, style: "justify-self:start;", text: stressPillText }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Out-of-Sample (70/30) & Durststrecke" }),
        el("span", { class: `kpi-val tabular ${oos.degradation_warning ? "neg" : ""}`, text: oosValText }),
        el("span", {
          class: "small muted tabular",
          text: `Max. ${hygiene.max_trades_under_water || 0} Trades unter Hoch`,
        }),
      ]),
    ]),
    warningsList.length
      ? el("div", { class: "data-list" }, warningsList)
      : el("p", { class: "small pos", style: "margin:0;", text: "Alle Statistik- und Kosten-Prüfungen unauffällig." }),
  ]);
}

/* -------------------------------------------------------------------------- */
/* View 1: Pre-Market-Briefing, Archiv & 1-Klick-Tages-Feedback               */
/* -------------------------------------------------------------------------- */

function renderBriefingView() {
  state.activePasteCallback = null;
  const root = document.getElementById("view-briefing");
  clearNode(root);

  const archiveDays = state.briefingArchive || [];
  const newestArchiveDay = archiveDays[0] || null;
  let dayEntry = state.selectedBriefingDate
    ? archiveDays.find((d) => d.trading_date === state.selectedBriefingDate) || newestArchiveDay
    : newestArchiveDay;

  let displayed = null;
  if (dayEntry) {
    if (state.selectedBriefingId) {
      displayed = state.briefings.find(
        (b) => b.id === state.selectedBriefingId && b.trading_date === dayEntry.trading_date
      ) || null;
    }
    if (!displayed) {
      displayed =
        state.briefings.find((b) => b.id === dayEntry.primary_briefing.id) ||
        dayEntry.primary_briefing;
    }
  } else {
    displayed = state.briefings[state.briefings.length - 1] || null;
  }

  const isHistoricalView = Boolean(
    dayEntry && newestArchiveDay && dayEntry.trading_date !== newestArchiveDay.trading_date
  );

  const phaseSwitch = el(
    "div",
    { class: "segmented" },
    [
      ["PRE_MARKET", "Pre-Market"],
      ["OPEN_PULSE", "Open-Pulse"],
      ["LIVE_DESKTOP", "Live 16:00"],
    ].map(([code, lbl]) =>
      el("button", {
        type: "button",
        class: `seg-btn${state.briefingPhase === code ? " is-active" : ""}`,
        "aria-pressed": String(state.briefingPhase === code),
        text: lbl,
        onClick: () => {
          state.briefingPhase = code;
          renderBriefingView();
        },
      })
    )
  );

  const manualInput = el("input", {
    type: "text",
    placeholder: "Optionale TradingView-Levels (z. B. 21150, 20980)",
    "aria-label": "Optionale eigene TradingView-Levels",
    style: "max-width:260px;",
  });

  const refreshBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Briefing aktualisieren",
    onClick: async () => {
      try {
        const params = new URLSearchParams({
          if_revision: String(state.briefingRev),
          phase: state.briefingPhase,
        });
        if (manualInput.value.trim()) {
          params.set("manual_levels", manualInput.value.trim());
        }
        const res = await apiFetch(`/api/briefings/generate?${params.toString()}`, { method: "POST" });
        state.selectedBriefingDate = res.briefing.trading_date;
        state.selectedBriefingId = res.briefing.id;
        await Promise.all([
          loadBriefings(),
          loadModeData("BACKTEST"),
          loadModeData("LIVE-SIM"),
          loadModeData("LIVE"),
        ]);
        updateEditorialBar();
        renderBriefingView();
        toast("Frisches Markt-Briefing erstellt.", "ok");
      } catch (err) {
        if (err.status === 409) {
          await loadBriefings();
          renderBriefingView();
          toast("Briefing wurde parallel aktualisiert, Stand neu geladen.", "err");
        } else {
          toast(`Briefing-Fehler: ${err.message}`, "err");
        }
      }
    },
  });

  const standalone = isStandalonePwa();
  const actions = standalone ? [] : [phaseSwitch, manualInput, refreshBtn];
  if (displayed && !standalone) {
    actions.push(
      el("a", {
        class: "btn btn-sm secondary-focus",
        href: "./api/briefings/latest/markdown",
        target: "_blank",
        rel: "noopener",
        text: "Markdown",
      }),
      el("a", {
        class: "btn btn-sm secondary-focus",
        href: "./api/briefings/latest/html",
        target: "_blank",
        rel: "noopener",
        text: "Mobile-Ansicht",
      })
    );
  }

  root.appendChild(
    el("div", { class: "view-header" }, [
      el("h1", { id: "nav-briefing-title", text: "Pre-Market-Briefing" }),
      el("div", { class: "header-actions" }, actions),
    ])
  );

  if (isHistoricalView && dayEntry) {
    root.appendChild(
      el("div", { class: "context-banner" }, [
        el("span", {
          class: "small tabular",
          text: `Archiv-Ansicht für Handelstag ${dayEntry.trading_date} (Phasen und Session-Ergebnis dieses Tages)`,
        }),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-primary",
          text: "Zurück zu Heute",
          onClick: () => {
            state.selectedBriefingDate = null;
            state.selectedBriefingId = null;
            renderBriefingView();
          },
        }),
      ])
    );
  }

  if (!displayed) {
    root.appendChild(
      el("div", { class: "panel", style: "margin-bottom:16px;" }, [
        el("p", {
          text: standalone
            ? "Im Offline-Handy-Modus liegt noch kein aktuelles Tages-Briefing vor. Dein tägliches 15:15-/15:40-Uhr-Briefing kommt per Telegram, und deine Stufe-0-Übungen findest du direkt unter Replay & Lernen."
            : "Es liegt noch kein Briefing vor. Klicke oben auf \"Briefing aktualisieren\" oder prüfe fehlende Handelstage im Archiv.",
        }),
        standalone
          ? el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;" }, [
              el("button", {
                type: "button",
                class: "btn btn-primary",
                text: "Zum Replay-Trainer",
                onClick: () => setView("replay"),
              }),
              el("button", {
                type: "button",
                class: "btn",
                text: "Ins Mobile-Journal",
                onClick: () => setView("journal"),
              }),
            ])
          : null,
      ])
    );
  } else {
    const briefWin = getBerlinSessionWindows(displayed.trading_date || state.todayEt);
    const lightPillClass =
      displayed.traffic_light === "GREEN"
        ? "pill-pos"
        : displayed.traffic_light === "RED"
          ? "pill-neg"
          : "pill-warn";
    const lightLabel =
      displayed.traffic_light === "GREEN"
        ? "GRÜN: Reguläre Session"
        : displayed.traffic_light === "RED"
          ? "ROT: Hände stillhalten"
          : "GELB: Erhöhte Vorsicht";

    const atrWarnThreshold = Number((state.config && state.config.briefing_atr_warn_pct) || 70);
    const atrPct =
      displayed.atr_consumed_pct !== null
        ? Math.min(100, Math.max(0, Number(displayed.atr_consumed_pct)))
        : 0;
    const atrFillClass = atrPct >= atrWarnThreshold ? "is-warn" : "is-pos";

    const phasePillsRow =
      dayEntry && dayEntry.phases && dayEntry.phases.length > 1
        ? el(
            "div",
            { style: "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;" },
            dayEntry.phases.map((p) =>
              el("button", {
                type: "button",
                class: `btn btn-sm${p.id === displayed.id ? " btn-primary" : ""}`,
                text: `${PHASE_LABELS[p.phase] || p.phase} (${ORIGIN_LABELS[p.generation_origin] || p.generation_origin})`,
                onClick: () => {
                  state.selectedBriefingDate = dayEntry.trading_date;
                  state.selectedBriefingId = p.id;
                  renderBriefingView();
                },
              })
            )
          )
        : null;

    const trendCells = [
      ["Monat", displayed.trends.monthly],
      ["Woche", displayed.trends.weekly],
      ["Tag", displayed.trends.daily],
    ].map(([lbl, dir]) =>
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: lbl }),
        el("span", {
          class: `kpi-val ${dir === "BULL" ? "pos" : dir === "BEAR" ? "neg" : "muted"}`,
          text: dir,
        }),
      ])
    );

    const levelRows = [
      el("div", { class: "data-row" }, [
        el("span", {
          class: "muted",
          text: `Asia-Session (${briefWin.asia_start} bis ${briefWin.eu_start} ${briefWin.tz_label})`,
        }),
        el("strong", {
          class: "tabular",
          text: `${fmtNum(displayed.levels.asia_low)} / ${fmtNum(displayed.levels.asia_high)}`,
        }),
      ]),
      el("div", { class: "data-row" }, [
        el("span", {
          class: "muted",
          text: `London/EU-Session (${briefWin.eu_start} bis ${briefWin.ny_open} ${briefWin.tz_label})`,
        }),
        el("strong", {
          class: "tabular",
          text: `${fmtNum(displayed.levels.eu_low)} / ${fmtNum(displayed.levels.eu_high)}`,
        }),
      ]),
      el("div", { class: "data-row" }, [
        el("span", { class: "muted", text: "Vortag PDL / PDH" }),
        el("strong", {
          class: "tabular",
          text: `${fmtNum(displayed.levels.pdl)} / ${fmtNum(displayed.levels.pdh)}`,
        }),
      ]),
      el("div", { class: "data-row" }, [
        el("span", { class: "muted", text: "Letzter Kurs / ATR14 (Daily)" }),
        el("strong", {
          class: "tabular",
          text: `${fmtNum(displayed.levels.last_price)} · ${fmtNum(displayed.atr14_daily_points, "\u00A0Pkt.")}`,
        }),
      ]),
      el("div", { class: "data-row" }, [
        el("span", { class: "muted", text: "5m-ATR(14) Stop-Vorwarnung" }),
        el("strong", {
          class: `tabular ${
            displayed.atr5m_stop_status === "CRITICAL_SKIP_RISK"
              ? "neg"
              : displayed.atr5m_stop_status === "WIDE_WARNING"
                ? "warn"
                : "pos"
          }`,
          text:
            displayed.atr5m_points !== null && displayed.atr5m_points !== undefined
              ? `${fmtNum(displayed.atr5m_points, "\u00A0Pkt.")} · ${fmtAtr5mStatusDe(displayed.atr5m_stop_status)}`
              : "n/a",
        }),
      ]),
    ];
    if (displayed.free_space) {
      levelRows.push(
        el("div", { class: "data-row" }, [
          el("span", { class: "muted", text: "Freier Platz Long (oben)" }),
          el("strong", {
            class: `tabular ${
              displayed.free_space.long.status === "BLOCKED"
                ? "neg"
                : displayed.free_space.long.status === "TIGHT"
                  ? "warn"
                  : "pos"
            }`,
            text: fmtFreeSpaceDe(displayed.free_space.long),
          }),
        ]),
        el("div", { class: "data-row" }, [
          el("span", { class: "muted", text: "Freier Platz Short (unten)" }),
          el("strong", {
            class: `tabular ${
              displayed.free_space.short.status === "BLOCKED"
                ? "neg"
                : displayed.free_space.short.status === "TIGHT"
                  ? "warn"
                  : "pos"
            }`,
            text: fmtFreeSpaceDe(displayed.free_space.short),
          }),
        ])
      );
    }
    if (displayed.levels.manual_levels && displayed.levels.manual_levels.length) {
      levelRows.push(
        el("div", { class: "data-row" }, [
          el("span", { class: "muted", text: "Eigene TradingView-Levels" }),
          el("strong", { class: "tabular", text: displayed.levels.manual_levels.join(" · ") }),
        ])
      );
    }

    const leftCol = el("div", { class: "stack" }, [
      el("div", { class: "panel" }, [
        el("div", { class: "panel-head" }, [
          el("h2", { class: "panel-title", text: `Übergeordnete Marktstruktur (${displayed.trading_date})` }),
          el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;" }, [
            el("span", {
              class: "pill pill-accent",
              text: `${PHASE_LABELS[displayed.phase] || displayed.phase} · ${ORIGIN_LABELS[displayed.generation_origin] || displayed.generation_origin || "Manuell"}`,
            }),
            el("span", { class: "pill pill-neutral tabular", text: `Quelle: ${displayed.data_source}` }),
          ]),
        ]),
        phasePillsRow,
        el("div", { class: "kpi-row", style: "margin-bottom:0;" }, trendCells),
      ]),
      el("div", { class: "panel" }, [
        el("div", { class: "panel-head" }, [
          el("h2", { class: "panel-title", text: "Key-Levels & ATR-Verbrauch" }),
          el("span", {
            class: "small muted tabular",
            text: displayed.intraday_available ? "Intraday aktiv" : "Nur Daily-Fallback",
          }),
        ]),
        el("div", { class: "data-list" }, levelRows),
        el("div", { style: "margin-top:14px;display:grid;gap:6px;" }, [
          el("div", { style: "display:flex;justify-content:space-between;font-size:0.82rem;" }, [
            el("span", {
              class: "muted",
              text: `ATR-Verbrauch vor US-Open (Warnschwelle ${fmtNum(String(atrWarnThreshold), "\u00A0%")})`,
            }),
            el("strong", { class: "tabular", text: fmtNum(displayed.atr_consumed_pct, "\u00A0%") }),
          ]),
          el("div", { class: "meter" }, [
            el("div", { class: `meter-fill ${atrFillClass}`, style: `width:${atrPct}%` }),
          ]),
        ]),
      ]),
    ]);

    const heroLightTone =
      displayed.traffic_light === "GREEN"
        ? "is-green"
        : displayed.traffic_light === "RED"
          ? "is-red"
          : "is-yellow";

    const activePbSpecBrief = getPlaybookSpec(state.activePlaybook);
    const pbPlans = displayed.playbook_plans || {};
    const activePbPlan = pbPlans[state.activePlaybook] || null;
    const heroTriggerText = (activePbPlan && activePbPlan.trigger_sentence) || displayed.trigger_sentence;
    const heroWindowText =
      (activePbPlan && `${activePbSpecBrief.short_label} Fenster: ${activePbPlan.window_label_berlin} · Stop ${activePbPlan.stop_corridor_label}`) ||
      `Europa-Fenster: IB ${briefWin.ny_open} bis ${briefWin.ib_end} · Einstieg ${briefWin.entry_start} bis ${briefWin.time_stop} ${briefWin.tz_label}`;

    const heroBriefingCard = el("div", { class: `panel briefing-hero-card ${heroLightTone}`, style: "margin-bottom:14px;" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: `5-Sekunden-Spielplan (${activePbSpecBrief.short_label} · ${displayed.trading_date})` }),
        el("span", { class: `pill ${lightPillClass}`, text: lightLabel }),
      ]),
      briefWin.is_dst_mismatch
        ? el("div", {
            class: "pill pill-warn",
            style: "margin-bottom:8px;",
            text: `US/EU-Zeitumstellung aktiv (-1 Std.): NY-Open ${briefWin.ny_open}, ${heroWindowText}`,
          })
        : el("div", {
            class: "small muted tabular",
            style: "margin-bottom:6px;",
            text: heroWindowText,
          }),
      activePbPlan && activePbPlan.news_1000_warning
        ? el("div", {
            class: "pill pill-warn",
            style: "margin-bottom:8px;",
            text: activePbPlan.news_1000_warning,
          })
        : null,
      heroTriggerText
        ? el("p", {
            class: "briefing-hero-trigger",
            text: heroTriggerText,
          })
        : null,
      el("p", { class: "small muted", style: "margin:0 0 10px;", text: displayed.expectation_text }),
      el(
        "div",
        { class: "data-list" },
        displayed.traffic_light_reasons.map((r) =>
          el("div", { class: "data-row" }, [el("span", { class: "small muted", text: r })])
        )
      ),
      Object.keys(pbPlans).length
        ? el(
            "div",
            { class: "playbook-plans-grid secondary-panel" },
            ["ib_retest_30m", "orb_15m", "mean_reversion"]
              .map((pid) => pbPlans[pid])
              .filter(Boolean)
              .map((pl) => {
                const isCur = pl.playbook_id === state.activePlaybook;
                const specTile = getPlaybookSpec(pl.playbook_id);
                return el("div", { class: `playbook-plan-tile ${isCur ? "is-active-pb" : ""}` }, [
                  el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;" }, [
                    el("strong", { class: "small", text: pl.playbook_name }),
                    isCur
                      ? el("span", { class: "badge badge-accent", text: "Aktiv" })
                      : specTile.status === "active"
                        ? el("button", {
                            type: "button",
                            class: "btn btn-secondary btn-sm",
                            text: "Öffnen",
                            onClick: () => switchPlaybook(pl.playbook_id),
                          })
                        : el("span", { class: "badge", text: "Session 2" }),
                  ]),
                  el("span", {
                    class: "small muted tabular",
                    text: `${pl.window_label_berlin} · Stop ${pl.stop_corridor_label}`,
                  }),
                  el("p", { class: "small", style: "margin:0;", text: pl.trigger_sentence }),
                  pl.news_1000_warning
                    ? el("span", { class: "small warn", text: pl.news_1000_warning })
                    : null,
                ]);
              })
          )
        : null,
      standalone
        ? el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;" }, [
            el("button", {
              type: "button",
              class: "btn btn-pos btn-sm",
              text: "Heute bewusst No-Trade loggen",
              onClick: () => setView("journal"),
            }),
            el("button", {
              type: "button",
              class: "btn btn-primary btn-sm",
              text: "Abend-Replay üben",
              onClick: () => setView("replay"),
            }),
          ])
        : null,
    ]);

    root.appendChild(heroBriefingCard);

    if (displayed.prev_session_review) {
      const pr = displayed.prev_session_review;
      const verdictPillCls =
        pr.verdict === "ACCURATE"
          ? "pill-pos"
          : pr.verdict === "MISSED"
            ? "pill-neg"
            : pr.verdict === "PARTIAL"
              ? "pill-warn"
              : "pill-neutral";
      const sessionTypeMap = {
        TREND_BULL: "Bullischer IB-Ausbruch (Long)",
        TREND_BEAR: "Bärischer IB-Ausbruch (Short)",
        FAKEOUT_WHIPSAW: "Fakeout / Whipsaw",
        INSIDE_IB_CHOP: "Chop innerhalb der IB",
      };
      const prevLightMap = { GREEN: "GRÜN", YELLOW: "GELB", RED: "ROT" };
      const autoRevDetails = el(
        "details",
        {
          class: "panel secondary-focus archive-details",
          style: "margin-bottom:14px;",
          ...(window.innerWidth > 640 ? { open: true } : {}),
        },
        [
          el("summary", { class: "panel-head archive-summary" }, [
            el("h2", {
              class: "panel-title",
              text: `Rückblick Vortag (${pr.prev_trading_date} · Auto-Abgleich)`,
            }),
            el("span", { class: `pill ${verdictPillCls}`, text: pr.verdict_label }),
          ]),
          el("p", { style: "margin:10px 0 10px;", text: pr.summary_text }),
          el("div", { class: "data-list" }, [
            pr.prev_traffic_light
              ? el("div", { class: "data-row" }, [
                  el("span", { class: "small muted", text: "Vortags-Ampel" }),
                  el("strong", {
                    class: "small",
                    text: prevLightMap[pr.prev_traffic_light] || pr.prev_traffic_light,
                  }),
                ])
              : null,
            el("div", { class: "data-row" }, [
              el("span", { class: "small muted", text: "Realer NY-Session-Typ" }),
              el("strong", { class: "small", text: sessionTypeMap[pr.session_type] || pr.session_type }),
            ]),
            el("div", { class: "data-row" }, [
              el("span", { class: "small muted", text: "IB-Größe / Median-5m / Max-5m" }),
              el("strong", {
                class: "small tabular",
                text: `${pr.ib_size_points ? fmtNum(pr.ib_size_points, "\u00A0Pkt.") : "n/a"} · ${pr.median_5m_range_points ? fmtNum(pr.median_5m_range_points, "\u00A0Pkt.") : "n/a"} · ${pr.max_5m_range_points ? fmtNum(pr.max_5m_range_points, "\u00A0Pkt.") : "n/a"}`,
              }),
            ]),
            el("div", { class: "data-row" }, [
              el("span", { class: "small muted", text: "Variante-B-Retest im Fenster" }),
              el("strong", {
                class: `small ${pr.had_clean_retest_b ? "pos" : "muted"}`,
                text: pr.had_clean_retest_b ? "Ja (sauberes Fenster)" : "Nein (kein sauberer Retest)",
              }),
            ]),
            pr.levels_touched && pr.levels_touched.length
              ? el("div", { class: "data-row" }, [
                  el("span", { class: "small muted", text: "Angelaufene Key-Levels" }),
                  el("strong", { class: "small", text: pr.levels_touched.join(", ") }),
                ])
              : null,
            pr.setup_scan
              ? el("div", { class: "data-row" }, [
                  el("span", { class: "small muted", text: "Regelwerk-Scanner (5m-Benchmark)" }),
                  el("strong", {
                    class: "small tabular",
                    text: pr.setup_scan.filtered_red_day
                      ? `Rote Ampel (Handelsverbot) · theoretisch ${pr.setup_scan.variant_b_count}x B / ${pr.setup_scan.variant_a_count}x A`
                      : `Variante B: ${pr.setup_scan.variant_b_count}x · Kontrolle A: ${pr.setup_scan.variant_a_count}x`,
                  }),
                ])
              : null,
            pr.setup_scan && pr.setup_scan.variant_b_first_outcome && !pr.setup_scan.filtered_red_day
              ? (() => {
                  const fb = pr.setup_scan.variant_b_first_outcome;
                  const fbDe = etTimeToBerlin(pr.prev_trading_date, fb.entry_time_et);
                  const isPos = Number(fb.net_r_2_0) > 0;
                  return el("div", { class: "data-row" }, [
                    el("span", { class: "small muted", text: "1. Variante-B-Chance (1-and-Done)" }),
                    el("strong", {
                      class: `small tabular ${isPos ? "pos" : "neg"}`,
                      text: `${fbDe} Uhr ${fb.direction} · ${fb.exit_reason} · 2:1 ${fmtNum(fb.net_r_2_0, "\u00A0R")} · 1,5:1 ${fmtNum(fb.net_r_1_5, "\u00A0R")}`,
                    }),
                  ]);
                })()
              : null,
            pr.setup_scan &&
            (pr.setup_scan.filtered_stop_too_wide_count > 0 ||
              pr.setup_scan.filtered_obstacle_count > 0 ||
              pr.setup_scan.filtered_stop_too_tight_count > 0)
              ? el("div", { class: "data-row" }, [
                  el("span", { class: "small muted", text: "Durch Schutzregeln gefiltert (B)" }),
                  el("strong", {
                    class: "small tabular muted",
                    text: `${pr.setup_scan.filtered_stop_too_wide_count}x Stop > 25 Pkt. · ${pr.setup_scan.filtered_obstacle_count}x Wand < 1,5 R · ${pr.setup_scan.filtered_stop_too_tight_count}x Stop < 12 Pkt.`,
                  }),
                ])
              : null,
            pr.setup_scan && pr.setup_scan.by_playbook && pr.setup_scan.by_playbook.orb_15m
              ? (() => {
                  const osc = pr.setup_scan.by_playbook.orb_15m;
                  const of = osc.primary_first_outcome;
                  const ofTxt = of && !osc.filtered_red_day
                    ? ` · 1. Chance ${etTimeToBerlin(pr.prev_trading_date, of.entry_time_et)} Uhr ${of.direction} (${of.exit_reason} ${fmtNum(of.net_r_2_0, "\u00A0R")})`
                    : "";
                  return el("div", { class: "data-row" }, [
                    el("span", { class: "small muted", text: "ORB 15m Scanner (Vortag)" }),
                    el("strong", {
                      class: "small tabular",
                      text: osc.filtered_red_day
                        ? `Rote Ampel · theoretisch ${osc.primary_count}x Retest / ${osc.control_count}x Break`
                        : `Retest: ${osc.primary_count}x · Direkt-Break: ${osc.control_count}x${ofTxt}`,
                    }),
                  ]);
                })()
              : null,
            pr.setup_scan && pr.setup_scan.by_playbook && pr.setup_scan.by_playbook.mean_reversion
              ? (() => {
                  const msc = pr.setup_scan.by_playbook.mean_reversion;
                  const mf = msc.primary_first_outcome || msc.control_first_outcome;
                  const mfTxt = mf && !msc.filtered_red_day
                    ? ` · 1. Chance ${etTimeToBerlin(pr.prev_trading_date, mf.entry_time_et)} Uhr ${mf.direction} (${mf.exit_reason} ${fmtNum(mf.net_r_2_0, "\u00A0R")})`
                    : "";
                  return el("div", { class: "data-row" }, [
                    el("span", { class: "small muted", text: "Mean Reversion Scanner (Vortag)" }),
                    el("strong", {
                      class: "small tabular",
                      text: msc.filtered_red_day
                        ? `Rote Ampel · theoretisch ${msc.primary_count}x Fakeout / ${msc.control_count}x Wand`
                        : `IB-Fakeout: ${msc.primary_count}x · Wand-Fade: ${msc.control_count}x${mfTxt}`,
                    }),
                  ]);
                })()
              : null,
          ]),
          pr.learning_note
            ? el("p", { class: "small muted", style: "margin:10px 0 0;", text: `Lern-Notiz: ${pr.learning_note}` })
            : null,
        ]
      );
      root.appendChild(autoRevDetails);
    }

    const rightChildren = [];

    if (displayed.open_pulse) {
      const pulseBerlin = etClockToBerlinWithTz(
        displayed.trading_date || state.todayEt,
        displayed.open_pulse.snapshot_time_et
      );
      rightChildren.push(
        el("div", { class: "panel" }, [
          el("div", { class: "panel-head" }, [
            el("h2", { class: "panel-title", text: "Open-Pulse (NY-Eröffnung)" }),
            el("span", { class: "pill pill-accent tabular", text: pulseBerlin }),
          ]),
          el("p", { style: "margin:0 0 8px;", text: displayed.open_pulse.headline }),
          el("div", { class: "small muted tabular" }, [
            `IBH: ${fmtNum(displayed.open_pulse.ib_high)} · IBL: ${fmtNum(displayed.open_pulse.ib_low)} · VWAP: ${displayed.open_pulse.vwap_position}`,
          ]),
        ])
      );
    }

    // Session-Verknuepfung & 1-Klick-Feedback
    const sess = dayEntry ? dayEntry.session_summary : null;
    let selectedAccuracy = displayed.review ? displayed.review.accuracy : null;
    const reviewNoteIn = el("input", {
      type: "text",
      value: displayed.review ? displayed.review.note : "",
      placeholder: "Kurze Notiz zur Briefing-Qualität (optional) ...",
      "aria-label": "Notiz zur Briefing-Bewertung",
      maxlength: 1000,
    });
    const reviewBtnsBox = el("div", { class: "review-btn-row" });
    const renderReviewButtons = () => {
      clearNode(reviewBtnsBox);
      for (const [code, lbl, activeCls] of [
        ["ACCURATE", "Passte", "btn-pos"],
        ["PARTIAL", "Teilweise", "btn-warn"],
        ["MISSED", "Daneben", "btn-danger"],
      ]) {
        const active = selectedAccuracy === code;
        reviewBtnsBox.appendChild(
          el("button", {
            type: "button",
            class: `btn btn-sm${active ? ` ${activeCls}` : ""}`,
            "aria-pressed": String(active),
            text: lbl,
            onClick: () => {
              selectedAccuracy = code;
              renderReviewButtons();
            },
          })
        );
      }
    };
    renderReviewButtons();

    const saveReviewBtn = el("button", {
      type: "button",
      class: "btn btn-sm btn-primary",
      text: "Feedback speichern",
      onClick: async () => {
        if (!selectedAccuracy) {
          toast("Bitte zuerst Passte, Teilweise oder Daneben auswählen.", "err");
          return;
        }
        try {
          await apiFetch(`/api/briefings/${encodeURIComponent(displayed.id)}/review`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              if_revision: state.briefingRev,
              accuracy: selectedAccuracy,
              note: reviewNoteIn.value.trim(),
            }),
          });
          await Promise.all([
            loadBriefings(),
            loadModeData("BACKTEST"),
            loadModeData("LIVE-SIM"),
            loadModeData("LIVE"),
          ]);
          renderBriefingView();
          toast("Briefing-Feedback gespeichert.", "ok");
        } catch (err) {
          if (err.status === 409) {
            await loadBriefings();
            renderBriefingView();
            toast("Briefing-Revision war veraltet, Stand neu geladen.", "err");
          } else {
            toast(`Feedback-Fehler: ${err.message}`, "err");
          }
        }
      },
    });

    const sessionRows = sess
      ? [
          el("div", { class: "data-row" }, [
            el("span", { class: "small muted", text: "Verknüpfte Session" }),
            el("strong", { class: "small tabular", text: sess.outcome_label }),
          ]),
          sess.trades_count > 0
            ? el("div", { class: "data-row" }, [
                el("span", { class: "small muted", text: "Live-Ergebnis (Trades / Netto-R / PnL)" }),
                el("strong", {
                  class: `small tabular ${sess.net_pnl_usd_cents >= 0 ? "pos" : "neg"}`,
                  text: `${sess.wins}W / ${sess.losses}L · ${sess.total_net_r !== null ? fmtNum(sess.total_net_r, "\u00A0R") : "n/a"} · ${fmtUsd(sess.net_pnl_usd_cents)}`,
                }),
              ])
            : null,
          sess.backtest_trades_count > 0
            ? el("div", { class: "data-row" }, [
                el("span", { class: "small muted", text: "Backtest-Trades an diesem Datum" }),
                el("strong", { class: "small tabular", text: `${sess.backtest_trades_count} erfasst` }),
              ])
            : null,
        ].filter(Boolean)
      : [];

    rightChildren.push(
      el("div", { class: "panel" }, [
        el("div", { class: "panel-head" }, [
          el("h2", { class: "panel-title", text: "Session-Verknüpfung & 1-Klick-Feedback" }),
          displayed.review
            ? el("span", {
                class: `pill ${displayed.review.accuracy === "ACCURATE" ? "pill-pos" : displayed.review.accuracy === "MISSED" ? "pill-neg" : "pill-warn"}`,
                text: ACCURACY_LABELS[displayed.review.accuracy] || displayed.review.accuracy,
              })
            : el("span", { class: "pill pill-neutral", text: "Noch offen" }),
        ]),
        sessionRows.length ? el("div", { class: "data-list", style: "margin-bottom:12px;" }, sessionRows) : null,
        el("div", { class: "stack", style: "gap:10px;" }, [
          el("span", { class: "small muted", text: "Hat die Briefing-Einschätzung zum echten Markttag gepasst?" }),
          reviewBtnsBox,
          reviewNoteIn,
          el("div", {}, [saveReviewBtn]),
        ]),
      ])
    );

    const calEvents = displayed.news_events && displayed.news_events.length
      ? displayed.news_events.map((ev) => {
          const evBerlin = etTimeToBerlin(displayed.trading_date || state.todayEt, ev.time_et);
          return el("div", { class: "data-row" }, [
            el("span", { class: "tabular", text: `${evBerlin} Uhr · ${ev.title}` }),
            el("span", { class: `pill ${ev.impact === "HIGH" ? "pill-neg" : "pill-warn"}`, text: ev.impact }),
          ]);
        })
      : [el("p", { class: "small muted", text: "Keine US-High-Impact-Termine im Kalender-Seed für heute." })];

    rightChildren.push(
      el("div", { class: "panel secondary-focus" }, [
        el("div", { class: "panel-head" }, [
          el("h2", { class: "panel-title", text: "US-Wirtschaftskalender" }),
          el("span", { class: "small muted", text: `Status: ${displayed.calendar_status}` }),
        ]),
        el("div", { class: "data-list" }, calEvents),
      ])
    );

    root.appendChild(el("div", { class: "split-grid" }, [leftCol, el("div", { class: "stack" }, rightChildren)]));
  }

  // Briefing-Archiv (Vergangene Handelstage + Cloud-JSON-Import + Backfill-Check)
  const importJsonInput = el("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
    onChange: async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        let list = [];
        if (Array.isArray(parsed)) list = parsed;
        else if (parsed && Array.isArray(parsed.briefings)) list = parsed.briefings;
        else if (parsed && Array.isArray(parsed.data)) list = parsed.data;
        else if (parsed && parsed.trading_date && parsed.trends) list = [parsed];
        if (!list.length) {
          toast("Die JSON-Datei enthält keine gültigen Briefing-Datensätze.", "err");
          return;
        }
        const res = await apiFetch("/api/briefings/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ if_revision: state.briefingRev, briefings: list }),
        });
        await Promise.all([
          loadBriefings(),
          loadModeData("BACKTEST"),
          loadModeData("LIVE-SIM"),
          loadModeData("LIVE"),
        ]);
        renderBriefingView();
        toast(`Briefing-Import: ${res.imported_count} neu, ${res.duplicate_count} Duplikate.`, "ok");
      } catch (err) {
        if (err.status === 409) {
          await loadBriefings();
          toast("Revision aktualisiert, bitte JSON erneut importieren.", "err");
        } else {
          toast(`Import fehlgeschlagen: ${err.message}`, "err");
        }
      } finally {
        importJsonInput.value = "";
      }
    },
  });

  const archiveCards = archiveDays.map((d) => {
    const p = d.primary_briefing;
    const s = d.session_summary || {
      trades_count: 0,
      backtest_trades_count: 0,
      wins: 0,
      losses: 0,
      total_net_r: null,
      net_pnl_usd_cents: 0,
      outcome_label: "Keine Session",
    };
    const isSel = dayEntry && dayEntry.trading_date === d.trading_date;
    const lightCls = p.traffic_light === "GREEN" ? "pill-pos" : p.traffic_light === "RED" ? "pill-neg" : "pill-warn";
    const revLbl = p.review ? (ACCURACY_LABELS[p.review.accuracy] || p.review.accuracy) : "Offen";
    const sessTxt =
      s.trades_count > 0
        ? `${s.outcome_label} · ${s.total_net_r !== null ? fmtNum(s.total_net_r, "\u00A0R") : "n/a"} · ${fmtUsd(s.net_pnl_usd_cents)}`
        : s.outcome_label;

    return el(
      "button",
      {
        type: "button",
        class: `archive-row${isSel ? " is-selected" : ""}`,
        onClick: () => {
          state.selectedBriefingDate = d.trading_date;
          state.selectedBriefingId = p.id;
          renderBriefingView();
        },
      },
      [
        el("div", { class: "entry-top" }, [
          el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" }, [
            el("strong", { class: "tabular", text: d.trading_date }),
            el("span", { class: `pill ${lightCls}`, text: LIGHT_LABELS[p.traffic_light] || p.traffic_light }),
            el("span", {
              class: "small muted tabular",
              text: `${p.trends.monthly}/${p.trends.weekly}/${p.trends.daily}`,
            }),
          ]),
          el("div", { style: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" }, [
            el("span", { class: "pill pill-neutral tabular", text: `${d.phases.length} Phase(n)` }),
            el("span", {
              class: `pill ${p.review ? (p.review.accuracy === "ACCURATE" ? "pill-pos" : p.review.accuracy === "MISSED" ? "pill-neg" : "pill-warn") : "pill-neutral"}`,
              text: `Feedback: ${revLbl}`,
            }),
          ]),
        ]),
        el("div", { class: "small muted tabular" }, [
          `ATR: ${p.atr_consumed_pct !== null ? fmtNum(p.atr_consumed_pct, "\u00A0%") : "n/a"} · Session: ${sessTxt}`,
        ]),
      ]
    );
  });

  const autoAcc = state.autoBriefingAccuracy;
  const freq5 = autoAcc && autoAcc.setup_frequency ? autoAcc.setup_frequency.last_5_sessions : null;
  const freqAll = autoAcc && autoAcc.setup_frequency ? autoAcc.setup_frequency.all_time : null;
  const freqSummaryBox =
    freq5 && freqAll && freqAll.sessions_scanned > 0
      ? el("div", { class: "data-list", style: "margin-bottom:8px;" }, [
          el("div", { class: "data-row" }, [
            el("span", { class: "small muted", text: `Chancen letzte ${freq5.sessions_scanned} Handelstage (B / A)` }),
            el("strong", {
              class: "small tabular",
              text: `B: ${freq5.variant_b_total_setups} Setups (${freq5.variant_b_days_with_setup} Tage, ${freq5.variant_b_no_trade_days} No-Trade) · A: ${freq5.variant_a_total_setups}x`,
            }),
          ]),
          el("div", { class: "data-row" }, [
            el("span", { class: "small muted", text: "1-and-Done Benchmark letzte 5 Tage (B)" }),
            el("strong", {
              class: `small tabular ${Number(freq5.variant_b_cum_net_r_2_0) >= 0 ? "pos" : "neg"}`,
              text: `${freq5.variant_b_first_wins_2r}W / ${freq5.variant_b_first_losses_2r}L / ${freq5.variant_b_first_time_stops} TS · 2:1 ${fmtNum(freq5.variant_b_cum_net_r_2_0, "\u00A0R")} · 1,5:1 ${fmtNum(freq5.variant_b_cum_net_r_1_5, "\u00A0R")}`,
            }),
          ]),
          el("div", { class: "data-row" }, [
            el("span", { class: "small muted", text: `Gesamt-Speicher (${freqAll.sessions_scanned} Tage)` }),
            el("strong", {
              class: "small tabular",
              text: `B: ${freqAll.variant_b_total_setups}x (${fmtNum(freqAll.variant_b_cum_net_r_2_0, "\u00A0R")}) · A: ${freqAll.variant_a_total_setups}x (${fmtNum(freqAll.variant_a_cum_net_r_2_0, "\u00A0R")}) · Gefiltert: ${freqAll.filtered_stop_too_wide_total}x >25 Pkt.`,
            }),
          ]),
        ])
      : null;

  const archiveDetails = el(
    "details",
    {
      class: "panel secondary-focus archive-details",
      style: "margin-top:16px;",
      ...(window.innerWidth > 960 ? { open: "" } : {}),
    },
    [
      el("summary", { class: "archive-summary" }, [
        el("span", { class: "panel-title", text: `Briefing-Archiv & Chancen-Statistik (${archiveDays.length} Handelstage)` }),
        el("span", { class: "small muted", text: "Ein-/Ausklappen" }),
      ]),
      el("div", { style: "margin-top:12px;display:grid;gap:12px;" }, [
        freqSummaryBox,
        el("div", { class: "header-actions" }, [
          importJsonInput,
          el("button", {
            type: "button",
            class: "btn btn-sm",
            text: "JSON importieren",
            onClick: () => importJsonInput.click(),
          }),
          el("button", {
            type: "button",
            class: "btn btn-sm",
            text: "Fehlende Tage prüfen",
            onClick: () => runAutoBriefingSync(false, true),
          }),
        ]),
        archiveCards.length
          ? el("div", { class: "entry-list" }, archiveCards.slice(0, 30))
          : el("p", { class: "small muted", text: "Noch keine vergangenen Briefings im Archiv vorhanden." }),
      ]),
    ]
  );

  root.appendChild(archiveDetails);
}

/* -------------------------------------------------------------------------- */
/* View 2: Live-Sim Cockpit (Pre-Session-Gate, Stop-Rechner, 1-and-Done)      */
/* -------------------------------------------------------------------------- */

function renderLiveView() {
  const root = document.getElementById("view-live");
  clearNode(root);

  const mode = state.liveMode;
  const lock = state.lockoutToday[mode] || { locked: false, trades_today: 0, daily_limit: 1 };
  const modeTrades = (state.trades[mode] || []).slice().reverse();

  const modeSwitch = el(
    "div",
    { class: "segmented" },
    ["LIVE-SIM", "LIVE"].map((m) =>
      el("button", {
        type: "button",
        class: `seg-btn${mode === m ? " is-active" : ""}`,
        "aria-pressed": String(mode === m),
        text: m,
        onClick: () => {
          state.liveMode = m;
          updateEditorialBar();
          renderLiveView();
        },
      })
    )
  );

  root.appendChild(
    el("div", { class: "view-header" }, [
      el("h1", { id: "nav-live-title", text: `Session-Cockpit (${mode})` }),
      el("div", { class: "header-actions" }, [
        modeSwitch,
        el("a", {
          class: "btn btn-sm secondary-focus",
          href: `/api/trades/export-csv?mode=${encodeURIComponent(mode)}`,
          text: "CSV Export",
        }),
        el("button", {
          type: "button",
          class: "btn btn-sm secondary-focus",
          text: "KI-Snapshot",
          onClick: () => copyAiReviewSnapshot(mode),
        }),
        el("span", {
          class: `pill ${lock.locked ? "pill-neg" : "pill-pos"} tabular`,
          text: lock.locked
            ? `Lockout aktiv (${lock.trades_today}/${lock.daily_limit})`
            : `Tageslimit frei (${lock.trades_today}/${lock.daily_limit})`,
        }),
      ]),
    ])
  );

  const todayArchive =
    (state.briefingArchive || []).find((d) => d.trading_date === state.todayEt) ||
    (state.briefingArchive || []).find((d) => d.trading_date === state.globexTodayEt) ||
    null;
  const todayBriefing = todayArchive ? todayArchive.primary_briefing : null;

  if (todayBriefing) {
    const lightCls =
      todayBriefing.traffic_light === "GREEN"
        ? "pill-pos"
        : todayBriefing.traffic_light === "RED"
          ? "pill-neg"
          : "pill-warn";
    const ibTxt =
      todayBriefing.open_pulse && todayBriefing.open_pulse.ib_size_points
        ? ` · IB ${fmtNum(todayBriefing.open_pulse.ib_size_points, "\u00A0Pkt.")}`
        : "";
    root.appendChild(
      el("div", { class: "context-banner" }, [
        el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" }, [
          el("span", { class: `pill ${lightCls}`, text: `Briefing ${todayBriefing.trading_date}: ${LIGHT_LABELS[todayBriefing.traffic_light] || todayBriefing.traffic_light}` }),
          el("span", {
            class: "small tabular",
            text: `Trends ${todayBriefing.trends.monthly}/${todayBriefing.trends.weekly}/${todayBriefing.trends.daily} · ATR ${todayBriefing.atr_consumed_pct !== null ? fmtNum(todayBriefing.atr_consumed_pct, "\u00A0%") : "n/a"}${ibTxt}`,
          }),
        ]),
        el("span", { class: "small muted", text: "Wird automatisch mit deinem Trade & Journal verknüpft." }),
      ])
    );
  } else {
    root.appendChild(
      el("div", { class: "context-banner" }, [
        el("span", { class: "small muted", text: `Für ${state.todayEt} liegt noch kein Briefing vor.` }),
        el("button", {
          type: "button",
          class: "btn btn-sm btn-primary",
          text: "Heutiges Briefing jetzt laden",
          onClick: () => runAutoBriefingSync(false, true),
        }),
      ])
    );
  }

  // Links: 60s Pre-Session-Gate + Stop-Korridor-Rechner
  const gateBrief = el("input", { type: "checkbox" });
  const gateSleep = el("input", { type: "checkbox" });
  const gateFocus = el("input", { type: "checkbox" });
  const gateNews = el("input", { type: "checkbox" });
  const ibHighPlaceholder =
    todayBriefing && todayBriefing.open_pulse && todayBriefing.open_pulse.ib_high
      ? `Open-Pulse: ${todayBriefing.open_pulse.ib_high}`
      : "z. B. 21120.50";
  const ibLowPlaceholder =
    todayBriefing && todayBriefing.open_pulse && todayBriefing.open_pulse.ib_low
      ? `Open-Pulse: ${todayBriefing.open_pulse.ib_low}`
      : "z. B. 21045.00";
  const ibHighIn = el("input", { type: "text", placeholder: ibHighPlaceholder });
  const ibLowIn = el("input", { type: "text", placeholder: ibLowPlaceholder });

  const savePreCheckBtn = el("button", {
    type: "button",
    class: "btn btn-sm",
    text: "Pre-Session-Gate protokollieren",
    onClick: async () => {
      try {
        const res = await apiFetch("/api/journal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            if_revision: state.journalRev,
            mode,
            trading_date: state.todayEt,
            entry_type: "PRE_SESSION_CHECK",
            pre_check: {
              briefing_read: gateBrief.checked,
              sleep_ok: gateSleep.checked,
              focus_ok: gateFocus.checked,
              news_clear: gateNews.checked,
              ib_high: normDec(ibHighIn.value) || null,
              ib_low: normDec(ibLowIn.value) || null,
            },
            emotion_chips: Array.from(state.selectedChipsLive),
            notes: "Pre-Session-Gate vor 16:05 Uhr absolviert.",
          }),
        });
        state.journalRev = res.revision;
        state.journalEntries.push(res.entry);
        await loadBriefings();
        toast("Pre-Session-Gate im Journal gesichert.", "ok");
      } catch (err) {
        if (err.status === 409) {
          await loadJournal();
          toast("Journal-Revision aktualisiert, bitte erneut klicken.", "err");
        } else {
          toast(`Fehler beim Pre-Check: ${err.message}`, "err");
        }
      }
    },
  });

  const scDir = el("select", {}, [
    el("option", { value: "LONG", text: "LONG (Ausbruch über IBH)" }),
    el("option", { value: "SHORT", text: "SHORT (Ausbruch unter IBL)" }),
  ]);
  const scEntry = el("input", { type: "text", value: "21100.00" });
  const scStop = el("input", { type: "text", value: "21080.00" });
  const scContracts = el("input", {
    type: "number",
    min: "1",
    max: "50",
    value: String((state.config && state.config.active_contracts) || 1),
  });
  const scObstacle = el("input", { type: "text", placeholder: "Optional (z. B. EU-Hoch 21145)" });

  const stopOutEl = el("div", { style: "margin-top:12px;" });
  const renderStopCheckResult = () => {
    clearNode(stopOutEl);
    const r = state.liveStopCheck;
    if (!r) return;
    const cls =
      r.corridor_status === "OK"
        ? "pill-pos"
        : r.corridor_status === "TOO_TIGHT_WARNING"
          ? "pill-warn"
          : "pill-neg";
    stopOutEl.appendChild(
      el("div", { class: "entry-card" }, [
        el("div", { class: "entry-top" }, [
          el("span", { class: `pill ${cls}`, text: r.corridor_status }),
          el("strong", {
            class: "tabular",
            text: `${fmtNum(r.stop_points, "\u00A0Pkt.")} (${r.stop_ticks}\u00A0Ticks) · Risiko: ${fmtUsd(r.risk_usd_cents)}`,
          }),
        ]),
        el("div", { class: "small muted", text: r.corridor_message }),
        el("div", { class: "small tabular" }, [
          `1,5 R Ziel: ${fmtNum(r.target_1_5r_price)} · 2,0 R Ziel: ${fmtNum(r.target_2_0r_price)}`,
          r.room_to_obstacle_r !== null
            ? ` · Freier Raum: ${fmtNum(r.room_to_obstacle_r, "\u00A0R")} (${r.room_ok ? "OK" : "ZU ENG"})`
            : "",
        ]),
      ])
    );
  };
  renderStopCheckResult();

  const runStopCheckBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Stop & Raum prüfen",
    onClick: async () => {
      try {
        state.liveStopCheck = await apiFetch("/api/calc/stop-check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            direction: scDir.value,
            entry_price: normDec(scEntry.value),
            stop_price: normDec(scStop.value),
            contracts: Number(scContracts.value) || 1,
            next_obstacle_price: normDec(scObstacle.value) || null,
          }),
        });
        renderStopCheckResult();
      } catch (err) {
        toast(`Rechner-Fehler: ${err.message}`, "err");
      }
    },
  });

  const leftCol = el("div", { class: "stack" }, [
    el("div", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: "60-Sekunden-Pre-Session-Gate" }),
        el("span", { class: "small muted", text: "Vor 16:05 Uhr" }),
      ]),
      el("div", { class: "check-list" }, [
        el("label", { class: "check-item" }, [gateBrief, el("span", { text: "Pre-Market-Briefing gelesen und Tages-Ampel akzeptiert" })]),
        el("label", { class: "check-item" }, [gateSleep, el("span", { text: "Schlaf und Körperzustand stabil (kein Müdigkeits-Zwang)" })]),
        el("label", { class: "check-item" }, [gateFocus, el("span", { text: "Ruhiger Kopf, Set-and-Forget per Bracket-Order fest" })]),
        el("label", { class: "check-item" }, [gateNews, el("span", { text: "Keine roten FOMC/CPI/NFP-News im aktiven Fenster" })]),
      ]),
      el("div", { class: "form-grid", style: "margin-top:12px;" }, [
        el("label", { class: "field" }, [el("span", { text: "IB High (09:30 bis 10:00 ET)" }), ibHighIn]),
        el("label", { class: "field" }, [el("span", { text: "IB Low (09:30 bis 10:00 ET)" }), ibLowIn]),
      ]),
      el("div", { style: "margin-top:12px;" }, [savePreCheckBtn]),
    ]),
    el("div", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: "Stop-Korridor- & Raum-Rechner" }),
        el("span", { class: "small muted", text: "Korridor 12 bis 25 Pkt." }),
      ]),
      el("div", { class: "form-grid" }, [
        el("label", { class: "field full" }, [el("span", { text: "Richtung" }), scDir]),
        el("label", { class: "field" }, [el("span", { text: "Einstiegskurs" }), scEntry]),
        el("label", { class: "field" }, [el("span", { text: "Struktur-Stop" }), scStop]),
        el("label", { class: "field" }, [el("span", { text: "Kontrakte (MNQ)" }), scContracts]),
        el("label", { class: "field" }, [el("span", { text: "Nächstes Hindernis" }), scObstacle]),
      ]),
      el("div", { style: "margin-top:12px;" }, [runStopCheckBtn]),
      stopOutEl,
    ]),
    el("div", { class: "panel secondary-focus" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: "Checkliste Variante B (IB-Retest)" }),
      ]),
      el("div", { class: "data-list small muted" }, [
        el("div", { class: "data-row" }, [el("span", { text: "1. Kurs auf der richtigen Seite des Session-VWAP" })]),
        el("div", { class: "data-row" }, [el("span", { text: "2. Vollständige 5m-Kerze schließt klar außerhalb IBH oder IBL" })]),
        el("div", { class: "data-row" }, [el("span", { text: "3. Ruhiger Retest an das IB-Level + Bestätigungskerze" })]),
        el("div", { class: "data-row" }, [el("span", { text: "4. Stop liegt zwischen 12 und maximal 25 Punkten" })]),
        el("div", { class: "data-row" }, [el("span", { text: "5. Mindestens 1,5 R freier Raum bis EU-Hoch/Tief oder PDH/PDL" })]),
      ]),
    ]),
  ]);

  // Rechts: Trade-Erfassung & 1-and-Done Lockout
  const activePbSpecLive = getPlaybookSpec(state.activePlaybook);
  const trDate = el("input", { type: "date", value: state.todayEt });
  const trSetup = el(
    "select",
    {},
    activePbSpecLive.allowed_setups.map((code) =>
      el("option", { value: code, text: formatSetupLabel(code) })
    )
  );
  const trDir = el("select", {}, [
    el("option", { value: "LONG", text: "LONG" }),
    el("option", { value: "SHORT", text: "SHORT" }),
  ]);
  const trStopPts = el("input", { type: "number", step: "0.25", min: "1", value: "20" });
  const trPnlPts = el("input", { type: "number", step: "0.25", value: "40" });
  const trExit = el("select", {}, [
    el("option", { value: "TP", text: "Take-Profit (TP)" }),
    el("option", { value: "SL", text: "Stop-Loss (SL)" }),
    el("option", { value: "TIME_STOP", text: "Zeit-Stop (17:45 Uhr)" }),
    el("option", { value: "BE", text: "Break-Even (BE)" }),
    el("option", { value: "MANUAL", text: "Manuell" }),
  ]);
  const trGrade = el("select", {}, [
    el("option", { value: "A", text: "Note A (100 % regelkonform)" }),
    el("option", { value: "B", text: "Note B (kleine Unschärfe)" }),
    el("option", { value: "C", text: "Note C (Regelverstoß)" }),
  ]);
  const trNotes = el("textarea", { placeholder: "Kurzer Gedanke aus dem Trade ..." });

  const submitLiveTrade = async () => {
    const stopTicks = Math.round(parseNum(trStopPts.value, 0) * 4);
    if (stopTicks <= 0) {
      toast("Bitte eine gültige Stop-Distanz größer 0 Punkte angeben.", "err");
      return;
    }
    const payload = {
      if_revision: state.tradesRev[mode],
      mode,
      trading_date: trDate.value,
      setup: trSetup.value,
      direction: trDir.value,
      contracts: Number((state.config && state.config.active_contracts) || 1),
      stop_ticks: stopTicks,
      pnl_ticks: Math.round(parseNum(trPnlPts.value, 0) * 4),
      exit_reason: trExit.value,
      process_grade: trGrade.value,
      rule_violation: trGrade.value === "C",
      emotion_chips: Array.from(state.selectedChipsLive),
      notes: trNotes.value.trim(),
      screenshot_id: state.draftScreenshotLive,
    };

    try {
      const res = await apiFetch("/api/trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      state.draftScreenshotLive = null;
      await Promise.all([loadModeData(mode), loadStageVault(), loadBriefings()]);
      updateEditorialBar();
      renderLiveView();
      toast(`Trade in ${mode} gespeichert (Revision ${res.revision}).`, "ok");
    } catch (err) {
      if (err.status === 423) {
        state.pendingOverridePayload = payload;
        document.getElementById("override-reason-input").value = "";
        document.getElementById("override-dialog").showModal();
      } else if (err.status === 409) {
        await loadModeData(mode);
        renderLiveView();
        toast("Trade-Speicher war veraltet, Daten neu geladen.", "err");
      } else {
        toast(`Speichern fehlgeschlagen: ${err.message}`, "err");
      }
    }
  };

  const onLiveListChanged = async () => {
    await Promise.all([loadModeData(mode), loadStageVault(), loadBriefings()]);
    updateEditorialBar();
    renderLiveView();
  };

  const recentLiveCards = modeTrades.slice(0, 15).map((t) => buildTradeListCard(t, mode, onLiveListChanged));

  const rightCol = el("div", { class: "stack" }, [
    el("div", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: "Trade-Erfassung (1-and-Done)" }),
        el("span", { class: "small muted", text: "Set-and-Forget" }),
      ]),
      lock.locked
        ? el("div", { class: "entry-card", style: "margin-bottom:12px;" }, [
            el("strong", { class: "neg", text: "Tages-Lockout aktiv: Feierabend für den Kopf" }),
            el("span", {
              class: "small muted",
              text: "Du hast dein Tageslimit für heute erreicht. Schließe die Session sauber im Journal ab statt im Affekt weiter zu klicken.",
            }),
          ])
        : null,
      el("div", { class: "form-grid" }, [
        el("label", { class: "field" }, [el("span", { text: "Handelstag (ET)" }), trDate]),
        el("label", { class: "field" }, [el("span", { text: "Setup" }), trSetup]),
        el("label", { class: "field" }, [el("span", { text: "Richtung" }), trDir]),
        el("label", { class: "field" }, [el("span", { text: "Stop (Punkte)" }), trStopPts]),
        el("label", { class: "field" }, [el("span", { text: "Ergebnis (Punkte, z. B. -20 oder +40)" }), trPnlPts]),
        el("label", { class: "field" }, [el("span", { text: "Exit-Grund" }), trExit]),
        el("label", { class: "field full" }, [el("span", { text: "Prozess-Note (unabhängig vom Geld)" }), trGrade]),
        el("div", { class: "field full" }, [
          el("span", { text: "Gefühls-Chips" }),
          buildChipSelector(state.selectedChipsLive),
        ]),
        el("label", { class: "field full" }, [el("span", { text: "Eigener Stichpunkt" }), trNotes]),
        el("div", { class: "field full" }, [
          buildPasteZone(
            () => state.draftScreenshotLive,
            (id) => {
              state.draftScreenshotLive = id;
            }
          ),
        ]),
      ]),
      el("div", { style: "margin-top:12px;" }, [
        el("button", {
          type: "button",
          class: `btn ${lock.locked ? "btn-danger" : "btn-primary"}`,
          text: lock.locked ? "Trade trotz Lockout prüfen" : `Trade in ${mode} speichern`,
          onClick: () => submitLiveTrade(),
        }),
      ]),
    ]),
    el("div", { class: "panel secondary-focus" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: `Letzte ${mode} Trades (${modeTrades.length})` }),
      ]),
      recentLiveCards.length
        ? el("div", { class: "entry-list" }, recentLiveCards)
        : el("p", { class: "small muted", text: `Noch keine Trades in ${mode} gespeichert.` }),
    ]),
  ]);

  root.appendChild(el("div", { class: "split-grid even" }, [leftCol, rightCol]));
  const liveAnalytics = state.analytics[mode];
  const liveHygienePanel = buildValidationHygienePanel(liveAnalytics && liveAnalytics.validation_hygiene, mode);
  if (liveHygienePanel) root.appendChild(liveHygienePanel);
  const liveRegimePanel = buildRegimeAnalyticsPanel(liveAnalytics && liveAnalytics.briefing_regime, mode);
  if (liveRegimePanel) root.appendChild(liveRegimePanel);
}

/* -------------------------------------------------------------------------- */
/* View 3: Hyperfokus-Backtest-Studio (Vergleichskurven, 10s-Logger, CSV)     */
/* -------------------------------------------------------------------------- */

function renderBacktestView() {
  const root = document.getElementById("view-backtest");
  clearNode(root);

  const btAnalytics = state.analytics.BACKTEST;
  const summary = btAnalytics ? btAnalytics.summary : null;
  const hyp = btAnalytics ? btAnalytics.hypotheses : { evaluated_trades: 0, totals: {}, series: [] };
  const trades = (state.trades.BACKTEST || []).slice().reverse();

  const completeCount = summary ? summary.complete_trades : 0;
  const goalTrades = completeCount >= 50 ? 100 : 50;
  const progressPct = Math.min(100, Math.round((completeCount / goalTrades) * 100));

  const csvModeSel = el("select", { style: "width:auto;", "aria-label": "Zielmodus für CSV-Import" }, [
    el("option", { value: "BACKTEST", text: "Import -> BACKTEST" }),
    el("option", { value: "LIVE-SIM", text: "Import -> LIVE-SIM" }),
  ]);
  const csvTzSel = el("select", { style: "width:auto;", "aria-label": "Zeitzone der CSV-Zeitstempel" }, [
    el("option", { value: "Europe/Berlin", text: "CSV-Zeit: DE (Berlin)" }),
    el("option", { value: "America/New_York", text: "CSV-Zeit: NY (ET)" }),
    el("option", { value: "UTC", text: "CSV-Zeit: UTC" }),
  ]);

  const csvInput = el("input", {
    type: "file",
    accept: ".csv,text/csv",
    hidden: true,
    onChange: async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const tMode = csvModeSel.value;
      const form = new FormData();
      form.append("target_mode", tMode);
      form.append("if_revision", String(state.tradesRev[tMode] || 0));
      form.append("source_tz", csvTzSel.value);
      form.append("file", file);
      try {
        const res = await apiFetch("/api/trades/import-csv", { method: "POST", body: form });
        await Promise.all([loadModeData(tMode), loadStageVault()]);
        updateEditorialBar();
        renderBacktestView();
        toast(
          `CSV-Import (${tMode}): ${res.imported_count} neu, ${res.duplicate_count} Duplikate, ${res.skipped_non_filled} ignoriert.`,
          "ok"
        );
      } catch (err) {
        if (err.status === 409) {
          await loadModeData(tMode);
          toast("Revision aktualisiert, bitte CSV erneut wählen.", "err");
        } else {
          toast(`CSV-Fehler: ${err.message}`, "err");
        }
      } finally {
        csvInput.value = "";
      }
    },
  });

  root.appendChild(
    el("div", { class: "view-header" }, [
      el("h1", { id: "nav-backtest-title", text: "Hyperfokus-Backtest-Studio" }),
      el("div", { class: "header-actions" }, [
        csvModeSel,
        csvTzSel,
        csvInput,
        el("button", {
          type: "button",
          class: "btn btn-sm",
          text: "CSV importieren",
          onClick: () => csvInput.click(),
        }),
        el("a", {
          class: "btn btn-sm secondary-focus",
          href: "/api/trades/export-csv?mode=BACKTEST",
          text: "CSV exportieren",
        }),
        el("button", {
          type: "button",
          class: "btn btn-sm secondary-focus",
          text: "KI-Snapshot",
          onClick: () => copyAiReviewSnapshot("BACKTEST"),
        }),
      ]),
    ])
  );

  // Fortschritt + KPI-Leiste
  root.appendChild(
    el("div", { class: "panel", style: "margin-bottom:16px;" }, [
      el("div", { style: "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:12px;flex-wrap:wrap;" }, [
        el("strong", {
          class: "tabular",
          text: `Meilenstein: ${completeCount} / ${goalTrades} abgeschlossene Backtest-Trades (${progressPct}\u00A0%)`,
        }),
        el("span", {
          class: "small muted tabular",
          text: summary && summary.needs_enrichment_count > 0
            ? `${summary.needs_enrichment_count} CSV-Trades warten auf Stop-Nachpflege`
            : "Alle Trades vollständig",
        }),
      ]),
      el("div", { class: "meter" }, [
        el("div", { class: `meter-fill ${completeCount >= 50 ? "is-pos" : ""}`, style: `width:${progressPct}%` }),
      ]),
    ])
  );

  root.appendChild(
    el("div", { class: "kpi-row" }, [
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Trefferquote" }),
        el("span", { class: "kpi-val tabular", text: summary ? fmtNum(summary.win_rate_pct, "\u00A0%") : "0,00\u00A0%" }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Erwartungswert" }),
        el("span", {
          class: `kpi-val tabular ${summary && summary.expectancy_r && Number(summary.expectancy_r) >= 0 ? "pos" : ""}`,
          text: summary && summary.expectancy_r !== null ? fmtNum(summary.expectancy_r, "\u00A0R") : "n/a",
        }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Netto-Ergebnis (Backtest)" }),
        el("span", {
          class: `kpi-val tabular ${summary && summary.net_pnl_usd_cents >= 0 ? "pos" : "neg"}`,
          text: summary ? fmtUsd(summary.net_pnl_usd_cents) : "0,00\u00A0$",
        }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Max Drawdown" }),
        el("span", { class: "kpi-val neg tabular", text: summary ? fmtUsd(summary.max_drawdown_usd_cents) : "0,00\u00A0$" }),
      ]),
    ])
  );

  // Live-Vergleichskurven + Setup-Vergleich (Variante B vs. Variante A)
  const setupEntries = summary && summary.setup_breakdown ? Object.entries(summary.setup_breakdown) : [];
  const setupCompareBox = setupEntries.length
    ? el("div", { style: "margin-top:14px;padding-top:12px;border-top:1px solid var(--border-hairline);" }, [
        el("div", { class: "small muted", style: "margin-bottom:8px;", text: "Setup-Vergleich (Variante B vs. Variante A)" }),
        el(
          "div",
          { class: "data-list" },
          setupEntries.map(([name, info]) =>
            el("div", { class: "data-row" }, [
              el("strong", { text: name }),
              el("span", {
                class: "small tabular",
                text: `${info.count} Trades · Win-Rate ${fmtNum(info.win_rate_pct, "\u00A0%")} · Exp ${info.expectancy_r !== null ? fmtNum(info.expectancy_r, "\u00A0R") : "n/a"} · ${fmtUsd(info.net_pnl_usd_cents)}`,
              }),
            ])
          )
        ),
      ])
    : null;

  root.appendChild(
    el("div", { class: "panel", style: "margin-bottom:16px;" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: "Parallele Hypothesen-Kurven (1,5:1 vs. 2,0:1 vs. Break-Even)" }),
        el("span", { class: "small muted tabular", text: `${hyp.evaluated_trades} ausgewertet` }),
      ]),
      buildHypothesisChart(hyp.series),
      setupCompareBox,
    ])
  );

  // Links: 10-Sekunden-Backtest-Logger
  const activePbSpecBt = getPlaybookSpec(state.activePlaybook);
  const btDate = el("input", { type: "date", value: state.todayEt });
  const btSetup = el(
    "select",
    {},
    activePbSpecBt.allowed_setups.map((code) =>
      el("option", { value: code, text: formatSetupLabel(code) })
    )
  );
  const btDir = el("select", {}, [
    el("option", { value: "LONG", text: "LONG" }),
    el("option", { value: "SHORT", text: "SHORT" }),
  ]);
  const btStop = el("input", { type: "number", step: "0.25", min: "1", value: "20" });
  const btPnl = el("input", { type: "number", step: "0.25", value: "40" });
  const btExit = el("select", {}, [
    el("option", { value: "TP", text: "TP" }),
    el("option", { value: "SL", text: "SL" }),
    el("option", { value: "TIME_STOP", text: "Zeit-Stop" }),
    el("option", { value: "BE", text: "BE" }),
  ]);

  const chk15 = el("input", { type: "checkbox", checked: true });
  const chk20 = el("input", {
    type: "checkbox",
    checked: true,
    onChange: () => {
      if (chk20.checked) chk15.checked = true;
    },
  });
  chk15.addEventListener("change", () => {
    if (!chk15.checked) chk20.checked = false;
  });
  const chkBe = el("input", { type: "checkbox" });
  const btGrade = el("select", {}, [
    el("option", { value: "A", text: "Note A (sauber)" }),
    el("option", { value: "B", text: "Note B" }),
    el("option", { value: "C", text: "Note C (Regelverstoß)" }),
  ]);
  const btNotes = el("input", { type: "text", placeholder: "Kurzer Stichpunkt ..." });

  const saveBtBtn = el("button", {
    type: "button",
    class: "btn btn-primary",
    text: "Backtest-Trade in 1 Klick loggen",
    onClick: async () => {
      const stopTicks = Math.round(parseNum(btStop.value, 0) * 4);
      if (stopTicks <= 0) {
        toast("Bitte eine gültige Stop-Distanz größer 0 Punkte angeben.", "err");
        return;
      }
      try {
        await apiFetch("/api/trades", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            if_revision: state.tradesRev.BACKTEST,
            mode: "BACKTEST",
            trading_date: btDate.value,
            setup: btSetup.value,
            direction: btDir.value,
            contracts: 1,
            stop_ticks: stopTicks,
            pnl_ticks: Math.round(parseNum(btPnl.value, 0) * 4),
            exit_reason: btExit.value,
            hypotheses: {
              hit_1_5r: chk15.checked,
              hit_2_0r: chk20.checked,
              be_stopped_out: chkBe.checked,
            },
            process_grade: btGrade.value,
            rule_violation: btGrade.value === "C",
            emotion_chips: Array.from(state.selectedChipsBt),
            notes: btNotes.value.trim(),
            screenshot_id: state.draftScreenshotBt,
          }),
        });
        state.draftScreenshotBt = null;
        btNotes.value = "";
        await Promise.all([loadModeData("BACKTEST"), loadStageVault(), loadBriefings()]);
        updateEditorialBar();
        renderBacktestView();
        toast("Backtest-Trade gespeichert und Kurven aktualisiert.", "ok");
      } catch (err) {
        if (err.status === 409) {
          await loadModeData("BACKTEST");
          renderBacktestView();
          toast("Revision neu geladen, bitte erneut speichern.", "err");
        } else {
          toast(`Fehler: ${err.message}`, "err");
        }
      }
    },
  });

  const loggerPanel = el("div", { class: "panel" }, [
    el("div", { class: "panel-head" }, [
      el("h2", { class: "panel-title", text: "10-Sekunden-Backtest-Logger" }),
      el("span", { class: "small muted", text: "Modus: BACKTEST" }),
    ]),
    el("div", { class: "form-grid" }, [
      el("label", { class: "field" }, [el("span", { text: "Historisches Datum" }), btDate]),
      el("label", { class: "field" }, [el("span", { text: "Setup" }), btSetup]),
      el("label", { class: "field" }, [el("span", { text: "Richtung" }), btDir]),
      el("label", { class: "field" }, [el("span", { text: "Stop (Punkte)" }), btStop]),
      el("label", { class: "field" }, [el("span", { text: "Ergebnis (Punkte)" }), btPnl]),
      el("label", { class: "field" }, [el("span", { text: "Exit-Grund" }), btExit]),
      el("div", { class: "field full" }, [
        el("span", { text: "Parallele Forschungs-Marker" }),
        el("div", { class: "check-list" }, [
          el("label", { class: "check-item" }, [chk15, el("span", { text: "Hätte 1,5 R Ziel erreicht" })]),
          el("label", { class: "check-item" }, [chk20, el("span", { text: "Hätte 2,0 R Ziel erreicht (setzt 1,5 R automatisch)" })]),
          el("label", { class: "check-item" }, [chkBe, el("span", { text: "Wäre bei Break-Even (+1 R) ausgestoppt worden" })]),
        ]),
      ]),
      el("label", { class: "field" }, [el("span", { text: "Prozess-Note" }), btGrade]),
      el("label", { class: "field" }, [el("span", { text: "Stichpunkt" }), btNotes]),
      el("div", { class: "field full" }, [
        buildPasteZone(
          () => state.draftScreenshotBt,
          (id) => {
            state.draftScreenshotBt = id;
          }
        ),
      ]),
    ]),
    el("div", { style: "margin-top:12px;" }, [saveBtBtn]),
  ]);

  const onBtListChanged = async () => {
    await Promise.all([loadModeData("BACKTEST"), loadStageVault(), loadBriefings()]);
    updateEditorialBar();
    renderBacktestView();
  };

  const tradeCards = trades.slice(0, 30).map((t) => buildTradeListCard(t, "BACKTEST", onBtListChanged));

  const listPanel = el("div", { class: "panel secondary-focus" }, [
    el("div", { class: "panel-head" }, [
      el("h2", { class: "panel-title", text: `Backtest-Protokoll (${trades.length})` }),
    ]),
    tradeCards.length
      ? el("div", { class: "entry-list" }, tradeCards)
      : el("p", { class: "small muted", text: "Noch keine Backtest-Trades erfasst." }),
  ]);

  root.appendChild(el("div", { class: "split-grid even" }, [loggerPanel, listPanel]));
  const btHygienePanel = buildValidationHygienePanel(btAnalytics && btAnalytics.validation_hygiene, "BACKTEST");
  if (btHygienePanel) root.appendChild(btHygienePanel);
  const btRegimePanel = buildRegimeAnalyticsPanel(btAnalytics && btAnalytics.briefing_regime, "BACKTEST");
  if (btRegimePanel) root.appendChild(btRegimePanel);
}

/* -------------------------------------------------------------------------- */
/* View 4: Persönliches Dopamin-Journal                                       */
/* -------------------------------------------------------------------------- */

function renderJournalView() {
  const root = document.getElementById("view-journal");
  clearNode(root);

  const mode = state.journalMode;
  const analytics = state.analytics[mode];
  const disc = analytics ? analytics.discipline : null;

  const standaloneOnly = isStandalonePwa();
  const modeSwitch = standaloneOnly
    ? el("span", { class: "pill pill-neutral", text: "Stufe-0 Handy-Journal (Backtest)" })
    : el(
        "div",
        { class: "segmented" },
        ["LIVE-SIM", "BACKTEST", "LIVE"].map((m) =>
          el("button", {
            type: "button",
            class: `seg-btn${mode === m ? " is-active" : ""}`,
            "aria-pressed": String(mode === m),
            text: m,
            onClick: () => {
              state.journalMode = m;
              renderJournalView();
            },
          })
        )
      );

  root.appendChild(
    el("div", { class: "view-header" }, [
      el("h1", { id: "nav-journal-title", text: "Persönliches Journal & Disziplin" }),
      el("div", { class: "header-actions" }, [
        modeSwitch,
        el("button", {
          type: "button",
          class: "btn btn-sm secondary-focus",
          text: "KI-Wochen-Snapshot",
          onClick: () => copyAiReviewSnapshot(mode),
        }),
      ]),
    ])
  );

  root.appendChild(
    el("div", { class: "kpi-row" }, [
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Aktuelle Disziplin-Streak" }),
        el("span", { class: "kpi-val pos tabular", text: `${disc ? disc.current_streak : 0} Tage/Events` }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Best-Streak" }),
        el("span", { class: "kpi-val tabular", text: String(disc ? disc.best_streak : 0) }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Disziplin-Score (Ziel 90 %)" }),
        el("span", { class: "kpi-val tabular", text: disc ? fmtNum(disc.discipline_score_pct, "\u00A0%") : "0,00\u00A0%" }),
      ]),
      el("div", { class: "kpi-cell" }, [
        el("span", { class: "kpi-label", text: "Bewusste No-Trade-Siege" }),
        el("span", { class: "kpi-val pos tabular", text: String(disc ? disc.no_trade_wins : 0) }),
      ]),
    ])
  );

  const knownChips = [];
  const patternStats = new Map();
  for (const t of state.trades[mode] || []) {
    for (const c of t.emotion_chips || []) {
      if (!knownChips.includes(c)) knownChips.push(c);
      const cur = patternStats.get(c) || { total: 0, gradeC: 0 };
      cur.total += 1;
      if (t.process_grade === "C" || t.rule_violation) cur.gradeC += 1;
      patternStats.set(c, cur);
    }
  }
  for (const j of state.journalEntries) {
    for (const c of j.emotion_chips || []) {
      if (!knownChips.includes(c)) knownChips.push(c);
    }
  }

  const jDate = el("input", {
    type: "date",
    value: state.todayEt,
    "aria-label": "Handelstag",
    style: "max-width:155px;",
  });
  const jNotes = el("textarea", {
    placeholder: "Deine ehrlichen Stichpunkte oder eigene Ausdrücke (z. B. 'Hände stillgehalten trotz Zucken') ...",
  });

  const saveJournalType = async (entryType, customDefaultNote) => {
    try {
      await apiFetch("/api/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          if_revision: state.journalRev,
          mode,
          trading_date: jDate.value,
          entry_type: entryType,
          emotion_chips: Array.from(state.selectedChipsJournal),
          market_day_chip: state.selectedMarketDayJournal || null,
          notes: jNotes.value.trim() || customDefaultNote,
          screenshot_id: state.draftScreenshotJournal,
        }),
      });
      state.draftScreenshotJournal = null;
      state.selectedMarketDayJournal = null;
      state.lastSessionClosed = entryType === "SESSION_CLOSE" || entryType === "NO_TRADE";
      await Promise.all([loadJournal(), loadModeData(mode), loadStageVault(), loadBriefings()]);
      updateEditorialBar();
      renderJournalView();
      toast(
        entryType === "NO_TRADE"
          ? "Disziplin-Sieg geloggt: Streak +1."
          : "Journal-Eintrag sauber gespeichert.",
        "ok"
      );
    } catch (err) {
      if (err.status === 409) {
        await loadJournal();
        toast("Journal-Revision aktualisiert, bitte erneut speichern.", "err");
      } else {
        toast(`Fehler: ${err.message}`, "err");
      }
    }
  };

  const todayBriefingForJournal = state.briefings
    .slice()
    .reverse()
    .find((b) => b.trading_date === (jDate.value || state.todayEt));

  const marketDayRow = el(
    "div",
    { class: "chip-row" },
    MARKET_DAY_CHIPS.map((md) =>
      el("button", {
        type: "button",
        class: `chip small-chip ${state.selectedMarketDayJournal === md ? "is-active" : ""}`,
        "aria-pressed": String(state.selectedMarketDayJournal === md),
        text: md,
        onClick: () => {
          state.selectedMarketDayJournal = state.selectedMarketDayJournal === md ? null : md;
          renderJournalView();
        },
      })
    )
  );

  const quickBriefingReviewBox = todayBriefingForJournal
    ? el("div", { class: "entry-card", style: "margin-top:14px;" }, [
        el("div", { class: "entry-top" }, [
          el("strong", {
            text: `1-Klick-Briefing-Check (${todayBriefingForJournal.trading_date}, Ampel ${LIGHT_LABELS[todayBriefingForJournal.traffic_light] || todayBriefingForJournal.traffic_light})`,
          }),
          todayBriefingForJournal.review
            ? el("span", {
                class: "pill pill-pos",
                text: `Bewertet: ${ACCURACY_LABELS[todayBriefingForJournal.review.accuracy] || todayBriefingForJournal.review.accuracy}`,
              })
            : el("span", { class: "pill pill-neutral", text: "Noch unbewertet" }),
        ]),
        el("span", { class: "small muted", text: "Passte die heutige Ampel zur echten NY-Session?" }),
        el(
          "div",
          { class: "review-btn-row", style: "margin-top:6px;" },
          [
            ["ACCURATE", "Passte", "btn-pos"],
            ["PARTIAL", "Teilweise", "btn-warn"],
            ["MISSED", "Daneben", "btn-danger"],
          ].map(([code, lbl, cls]) =>
            el("button", {
              type: "button",
              class: `btn btn-sm ${todayBriefingForJournal.review && todayBriefingForJournal.review.accuracy === code ? cls : ""}`,
              text: lbl,
              onClick: async () => {
                try {
                  await apiFetch(`/api/briefings/${encodeURIComponent(todayBriefingForJournal.id)}/review`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      if_revision: state.briefingRev,
                      accuracy: code,
                      note: jNotes.value.trim(),
                    }),
                  });
                  await loadBriefings();
                  renderJournalView();
                  toast(`Briefing-Bewertung "${lbl}" gespeichert.`, "ok");
                } catch (err) {
                  toast(`Bewertung fehlgeschlagen: ${err.message}`, "err");
                }
              },
            })
          )
        ),
      ])
    : null;

  const leftCol = el("div", { class: "panel" }, [
    el("div", { class: "panel-head", style: "align-items:center;" }, [
      el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" }, [
        el("h2", { class: "panel-title", text: "20-Sekunden-Mikro-Journal" }),
        el("span", { class: "pill pill-neutral", text: mode }),
      ]),
      jDate,
    ]),
    state.lastSessionClosed
      ? el("div", { class: "entry-card", style: "margin-bottom:12px;border-color:var(--positive);" }, [
          el("strong", { class: "pos", text: "Session abgeschlossen: Kopf frei für den Feierabend" }),
          el("span", { class: "small muted", text: "Disziplin dokumentiert. Charts schließen und Abstand gewinnen." }),
        ])
      : null,
    el("div", { class: "form-grid" }, [
      el("div", { class: "field full" }, [
        el("span", { text: "1. Markttag heute (1 Tap)" }),
        marketDayRow,
      ]),
      el("div", { class: "field full" }, [
        el("span", { text: "2. Dein Zustand & eigener Wortschatz" }),
        buildChipSelector(state.selectedChipsJournal, knownChips),
      ]),
      el("label", { class: "field full" }, [el("span", { text: "3. Ein ehrlicher Satz (optional)" }), jNotes]),
      !isStandalonePwa()
        ? el("div", { class: "field full" }, [
            buildPasteZone(
              () => state.draftScreenshotJournal,
              (id) => {
                state.draftScreenshotJournal = id;
              }
            ),
          ])
        : null,
    ]),
    el("div", { class: "journal-action-grid" }, [
      el("button", {
        type: "button",
        class: "btn btn-pos",
        text: "Bewusster No-Trade",
        onClick: () => saveJournalType("NO_TRADE", "Kein sauberes Setup vorhanden, Hände bewusst stillgehalten."),
      }),
      el("button", {
        type: "button",
        class: "btn btn-primary",
        text: "Session schließen",
        onClick: () => saveJournalType("SESSION_CLOSE", "Handelstag sauber abgeschlossen."),
      }),
      el("button", {
        type: "button",
        class: "btn",
        text: "Verpasstes Setup",
        onClick: () => saveJournalType("MISSED_SETUP", "Setup war da, Einstieg verpasst oder gezögert."),
      }),
      el("button", {
        type: "button",
        class: "btn",
        text: "Pre-Session-Check",
        onClick: () => saveJournalType("PRE_SESSION_CHECK", "Pre-Session-Gate ruhig abgehakt, Kopf klar."),
      }),
    ]),
    quickBriefingReviewBox,
  ]);

  const patternRows = Array.from(patternStats.entries()).map(([chip, stat]) => {
    const pct = stat.total > 0 ? Math.round((stat.gradeC / stat.total) * 100) : 0;
    return el("div", { class: "data-row" }, [
      el("span", { text: chip }),
      el("span", {
        class: `small tabular ${pct > 30 ? "neg" : "muted"}`,
        text: `${stat.total} Trades · ${stat.gradeC} Regelverstöße (${pct}\u00A0%)`,
      }),
    ]);
  });

  const filteredLogs = state.journalEntries
    .filter((e) => e.mode === mode)
    .filter((e) => state.journalFilter === "ALL" || e.entry_type === state.journalFilter)
    .slice()
    .reverse();

  const filterSeg = el(
    "div",
    { class: "segmented" },
    [
      ["ALL", "Alle"],
      ["NO_TRADE", "No-Trade"],
      ["MISSED_SETUP", "Verpasst"],
      ["PRE_SESSION_CHECK", "Pre-Check"],
    ].map(([code, lbl]) =>
      el("button", {
        type: "button",
        class: `seg-btn${state.journalFilter === code ? " is-active" : ""}`,
        "aria-pressed": String(state.journalFilter === code),
        text: lbl,
        onClick: () => {
          state.journalFilter = code;
          renderJournalView();
        },
      })
    )
  );

  const timelineCards = filteredLogs.slice(0, 25).map((entry) =>
    el("div", { class: "entry-card" }, [
      el("div", { class: "entry-top" }, [
        el("strong", { class: "tabular", text: entry.trading_date }),
        el("span", {
          class: `pill ${entry.entry_type === "NO_TRADE" ? "pill-pos" : entry.entry_type === "MISSED_SETUP" ? "pill-warn" : "pill-accent"}`,
          text: entry.entry_type,
        }),
      ]),
      entry.market_day_chip
        ? el("div", { class: "small", style: "font-weight:600;", text: `Markttag: ${entry.market_day_chip}` })
        : null,
      entry.emotion_chips && entry.emotion_chips.length
        ? el("div", { class: "small muted", text: entry.emotion_chips.join(" · ") })
        : null,
      entry.notes ? el("div", { class: "small", text: entry.notes }) : null,
      entry.screenshot_id
        ? el("button", {
            type: "button",
            class: "btn btn-sm",
            style: "justify-self:start;",
            text: "Screenshot ansehen",
            onClick: () => openLightbox(entry.screenshot_id),
          })
        : null,
    ])
  );

  const rightCol = el("div", { class: "stack secondary-focus" }, [
    el("div", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: "Muster-Spiegel (Gefühl vs. Disziplin)" }),
      ]),
      patternRows.length
        ? el("div", { class: "data-list" }, patternRows)
        : el("p", { class: "small muted", text: "Sobald Trades mit Gefühls-Chips vorliegen, erscheinen hier deine persönlichen Fehler-Muster." }),
    ]),
    el("div", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { class: "panel-title", text: "Journal-Timeline" }),
        filterSeg,
      ]),
      timelineCards.length
        ? el("div", { class: "entry-list" }, timelineCards)
        : el("p", { class: "small muted", text: "Noch keine Journal-Einträge für diesen Filter." }),
    ]),
  ]);

  root.appendChild(el("div", { class: "split-grid even" }, [leftCol, rightCol]));
  const liveAnalytics = state.analytics[mode];
  const liveHygienePanel = buildValidationHygienePanel(liveAnalytics && liveAnalytics.validation_hygiene, mode);
  if (liveHygienePanel) root.appendChild(liveHygienePanel);
  const liveRegimePanel = buildRegimeAnalyticsPanel(liveAnalytics && liveAnalytics.briefing_regime, mode);
  if (liveRegimePanel) root.appendChild(liveRegimePanel);
}

/* -------------------------------------------------------------------------- */
/* View 5: Stufenplan-Tresor, Pechsträhnen-Rechner, Steuer & Einstellungen    */
/* -------------------------------------------------------------------------- */

function renderVaultView() {
  state.activePasteCallback = null;
  const root = document.getElementById("view-vault");
  clearNode(root);

  const vault = state.stageVault;
  const cfg = state.config;
  const liveAnalytics = state.analytics.LIVE;
  const taxMap = liveAnalytics ? liveAnalytics.tax_reserve_ytd : {};

  root.appendChild(
    el("div", { class: "view-header" }, [
      el("h1", { id: "nav-vault-title", text: "Stufenplan-Tresor & Risiko-Rechner" }),
    ])
  );

  if (vault) {
    const s0 = vault.stage_0_backtest;
    const s1 = vault.stage_1_live_sim_qualifying;
    const s2 = vault.stage_2_live_monitoring;

    let qualControl;
    if (s1.qualifying_started_at) {
      qualControl = el("span", { class: "small muted tabular", text: `Stichtag aktiv: ${s1.qualifying_started_at}` });
    } else if (!s0.passed) {
      qualControl = el("span", { class: "small muted", text: "Wird nach Stufe 0 (50+ Backtests & +R) freigeschaltet." });
    } else {
      qualControl = el("button", {
        type: "button",
        class: "btn btn-sm btn-primary",
        text: `Offizielles Qualifying ab ${state.todayEt} starten`,
        onClick: async () => {
          try {
            const nextCfg = { ...cfg, qualifying_started_at: state.todayEt };
            const res = await apiFetch("/api/config", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ if_revision: state.configRev, config: nextCfg }),
            });
            state.configRev = res.revision;
            state.config = res.config;
            await loadStageVault();
            renderVaultView();
            toast("Qualifying-Stichtag fixiert.", "ok");
          } catch (err) {
            if (err.status === 409) {
              await loadHealthAndConfig();
              renderVaultView();
              toast("Konfiguration war veraltet, neu geladen.", "err");
            } else {
              toast(`Fehler: ${err.message}`, "err");
            }
          }
        },
      });
    }

    root.appendChild(
      el("div", { class: "kpi-row", style: "margin-bottom:16px;" }, [
        el("div", { class: "kpi-cell" }, [
          el("span", { class: "kpi-label", text: "Stufe 0: Backtest-Fundament" }),
          el("span", { class: `kpi-val ${s0.passed ? "pos" : ""}`, text: s0.passed ? "Freigeschaltet" : "In Arbeit" }),
          el("span", { class: "small muted tabular", text: `${s0.complete_trades} / ${s0.target_trades} Trades · Exp: ${s0.expectancy_r || "n/a"} R` }),
        ]),
        el("div", { class: "kpi-cell" }, [
          el("span", { class: "kpi-label", text: "Stufe 1: Live-Sim Qualifying" }),
          el("span", { class: `kpi-val ${s1.passed ? "pos" : ""}`, text: s1.passed ? "Freigeschaltet" : `${s1.best_green_months} / ${s1.target_green_months} Monate` }),
          el("span", { class: "small muted tabular", text: `Disziplin: ${fmtNum(s1.discipline_score_pct, "\u00A0%")} (Ziel 90 %)` }),
          qualControl,
        ]),
        el("div", { class: "kpi-cell" }, [
          el("span", { class: "kpi-label", text: "Stufe 2+: Live & De-Risking" }),
          el("span", { class: `kpi-val ${s2.derisk_warning_triggered ? "neg" : ""} tabular`, text: `${s2.active_contracts} MNQ` }),
          el("span", { class: "small muted tabular", text: `Drawdown: ${fmtNum(s2.current_drawdown_pct, "\u00A0%")} (Grenze 10 %)` }),
        ]),
      ])
    );
  }

  // Links: Interaktiver Pechsträhnen-Simulator (Eingaben bleiben im State erhalten)
  const rsBal = el("input", {
    type: "number",
    step: "100",
    min: "500",
    value: state.riskSimInput.balanceEur,
    onInput: () => { state.riskSimInput.balanceEur = rsBal.value; },
  });
  const rsStop = el("input", {
    type: "number",
    step: "1",
    min: "5",
    value: state.riskSimInput.stopPoints,
    onInput: () => { state.riskSimInput.stopPoints = rsStop.value; },
  });
  const rsContracts = el("input", {
    type: "number",
    min: "1",
    max: "20",
    value: state.riskSimInput.contracts,
    onInput: () => { state.riskSimInput.contracts = rsContracts.value; },
  });
  const rsStreak = el("input", {
    type: "number",
    min: "1",
    max: "20",
    value: state.riskSimInput.streakLen,
    onInput: () => { state.riskSimInput.streakLen = rsStreak.value; },
  });
  const rsOut = el("div", { style: "margin-top:12px;" });

  const renderRiskSim = () => {
    clearNode(rsOut);
    const r = state.riskSimResult;
    if (!r) return;
    rsOut.appendChild(
      el("div", { class: "entry-card" }, [
        el("div", { class: "data-list" }, [
          el("div", { class: "data-row" }, [
            el("span", { class: "muted", text: "Risiko pro Trade (inkl. Gebühren)" }),
            el("strong", { class: "tabular", text: `${fmtEur(r.risk_per_trade_eur_cents)} (${fmtNum(r.risk_per_trade_pct, "\u00A0%")})` }),
          ]),
          el("div", { class: "data-row" }, [
            el("span", { class: "muted", text: "Gesamtverlust bei Pechsträhne" }),
            el("strong", { class: "neg tabular", text: `${fmtEur(r.streak_loss_eur_cents)} (-${fmtNum(r.streak_drawdown_pct, "\u00A0%")})` }),
          ]),
          el("div", { class: "data-row" }, [
            el("span", { class: "muted", text: "Restkapital nach Pechsträhne" }),
            el("strong", { class: "tabular", text: fmtEur(r.remaining_balance_eur_cents) }),
          ]),
        ]),
      ])
    );
  };
  renderRiskSim();

  const simPanel = el("div", { class: "panel" }, [
    el("div", { class: "panel-head" }, [
      el("h2", { class: "panel-title", text: "Pechsträhnen- & Kapital-Simulator" }),
    ]),
    el("div", { class: "form-grid" }, [
      el("label", { class: "field" }, [el("span", { text: "Kontogröße (EUR)" }), rsBal]),
      el("label", { class: "field" }, [el("span", { text: "Stop-Loss (Punkte)" }), rsStop]),
      el("label", { class: "field" }, [el("span", { text: "Kontrakte (MNQ)" }), rsContracts]),
      el("label", { class: "field" }, [el("span", { text: "Verlustserie (Trades in Folge)" }), rsStreak]),
    ]),
    el("div", { style: "margin-top:12px;" }, [
      el("button", {
        type: "button",
        class: "btn btn-primary",
        text: "Pechsträhne berechnen",
        onClick: async () => {
          try {
            state.riskSimResult = await apiFetch("/api/calc/risk-sim", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                account_balance_eur_cents: Math.round(parseNum(rsBal.value, 2500) * 100),
                stop_points: normDec(rsStop.value),
                contracts: Number(rsContracts.value) || 1,
                losing_streak_len: Number(rsStreak.value) || 6,
              }),
            });
            renderRiskSim();
          } catch (err) {
            toast(`Simulator-Fehler: ${err.message}`, "err");
          }
        },
      }),
    ]),
    rsOut,
  ]);

  const taxYears = Object.entries(taxMap);
  const taxPanel = el("div", { class: "panel secondary-focus" }, [
    el("div", { class: "panel-head" }, [
      el("h2", { class: "panel-title", text: "Steuer-Rücklage DE (Anlage KAP, nur LIVE)" }),
    ]),
    taxYears.length
      ? el(
          "div",
          { class: "data-list" },
          taxYears.map(([yr, d]) =>
            el("div", { class: "data-row" }, [
              el("span", { class: "tabular", text: `Jahr ${yr} · Netto: ${fmtEur(d.ytd_net_pnl_eur_cents)}` }),
              el("strong", { class: "warn tabular", text: `Rücklage: ${fmtEur(d.tax_reserve_eur_cents)}` }),
            ])
          )
        )
      : el("p", { class: "small muted", text: "Noch keine LIVE-Echtgeld-Trades vorhanden. Verluste im selben Kalenderjahr senken die Rücklage automatisch." }),
  ]);

  const cfgFx = el("input", { type: "text", value: cfg ? cfg.fx_eur_per_usd : "0.9200" });
  const cfgFee = el("input", { type: "number", min: "0", value: cfg ? String(cfg.default_fee_roundturn_usd_cents) : "150" });
  const cfgContracts = el("input", { type: "number", min: "1", max: "50", value: cfg ? String(cfg.active_contracts) : "1" });
  const cfgTax = el("input", { type: "text", value: cfg ? cfg.tax_rate_percent : "26.375" });
  const cfgAutoBriefing = el("input", { type: "checkbox", checked: cfg ? Boolean(cfg.auto_briefing_on_start) : true });
  const cfgBackfillDays = el("input", { type: "number", min: "0", max: "5", value: cfg ? String(cfg.auto_backfill_days ?? 5) : "5" });
  const cfgAtrWarn = el("input", { type: "text", value: cfg ? (cfg.briefing_atr_warn_pct || "70.00") : "70.00" });
  const cfgIbLarge = el("input", { type: "text", value: cfg ? (cfg.briefing_ib_large_points || "90.00") : "90.00" });
  const cfgMixedYellow = el("input", { type: "checkbox", checked: cfg ? Boolean(cfg.briefing_mixed_trend_yellow) : true });

  const cfgPanel = el("div", { class: "panel secondary-focus" }, [
    el("div", { class: "panel-head" }, [
      el("h2", { class: "panel-title", text: "Regelwerk- & Briefing-Parameter" }),
      el("span", { class: "small muted tabular", text: `Rev ${state.configRev}` }),
    ]),
    el("div", { class: "form-grid" }, [
      el("label", { class: "field" }, [el("span", { text: "FX EUR pro 1 USD" }), cfgFx]),
      el("label", { class: "field" }, [el("span", { text: "Gebühr Roundturn (US-Cents)" }), cfgFee]),
      el("label", { class: "field" }, [el("span", { text: "Aktive Kontrakte (MNQ)" }), cfgContracts]),
      el("label", { class: "field" }, [el("span", { text: "Steuersatz (%)" }), cfgTax]),
      el("label", { class: "field" }, [el("span", { text: "Fehlende Handelstage nachladen (0 bis 5)" }), cfgBackfillDays]),
      el("label", { class: "field" }, [el("span", { text: "ATR-Warnschwelle für Gelb (%)" }), cfgAtrWarn]),
      el("label", { class: "field" }, [el("span", { text: "Große Initial Balance Schwelle (Punkte)" }), cfgIbLarge]),
      el("div", { class: "field full" }, [
        el("div", { class: "check-list" }, [
          el("label", { class: "check-item" }, [cfgAutoBriefing, el("span", { text: "Automatisches Briefing beim Start & Phasenwechsel" })]),
          el("label", { class: "check-item" }, [cfgMixedYellow, el("span", { text: "Gemischte Trends (M/W/T) setzen Ampel auf Gelb" })]),
        ]),
      ]),
    ]),
    el("div", { style: "margin-top:12px;" }, [
      el("button", {
        type: "button",
        class: "btn",
        text: "Parameter speichern",
        onClick: async () => {
          try {
            const nextCfg = {
              ...cfg,
              fx_eur_per_usd: normDec(cfgFx.value),
              default_fee_roundturn_usd_cents: Number(cfgFee.value),
              active_contracts: Number(cfgContracts.value),
              tax_rate_percent: normDec(cfgTax.value),
              auto_briefing_on_start: cfgAutoBriefing.checked,
              auto_backfill_days: Number(cfgBackfillDays.value),
              briefing_atr_warn_pct: normDec(cfgAtrWarn.value),
              briefing_ib_large_points: normDec(cfgIbLarge.value),
              briefing_mixed_trend_yellow: cfgMixedYellow.checked,
            };
            const res = await apiFetch("/api/config", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ if_revision: state.configRev, config: nextCfg }),
            });
            state.configRev = res.revision;
            state.config = res.config;
            await Promise.all([
              loadBriefings(),
              loadStageVault(),
              loadModeData("LIVE"),
              loadModeData("LIVE-SIM"),
              loadModeData("BACKTEST"),
            ]);
            renderVaultView();
            toast("Parameter gespeichert.", "ok");
          } catch (err) {
            if (err.status === 409) {
              await loadHealthAndConfig();
              renderVaultView();
              toast("Konfiguration neu geladen.", "err");
            } else {
              toast(`Fehler: ${err.message}`, "err");
            }
          }
        },
      }),
    ]),
  ]);

  root.appendChild(el("div", { class: "split-grid even" }, [simPanel, el("div", { class: "stack" }, [taxPanel, cfgPanel])]));
}

/* -------------------------------------------------------------------------- */
/* Navigation, Fokus-Filter, Tag/Nacht-Modus & Strg+K Command Palette         */
/* -------------------------------------------------------------------------- */

function setView(viewName) {
  if (!VIEW_TITLES[viewName]) return;
  state.activeView = viewName;
  document.body.dataset.activeView = viewName;

  for (const name of Object.keys(VIEW_TITLES)) {
    const sec = document.getElementById(`view-${name}`);
    const isAct = name === viewName;
    sec.hidden = !isAct;
    sec.classList.toggle("is-active", isAct);
  }
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.view === viewName);
  });
  const mTitle = document.getElementById("mobile-view-title");
  if (mTitle) mTitle.textContent = VIEW_TITLES[viewName];

  updateEditorialBar();
  renderActiveView();
}

function renderActiveView() {
  if (state.activeView === "briefing") renderBriefingView();
  else if (state.activeView === "live") renderLiveView();
  else if (state.activeView === "backtest") renderBacktestView();
  else if (state.activeView === "journal") renderJournalView();
  else if (state.activeView === "vault") renderVaultView();
  else if (state.activeView === "learn") {
    const container = document.getElementById("view-learn");
    if (container) {
      renderLearnView(container, {
        el,
        clearNode,
        playbookId: state.activePlaybook,
        playbookSpec: getPlaybookSpec(state.activePlaybook),
        learnState: state.learnUiState,
        getProgress: () => state.learnProgress,
        saveProgress: async (nextProg) => {
          await saveLearnProgress(nextProg);
          await loadReplayPackAndReadiness();
        },
        toast,
      });
    }
  } else if (state.activeView === "replay") {
    const container = document.getElementById("view-replay");
    if (container) {
      renderReplayView(container, {
        el,
        clearNode,
        playbookId: state.activePlaybook,
        playbookSpec: getPlaybookSpec(state.activePlaybook),
        replayState: state.replayUiState,
        getPack: () => state.replayPack,
        getConfig: () => state.config,
        getProgress: () => state.learnProgress,
        saveProgress: saveLearnProgress,
        getReadiness: () => state.readinessReport,
        refreshReplayData: refreshReplayAndVault,
        apiFetch,
        toast,
      });
    }
  }
}

function toggleFocusMode() {
  const active = document.body.classList.toggle("focus-mode");
  document.getElementById("btn-focus-toggle").setAttribute("aria-pressed", String(active));
  document.getElementById("btn-mobile-focus").setAttribute("aria-pressed", String(active));
  toast(active ? "Fokus-Filter aktiv: Nebentabellen ausgeblendet." : "Fokus-Filter aus: Alle Details sichtbar.", "ok");
}

function syncThemeAria(theme) {
  const isLight = theme === "light";
  const label = document.getElementById("theme-label");
  if (label) label.textContent = isLight ? "Nacht-Modus" : "Tag-Modus";
  document.getElementById("btn-theme-toggle").setAttribute("aria-pressed", String(isLight));
  document.getElementById("btn-mobile-theme").setAttribute("aria-pressed", String(isLight));
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute("content", isLight ? "#F6F7F9" : "#0B0D11");
}

function toggleTheme() {
  const html = document.documentElement;
  const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
  html.setAttribute("data-theme", next);
  localStorage.setItem("edge-theme", next);
  syncThemeAria(next);
  if (state.activeView === "replay") {
    renderActiveView();
  }
}

function openCommandPalette() {
  const dialog = document.getElementById("cmd-dialog");
  const input = document.getElementById("cmd-search");
  const list = document.getElementById("cmd-list");

  const standaloneOnly = isStandalonePwa();
  const commands = [
    { label: "Playbook wechseln (3er-Hub öffnen)", hint: "P", run: () => openPlaybookHub() },
    { label: "Zu Briefing wechseln", hint: "1", run: () => setView("briefing") },
    ...(standaloneOnly
      ? []
      : [
          { label: "Zu Live-Sim Cockpit wechseln", hint: "2", run: () => setView("live") },
          { label: "Zu Backtest-Studio wechseln", hint: "3", run: () => setView("backtest") },
        ]),
    { label: "Zu Journal wechseln", hint: "4", run: () => setView("journal") },
    ...(standaloneOnly
      ? []
      : [{ label: "Zu Stufenplan & Rechner wechseln", hint: "5", run: () => setView("vault") }]),
    { label: "Zu Lernen & SM-2 Drills wechseln", hint: "6", run: () => setView("learn") },
    { label: "Zu Replay-Trainer & Readiness wechseln", hint: "7", run: () => setView("replay") },
    { label: "Fokus-Filter umschalten", hint: "F", run: () => toggleFocusMode() },
    { label: "Tag- oder Nacht-Modus umschalten", hint: "T", run: () => toggleTheme() },
  ];

  const renderCmds = (q) => {
    clearNode(list);
    const term = q.trim().toLowerCase();
    for (const cmd of commands) {
      if (term && !cmd.label.toLowerCase().includes(term)) continue;
      list.appendChild(
        el(
          "button",
          {
            type: "button",
            class: "cmd-item",
            onClick: () => {
              dialog.close();
              cmd.run();
            },
          },
          [el("span", { text: cmd.label }), el("kbd", { text: cmd.hint })]
        )
      );
    }
  };

  input.value = "";
  renderCmds("");
  input.oninput = () => renderCmds(input.value);
  dialog.showModal();
  input.focus();
}

function wireShellEvents() {
  const savedTheme = localStorage.getItem("edge-theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    document.documentElement.setAttribute("data-theme", savedTheme);
    syncThemeAria(savedTheme);
  } else {
    syncThemeAria("dark");
  }

  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });

  document.getElementById("btn-focus-toggle").addEventListener("click", toggleFocusMode);
  document.getElementById("btn-mobile-focus").addEventListener("click", toggleFocusMode);
  document.getElementById("btn-theme-toggle").addEventListener("click", toggleTheme);
  document.getElementById("btn-mobile-theme").addEventListener("click", toggleTheme);
  document.getElementById("btn-command-palette").addEventListener("click", openCommandPalette);
  document.getElementById("btn-mobile-cmd").addEventListener("click", openCommandPalette);
  const btnPbDesk = document.getElementById("btn-playbook-desktop");
  if (btnPbDesk) btnPbDesk.addEventListener("click", openPlaybookHub);
  const btnPbMob = document.getElementById("btn-playbook-mobile");
  if (btnPbMob) btnPbMob.addEventListener("click", openPlaybookHub);
  const btnPbClose = document.getElementById("playbook-hub-close");
  if (btnPbClose) btnPbClose.addEventListener("click", () => document.getElementById("playbook-hub-dialog").close());
  document.getElementById("cmd-close").addEventListener("click", () => document.getElementById("cmd-dialog").close());
  document.getElementById("lightbox-close").addEventListener("click", () => document.getElementById("lightbox-dialog").close());

  document.getElementById("confirm-cancel").addEventListener("click", () => {
    state.pendingConfirmAction = null;
    document.getElementById("confirm-dialog").close();
  });
  document.getElementById("confirm-ok").addEventListener("click", async () => {
    const fn = state.pendingConfirmAction;
    state.pendingConfirmAction = null;
    document.getElementById("confirm-dialog").close();
    if (fn) await fn();
  });

  document.getElementById("override-cancel").addEventListener("click", () => {
    state.pendingOverridePayload = null;
    document.getElementById("override-dialog").close();
  });
  document.getElementById("override-confirm").addEventListener("click", async () => {
    const reason = document.getElementById("override-reason-input").value.trim();
    if (reason.length < 10) {
      toast("Bitte mindestens 10 Zeichen ehrliche Begründung angeben.", "err");
      return;
    }
    const base = state.pendingOverridePayload;
    if (!base) return;
    try {
      await apiFetch("/api/trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...base,
          override_lockout: true,
          override_reason: reason,
        }),
      });
      state.pendingOverridePayload = null;
      state.draftScreenshotLive = null;
      document.getElementById("override-dialog").close();
      await Promise.all([loadModeData(base.mode), loadStageVault()]);
      updateEditorialBar();
      renderLiveView();
      toast("Override als Regelverstoß (Note C) protokolliert.", "err");
    } catch (err) {
      if (err.status === 409) {
        await loadModeData(base.mode);
        renderLiveView();
        toast("Revision war veraltet, Daten neu geladen.", "err");
      } else {
        toast(`Override fehlgeschlagen: ${err.message}`, "err");
      }
    }
  });

  // Globaler Strg+V Bild-Paste-Listener (behaelt alle ungespeicherten Formularwerte!)
  document.addEventListener("paste", async (event) => {
    if (!state.activePasteCallback) return;
    const items = event.clipboardData ? Array.from(event.clipboardData.items) : [];
    const imgItem = items.find((item) => item.type.startsWith("image/"));
    if (!imgItem) return;
    event.preventDefault();
    const blob = imgItem.getAsFile();
    if (!blob) return;
    try {
      toast("Screenshot wird komprimiert und gespeichert ...", "ok");
      const shotId = await uploadClipboardImage(blob);
      state.activePasteCallback(shotId);
      toast("Screenshot angehängt (Eingaben bleiben erhalten).", "ok");
    } catch (err) {
      toast(`Screenshot-Upload fehlgeschlagen: ${err.message}`, "err");
    }
  });

  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openCommandPalette();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector("dialog[open]")) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "1") setView("briefing");
    else if (e.key === "2") setView("live");
    else if (e.key === "3") setView("backtest");
    else if (e.key === "4") setView("journal");
    else if (e.key === "5") setView("vault");
    else if (e.key === "6") setView("learn");
    else if (e.key === "7") setView("replay");
    else if (e.key.toLowerCase() === "f") toggleFocusMode();
    else if (e.key.toLowerCase() === "t") toggleTheme();
    else if (e.key.toLowerCase() === "p") openPlaybookHub();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  wireShellEvents();
  try {
    const isMobilePwa = await detectRuntimeMode();
    if (isMobilePwa) {
      document.body.classList.add("is-standalone");
      state.journalMode = "BACKTEST";
    }
    await refreshAll();
    if (isMobilePwa) {
      const hasStartedTheory =
        (state.learnProgress && (state.learnProgress.completed_modules || []).length > 0) ||
        (state.readinessReport && state.readinessReport.blind_trade_count > 0);
      setView(hasStartedTheory ? "replay" : "learn");
      toast(
        hasStartedTheory
          ? "Offline-Handy-Modus (Stufe 0): Replay, Lernen, Journal & Briefing bereit."
          : "Willkommen in Stufe 0: Starte mit Modul 01 im Lernpfad oder wechsle unten zu Replay.",
        "ok"
      );
    } else {
      await runAutoBriefingSync(true, false);
    }
  } catch (err) {
    toast(`Verbindung fehlgeschlagen: ${err.message}`, "err");
  }

  setInterval(async () => {
    try {
      const h = await apiFetch("/api/health");
      const nextPhase = h.recommended_briefing_phase || state.recommendedPhase;
      const nextGlobex = h.globex_trading_date_et || h.today_et;
      const changed = nextPhase !== state.recommendedPhase || nextGlobex !== state.globexTodayEt;
      state.todayEt = h.today_et;
      state.globexTodayEt = nextGlobex;
      state.recommendedPhase = nextPhase;
      if (changed) {
        state.briefingPhase = nextPhase;
        const etEl = document.getElementById("sidebar-today-et");
        if (etEl) {
          const win = getBerlinSessionWindows(state.globexTodayEt || state.todayEt);
          etEl.textContent = `Fenster: ${win.entry_start} bis ${win.time_stop} ${win.tz_label}${win.is_dst_mismatch ? " (DST -1 Std.)" : ""}`;
        }
        updateEditorialBar();
        if (state.config && state.config.auto_briefing_on_start) {
          await runAutoBriefingSync(true, false);
        }
      }
    } catch (_) {
      // Ruhiger Hintergrund-Poll ohne Stoerung bei voruebergehendem Offline-Status
    }
  }, 300000);
});
