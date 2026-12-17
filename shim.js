/* Edge (MNQ): Dual-Mode PWA Shim (FastAPI lokal ODER 100 % Offline-Handy-PWA mit IndexedDB + localStorage) */

import {
  DEFAULT_PLAYBOOK_ID,
  getActivePlaybookId,
  getPlaybookSpec,
  listPlaybookSpecs,
  normalizePlaybookId,
} from "./playbooks.js";
import {
  buildSessionBriefingContext,
  computeSyncReplayHash,
  evaluatePhase2ReadinessLocal,
  evaluateReplayTrade,
} from "./replay_engine.js";
import { createEmptyLearnProgress, mergeLearnProgressLocal } from "./sm2.js";
import { getBerlinSessionWindows } from "./time_display.js";

const IDB_NAME = "edge_mobile_db_v1";
const IDB_STORE = "state_kv";
const IDB_KEY_BASE = "standalone_state";
const LS_FALLBACK_KEY_BASE = "edge_mobile_state_v1";

function idbKeyForPlaybook(playbookId) {
  const pid = normalizePlaybookId(playbookId);
  return pid === DEFAULT_PLAYBOOK_ID ? IDB_KEY_BASE : `${IDB_KEY_BASE}__${pid}`;
}

function lsKeyForPlaybook(playbookId) {
  const pid = normalizePlaybookId(playbookId);
  return pid === DEFAULT_PLAYBOOK_ID ? LS_FALLBACK_KEY_BASE : `${LS_FALLBACK_KEY_BASE}__${pid}`;
}

function defaultConfigForPlaybook(playbookId) {
  const spec = getPlaybookSpec(playbookId);
  return {
    ...DEFAULT_CONFIG,
    stop_min_ticks: spec.stop_min_ticks,
    stop_max_ticks: spec.stop_max_ticks,
    default_replay_rr: spec.default_rr,
  };
}

const DEFAULT_CONFIG = {
  instrument: "MNQ",
  tick_size: "0.25",
  tick_value_usd_cents: 50,
  default_fee_roundturn_usd_cents: 150,
  stop_min_ticks: 48,
  stop_max_ticks: 100,
  daily_max_trades_live_sim: 1,
  daily_max_trades_live: 1,
  fx_eur_per_usd: "0.9200",
  tax_rate_percent: "26.375",
  qualifying_started_at: null,
  sim_starting_balance_usd_cents: 250000,
  live_starting_balance_usd_cents: 250000,
  account_stage: "STAGE_0_BACKTEST",
  active_contracts: 1,
  auto_briefing_on_start: false,
  auto_backfill_days: 0,
  briefing_atr_warn_pct: "70.00",
  briefing_ib_large_points: "90.00",
  briefing_mixed_trend_yellow: true,
  briefing_red_news_keywords: ["FOMC", "CPI", "NFP"],
  default_replay_rr: "2.0",
};

let standaloneMode = false;
let initialized = false;
let cachedPack = null;
let cachedLatestBriefing = undefined;
const localStateByPlaybook = {};

function makeUuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function emptyStandaloneState(playbookId = DEFAULT_PLAYBOOK_ID) {
  return {
    schema_version: 1,
    playbook_id: normalizePlaybookId(playbookId),
    updated_at: new Date().toISOString(),
    config: defaultConfigForPlaybook(playbookId),
    blind_trades: [],
    coach_trades: [],
    day_logs: [],
    briefing_reviews: [],
    learn_progress: createEmptyLearnProgress(),
    revisions: { trades_backtest: 0, replay_coach: 0, journal: 0, learn_progress: 0, briefings: 0, config: 0 },
  };
}

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readIdbState(playbookId) {
  try {
    const db = await openIdb();
    if (!db) return null;
    const key = idbKeyForPlaybook(playbookId);
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

async function writeIdbState(playbookId, stateObj) {
  try {
    const db = await openIdb();
    if (!db) return;
    const key = idbKeyForPlaybook(playbookId);
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(stateObj, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {
    // Fallback liegt in localStorage
  }
}

function readLsState(playbookId) {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(lsKeyForPlaybook(playbookId));
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function writeLsState(playbookId, stateObj) {
  try {
    if (typeof localStorage === "undefined") return;
    // Speichert niemals replay_pack.json, nur die kleinen Nutzerdaten
    localStorage.setItem(lsKeyForPlaybook(playbookId), JSON.stringify(stateObj));
  } catch (_) {
    // Best-Effort-Fallback (z. B. QuotaExceededError unterdruecken)
  }
}

async function persistLocalState(playbookId = getActivePlaybookId()) {
  const pid = normalizePlaybookId(playbookId);
  const st = localStateByPlaybook[pid];
  if (!st) return;
  st.updated_at = new Date().toISOString();
  await writeIdbState(pid, st);
  writeLsState(pid, st);
}

async function ensureLocalStateLoaded(playbookId = getActivePlaybookId()) {
  const pid = normalizePlaybookId(playbookId);
  if (localStateByPlaybook[pid]) return localStateByPlaybook[pid];
  const [idbObj, lsObj] = await Promise.all([readIdbState(pid), Promise.resolve(readLsState(pid))]);
  let st = null;
  if (idbObj && lsObj) {
    st = String(idbObj.updated_at || "") >= String(lsObj.updated_at || "") ? idbObj : lsObj;
  } else {
    st = idbObj || lsObj || emptyStandaloneState(pid);
  }
  st.playbook_id = pid;
  st.config = { ...defaultConfigForPlaybook(pid), ...(st.config || {}) };
  st.blind_trades = Array.isArray(st.blind_trades) ? st.blind_trades : [];
  st.coach_trades = Array.isArray(st.coach_trades) ? st.coach_trades : [];
  st.day_logs = Array.isArray(st.day_logs) ? st.day_logs : [];
  st.briefing_reviews = Array.isArray(st.briefing_reviews) ? st.briefing_reviews : [];
  st.learn_progress = st.learn_progress || createEmptyLearnProgress();
  st.revisions = {
    trades_backtest: 0,
    replay_coach: 0,
    journal: 0,
    learn_progress: 0,
    briefings: 0,
    config: 0,
    ...(st.revisions || {}),
  };
  localStateByPlaybook[pid] = st;
  return st;
}

async function loadStaticLatestBriefing() {
  if (cachedLatestBriefing !== undefined) return cachedLatestBriefing;
  try {
    const resp = await fetch("./latest_briefing.json");
    if (!resp.ok) {
      cachedLatestBriefing = null;
      return null;
    }
    const parsed = await resp.json();
    cachedLatestBriefing = parsed && parsed.id && parsed.trading_date ? parsed : null;
    return cachedLatestBriefing;
  } catch (_) {
    cachedLatestBriefing = null;
    return null;
  }
}

async function loadStaticReplayPack() {
  if (cachedPack) return cachedPack;
  const resp = await fetch("./replay_pack.json");
  if (!resp.ok) {
    cachedPack = { schema_version: 1, instrument: "NQ=F", generated_at: new Date().toISOString(), sessions: [] };
    return cachedPack;
  }
  cachedPack = await resp.json();
  return cachedPack;
}

export async function detectRuntimeMode() {
  if (initialized) return standaloneMode;
  initialized = true;
  if (typeof location !== "undefined" && location.hostname.endsWith("github.io")) {
    standaloneMode = true;
    await ensureLocalStateLoaded();
    return true;
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    const resp = await fetch("./api/health", { signal: ctrl.signal });
    clearTimeout(timer);
    if (resp.ok) {
      const ct = resp.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        standaloneMode = false;
        return false;
      }
    }
  } catch (_) {
    // Kein lokaler Server erreichbar -> Offline-PWA-Modus
  }
  standaloneMode = true;
  await ensureLocalStateLoaded();
  return true;
}

export function isStandalonePwa() {
  return standaloneMode;
}

export async function buildMobileSyncExportBundle(playbookId = null) {
  const pid = normalizePlaybookId(playbookId || getActivePlaybookId());
  if (standaloneMode) {
    const st = await ensureLocalStateLoaded(pid);
    const rootSt = pid === DEFAULT_PLAYBOOK_ID ? st : await ensureLocalStateLoaded(DEFAULT_PLAYBOOK_ID);
    return {
      schema_version: 1,
      playbook_id: pid,
      exported_at: new Date().toISOString(),
      blind_trades: st.blind_trades || [],
      coach_trades: st.coach_trades || [],
      day_logs: st.day_logs || [],
      briefing_reviews: rootSt.briefing_reviews || [],
      learn_progress: st.learn_progress || createEmptyLearnProgress(),
    };
  }
  const pbHeaders = { "X-Edge-Playbook": pid };
  const [btRes, journalRes, learnRes] = await Promise.all([
    fetch("./api/trades?mode=BACKTEST", { headers: pbHeaders }).then((r) => r.json()),
    fetch("./api/journal", { headers: pbHeaders }).then((r) => r.json()),
    fetch("./api/learn/progress", { headers: pbHeaders }).then((r) => r.json()),
  ]);
  return {
    schema_version: 1,
    playbook_id: pid,
    exported_at: new Date().toISOString(),
    blind_trades: (btRes.trades || []).filter((t) => t.source_origin === "REPLAY_BLIND"),
    coach_trades: [],
    day_logs: (journalRes.entries || []).filter((e) => e.source_origin === "REPLAY_BLIND"),
    briefing_reviews: [],
    learn_progress: learnRes.progress || createEmptyLearnProgress(),
  };
}

export async function importBackupIntoStandalone(bundle, explicitPlaybookId = null) {
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) {
    throw new Error("Ungültiges Backup-Format (JSON-Objekt erwartet).");
  }
  const targetPid = normalizePlaybookId(explicitPlaybookId || bundle.playbook_id || DEFAULT_PLAYBOOK_ID);
  const targetSpec = getPlaybookSpec(targetPid);
  if (!targetSpec || targetSpec.status !== "active") {
    throw new Error(`Playbook '${targetPid}' ist noch nicht freigeschaltet und kann kein Backup importieren.`);
  }
  const st = await ensureLocalStateLoaded(targetPid);
  const rootSt = targetPid === DEFAULT_PLAYBOOK_ID ? st : await ensureLocalStateLoaded(DEFAULT_PLAYBOOK_ID);
  const btHashes = new Set(st.blind_trades.map((t) => t.import_hash).filter(Boolean));
  const btSessions = new Set([
    ...(st.learn_progress.completed_blind_sessions || []),
    ...st.blind_trades.map((t) => t.replay_session_id).filter(Boolean),
    ...st.day_logs
      .filter(
        (d) =>
          d.source_origin === "REPLAY_BLIND" &&
          (d.entry_type === "NO_TRADE" || d.entry_type === "MISSED_SETUP") &&
          d.replay_session_id
      )
      .map((d) => d.replay_session_id),
  ]);
  const derivedCompleted = new Set(st.learn_progress.completed_blind_sessions || []);

  let addedBlind = 0;
  for (const t of Array.isArray(bundle.blind_trades) ? bundle.blind_trades : []) {
    if (!t || typeof t !== "object" || !t.replay_session_id) continue;
    if ((t.import_hash && btHashes.has(t.import_hash)) || btSessions.has(t.replay_session_id)) {
      continue;
    }
    st.blind_trades.push({ ...t, mode: "BACKTEST", source_origin: "REPLAY_BLIND", screenshot_id: null });
    if (t.import_hash) btHashes.add(t.import_hash);
    btSessions.add(t.replay_session_id);
    derivedCompleted.add(t.replay_session_id);
    addedBlind += 1;
  }

  const coachHashes = new Set(st.coach_trades.map((t) => t.import_hash).filter(Boolean));
  const coachIds = new Set(st.coach_trades.map((t) => t.id).filter(Boolean));
  let addedCoach = 0;
  for (const c of Array.isArray(bundle.coach_trades) ? bundle.coach_trades : []) {
    if (!c || typeof c !== "object") continue;
    if ((c.import_hash && coachHashes.has(c.import_hash)) || (c.id && coachIds.has(c.id))) continue;
    st.coach_trades.push({ ...c, mode: "BACKTEST", source_origin: "REPLAY_COACH", screenshot_id: null });
    if (c.import_hash) coachHashes.add(c.import_hash);
    if (c.id) coachIds.add(c.id);
    addedCoach += 1;
  }

  const logHashes = new Set(st.day_logs.map((d) => d.import_hash).filter(Boolean));
  let addedLogs = 0;
  for (const d of Array.isArray(bundle.day_logs) ? bundle.day_logs : []) {
    if (!d || typeof d !== "object") continue;
    if (d.import_hash && logHashes.has(d.import_hash)) continue;
    const isBlindNoTrade =
      d.source_origin === "REPLAY_BLIND" &&
      (d.entry_type === "NO_TRADE" || d.entry_type === "MISSED_SETUP") &&
      d.replay_session_id;
    if (isBlindNoTrade && btSessions.has(d.replay_session_id)) continue;
    st.day_logs.push({ ...d, screenshot_id: null });
    if (d.import_hash) logHashes.add(d.import_hash);
    if (isBlindNoTrade) {
      btSessions.add(d.replay_session_id);
      derivedCompleted.add(d.replay_session_id);
    }
    addedLogs += 1;
  }

  const incomingProg =
    bundle.learn_progress && typeof bundle.learn_progress === "object"
      ? {
          ...bundle.learn_progress,
          completed_blind_sessions: Array.from(
            new Set([...(bundle.learn_progress.completed_blind_sessions || []), ...derivedCompleted])
          ).sort(),
        }
      : {
          ...createEmptyLearnProgress(),
          completed_blind_sessions: Array.from(derivedCompleted).sort(),
        };
  const revMap = new Map(
    (rootSt.briefing_reviews || []).map((r) => [r.briefing_id || r.trading_date, r])
  );
  for (const r of Array.isArray(bundle.briefing_reviews) ? bundle.briefing_reviews : []) {
    if (!r || typeof r !== "object" || !r.trading_date || !r.accuracy) continue;
    const key = r.briefing_id || r.trading_date;
    const prev = revMap.get(key);
    if (!prev || String(r.reviewed_at || "") >= String(prev.reviewed_at || "")) {
      revMap.set(key, r);
    }
  }
  rootSt.briefing_reviews = Array.from(revMap.values());

  st.learn_progress = mergeLearnProgressLocal(st.learn_progress, incomingProg);
  await persistLocalState(targetPid);
  if (rootSt !== st) {
    await persistLocalState(DEFAULT_PLAYBOOK_ID);
  }
  return { playbookId: targetPid, addedBlind, addedCoach, addedLogs };
}

/**
 * Einheitlicher API-Router fuer app.js:
 * - Lokal am PC: direkt an FastAPI (mit relativem Pfad ./api/... und X-Edge-Playbook Header)
 * - Unterwegs am Handy (Standalone PWA): bedient alle Mobile-Kernrouten 100 % offline je Playbook.
 */
export async function edgeFetch(path, options = {}) {
  await detectRuntimeMode();
  const normalizedPath = path.startsWith("/") ? `.${path}` : path;
  const activePb = normalizePlaybookId(options.playbookId || getActivePlaybookId());

  if (!standaloneMode) {
    const headers = { "X-Edge-Playbook": activePb, ...(options.headers || {}) };
    const fetchOpts = { ...options, headers };
    delete fetchOpts.playbookId;
    const resp = await fetch(normalizedPath, fetchOpts);
    const ct = resp.headers.get("content-type") || "";
    const body = ct.includes("application/json") ? await resp.json() : await resp.text();
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`;
      if (body && typeof body === "object") {
        if (Array.isArray(body.detail)) {
          msg = body.detail.map((item) => item.msg || JSON.stringify(item)).join("; ");
        } else {
          msg = body.detail || body.error || msg;
        }
      } else if (typeof body === "string" && body) {
        msg = body;
      }
      const err = new Error(msg);
      err.status = resp.status;
      err.body = body;
      throw err;
    }
    return body;
  }

  return handleStandaloneRoute(path, options, activePb);
}

async function handleStandaloneRoute(path, options, activePb = getActivePlaybookId()) {
  const pid = normalizePlaybookId(activePb);
  const st = await ensureLocalStateLoaded(pid);
  const rootSt = pid === DEFAULT_PLAYBOOK_ID ? st : await ensureLocalStateLoaded(DEFAULT_PLAYBOOK_ID);
  const method = (options.method || "GET").toUpperCase();
  const bodyObj = options.body && typeof options.body === "string" ? JSON.parse(options.body) : null;
  const [pathname, queryStr] = path.split("?");
  const params = new URLSearchParams(queryStr || "");

  if (pathname === "/api/playbooks" && method === "GET") {
    const items = [];
    for (const spec of listPlaybookSpecs()) {
      let stats = {
        completed_modules: 0,
        total_modules: (spec.mandatory_module_ids || []).length,
        mastered_drills: 0,
        total_drills: (spec.mandatory_drill_ids || []).length,
        blind_trades: 0,
        live_sim_trades: 0,
        passed_gates: 0,
        total_gates: 6,
        overall_ready: false,
      };
      if (spec.status === "active") {
        const pbSt = await ensureLocalStateLoaded(spec.id);
        const rep = evaluatePhase2ReadinessLocal(
          pbSt.blind_trades,
          pbSt.day_logs,
          pbSt.learn_progress,
          pbSt.config,
          pbSt.coach_trades,
          spec.id
        );
        const curT = rep.gates.theory_drills.current;
        stats = {
          completed_modules: curT.completed_modules,
          total_modules: curT.total_modules,
          mastered_drills: curT.mastered_drills,
          total_drills: curT.total_drills,
          blind_trades: rep.blind_trade_count,
          live_sim_trades: 0,
          passed_gates: rep.passed_gates,
          total_gates: rep.total_gates,
          overall_ready: rep.overall_ready,
        };
      }
      items.push({
        ...spec,
        mandatory_modules_count: (spec.mandatory_module_ids || []).length,
        mandatory_drills_count: (spec.mandatory_drill_ids || []).length,
        stats,
      });
    }
    return { active_playbook: pid, playbooks: items };
  }

  if (pathname === "/api/health") {
    const today = new Date().toISOString().slice(0, 10);
    const win = getBerlinSessionWindows(today);
    return {
      status: "standalone_pwa",
      today_et: today,
      globex_trading_date_et: today,
      recommended_briefing_phase: "LIVE_DESKTOP",
      berlin_windows: win,
      is_dst_mismatch: Boolean(win.is_dst_mismatch),
      standalone: true,
    };
  }

  if (pathname === "/api/config" && method === "GET") {
    return { revision: st.revisions.config, config: st.config };
  }

  if (pathname === "/api/config" && method === "PUT") {
    st.config = { ...st.config, ...(bodyObj && bodyObj.config ? bodyObj.config : {}) };
    st.revisions.config += 1;
    await persistLocalState(pid);
    return { playbook_id: pid, revision: st.revisions.config, config: st.config };
  }

  if (pathname === "/api/replay/pack") {
    return await loadStaticReplayPack();
  }

  if (pathname === "/api/replay/evaluate" && method === "POST") {
    const pack = await loadStaticReplayPack();
    const session = (pack.sessions || []).find((s) => s.session_id === bodyObj.session_id);
    if (!session) throw Object.assign(new Error("Session nicht gefunden."), { status: 404 });
    return evaluateReplayTrade(session, { playbook_id: pid, ...bodyObj }, st.config);
  }

  if (pathname === "/api/replay/commit-trade" && method === "POST") {
    const pack = await loadStaticReplayPack();
    const session = (pack.sessions || []).find((s) => s.session_id === bodyObj.session_id);
    if (!session) throw Object.assign(new Error("Session nicht gefunden."), { status: 404 });

    if (
      bodyObj.replay_mode === "BLIND" &&
      (st.learn_progress.completed_blind_sessions || []).includes(session.session_id)
    ) {
      throw Object.assign(
        new Error(`Blind-Session '${session.session_id}' wurde bereits abgeschlossen und ist gesperrt.`),
        { status: 423 }
      );
    }

    const evalRes = evaluateReplayTrade(session, { playbook_id: pid, ...bodyObj }, st.config);
    const nowIso = new Date().toISOString();
    const gradeRank = { A: 0, B: 1, C: 2 };
    const reqGrade = bodyObj.process_grade || "A";
    const recGrade = evalRes.recommended_grade || "A";
    const rawGrade =
      (gradeRank[recGrade] ?? 0) >= (gradeRank[reqGrade] ?? 0) ? recGrade : reqGrade;
    const trade = {
      id: makeUuid(),
      mode: "BACKTEST",
      status: "COMPLETE",
      trading_date: session.trading_date,
      entry_time_et: evalRes.entry_time_et,
      logged_at: nowIso,
      setup: evalRes.setup,
      direction: evalRes.direction,
      contracts: evalRes.contracts,
      entry_price: evalRes.entry_price,
      exit_price: evalRes.exit_price,
      stop_ticks: evalRes.stop_ticks,
      pnl_ticks: evalRes.pnl_ticks,
      gross_pnl_usd_cents: evalRes.gross_pnl_usd_cents,
      fees_usd_cents: evalRes.fees_usd_cents,
      net_pnl_usd_cents: evalRes.net_pnl_usd_cents,
      fx_eur_per_usd: st.config.fx_eur_per_usd,
      exit_reason: evalRes.exit_reason,
      hypotheses: evalRes.hypotheses,
      process_grade: rawGrade,
      rule_violation: Boolean(evalRes.enforced_rule_violation || rawGrade === "C"),
      guardrail_warning: evalRes.guardrail_warning,
      override_lockout: false,
      override_reason: null,
      emotion_chips: bodyObj.emotion_chips || [],
      market_day_chip: bodyObj.market_day_chip || null,
      notes: String(bodyObj.notes || "").trim(),
      screenshot_id: null,
      import_hash: evalRes.import_hash,
      briefing_id: session.session_id,
      briefing_context: evalRes.briefing_context,
      source_origin: evalRes.source_origin,
      replay_session_id: session.session_id,
      replay_diagnostics: evalRes.diagnostics,
    };

    if (bodyObj.replay_mode === "BLIND") {
      st.blind_trades.push(trade);
      st.revisions.trades_backtest += 1;
      const done = new Set(st.learn_progress.completed_blind_sessions || []);
      done.add(session.session_id);
      st.learn_progress.completed_blind_sessions = Array.from(done).sort();
      if (st.learn_progress.active_blind_progress) {
        delete st.learn_progress.active_blind_progress[session.session_id];
      }
      st.learn_progress.updated_at = nowIso;
      st.revisions.learn_progress += 1;
    } else {
      st.coach_trades.push(trade);
      st.revisions.replay_coach += 1;
    }
    await persistLocalState(pid);
    return {
      playbook_id: pid,
      trade,
      evaluation: evalRes,
      target_revision:
        bodyObj.replay_mode === "BLIND" ? st.revisions.trades_backtest : st.revisions.replay_coach,
      learn_revision: st.revisions.learn_progress,
    };
  }

  if (pathname === "/api/replay/commit-daylog" && method === "POST") {
    const pack = await loadStaticReplayPack();
    const session = (pack.sessions || []).find((s) => s.session_id === bodyObj.session_id);
    if (!session) throw Object.assign(new Error("Session nicht gefunden."), { status: 404 });

    const shouldLock =
      bodyObj.replay_mode === "BLIND" &&
      (bodyObj.entry_type === "NO_TRADE" || bodyObj.entry_type === "MISSED_SETUP");
    if (shouldLock && (st.learn_progress.completed_blind_sessions || []).includes(session.session_id)) {
      throw Object.assign(new Error("Blind-Session bereits abgeschlossen."), { status: 423 });
    }
    const nowIso = new Date().toISOString();
    const srcOrigin = bodyObj.replay_mode === "BLIND" ? "REPLAY_BLIND" : "REPLAY_COACH";
    const dayLog = {
      id: makeUuid(),
      mode: "BACKTEST",
      trading_date: session.trading_date,
      entry_type: bodyObj.entry_type,
      pre_check: null,
      emotion_chips: bodyObj.emotion_chips || [],
      market_day_chip: bodyObj.market_day_chip || null,
      notes: String(bodyObj.notes || "").trim(),
      screenshot_id: null,
      logged_at: nowIso,
      briefing_id: session.session_id,
      briefing_context: buildSessionBriefingContext(session),
      source_origin: srcOrigin,
      replay_session_id: session.session_id,
      import_hash: computeSyncReplayHash("REPLAY_DAYLOG", [
        srcOrigin,
        session.session_id,
        bodyObj.entry_type,
        session.trading_date,
      ]),
    };
    st.day_logs.push(dayLog);
    st.revisions.journal += 1;
    if (shouldLock) {
      const done = new Set(st.learn_progress.completed_blind_sessions || []);
      done.add(session.session_id);
      st.learn_progress.completed_blind_sessions = Array.from(done).sort();
      if (st.learn_progress.active_blind_progress) {
        delete st.learn_progress.active_blind_progress[session.session_id];
      }
      st.learn_progress.updated_at = nowIso;
      st.revisions.learn_progress += 1;
    }
    await persistLocalState(pid);
    return {
      playbook_id: pid,
      day_log: dayLog,
      journal_revision: st.revisions.journal,
      learn_revision: st.revisions.learn_progress,
    };
  }

  if (pathname === "/api/learn/progress" && method === "GET") {
    return { playbook_id: pid, revision: st.revisions.learn_progress, progress: st.learn_progress };
  }

  if (pathname === "/api/learn/progress" && method === "PUT") {
    const incoming = (bodyObj && bodyObj.progress) || createEmptyLearnProgress();
    const mergedCompleted = Array.from(
      new Set([...(st.learn_progress.completed_blind_sessions || []), ...(incoming.completed_blind_sessions || [])])
    ).sort();
    const completedSet = new Set(mergedCompleted);
    const mergedActive = {};
    const curActive = st.learn_progress.active_blind_progress || {};
    const incActive = incoming.active_blind_progress || {};
    for (const sid of new Set([...Object.keys(curActive), ...Object.keys(incActive)])) {
      if (completedSet.has(sid)) continue;
      mergedActive[sid] = Math.max(Number(curActive[sid] || 0), Number(incActive[sid] || 0));
    }
    st.learn_progress = {
      ...incoming,
      completed_blind_sessions: mergedCompleted,
      active_blind_progress: mergedActive,
      updated_at: new Date().toISOString(),
    };
    st.revisions.learn_progress += 1;
    await persistLocalState(pid);
    return { playbook_id: pid, revision: st.revisions.learn_progress, progress: st.learn_progress };
  }

  if (pathname.startsWith("/api/trades/") && method === "PATCH") {
    const tradeId = decodeURIComponent(pathname.slice("/api/trades/".length));
    const idx = st.blind_trades.findIndex((t) => t.id === tradeId);
    if (idx < 0) throw Object.assign(new Error("Trade nicht gefunden."), { status: 404 });
    const cur = st.blind_trades[idx];
    const updated = {
      ...cur,
      emotion_chips: Array.isArray(bodyObj && bodyObj.emotion_chips) ? bodyObj.emotion_chips : cur.emotion_chips,
      market_day_chip:
        bodyObj && bodyObj.market_day_chip !== undefined ? bodyObj.market_day_chip : cur.market_day_chip || null,
      notes: typeof (bodyObj && bodyObj.notes) === "string" ? bodyObj.notes.trim() : cur.notes,
    };
    st.blind_trades[idx] = updated;
    st.revisions.trades_backtest += 1;
    await persistLocalState(pid);
    return { revision: st.revisions.trades_backtest, trade: updated };
  }

  if (pathname === "/api/readiness" && method === "GET") {
    const rep = evaluatePhase2ReadinessLocal(
      st.blind_trades,
      st.day_logs,
      st.learn_progress,
      st.config,
      st.coach_trades,
      pid
    );
    rep.revisions = { ...st.revisions, briefings: rootSt.revisions.briefings || 0 };
    return rep;
  }

  if (pathname === "/api/trades" && method === "GET") {
    const mode = params.get("mode") || "BACKTEST";
    return {
      revision: mode === "BACKTEST" ? st.revisions.trades_backtest : 0,
      trades: mode === "BACKTEST" ? st.blind_trades : [],
      lockout_today: { locked: false, trades_today: 0, daily_limit: 1 },
    };
  }

  if (pathname === "/api/journal" && method === "GET") {
    const mode = params.get("mode");
    const entries = mode ? st.day_logs.filter((e) => e.mode === mode) : st.day_logs;
    return { revision: st.revisions.journal, entries };
  }

  if (pathname === "/api/journal" && method === "POST") {
    const nowIso = new Date().toISOString();
    const id = makeUuid();
    const modeVal = bodyObj.mode || "BACKTEST";
    const tDate = bodyObj.trading_date || nowIso.slice(0, 10);
    const eType = bodyObj.entry_type;
    const isSinglePerDay = eType === "PRE_SESSION_CHECK" || eType === "NO_TRADE";
    const manualHash = computeSyncReplayHash(
      "MANUAL_DAYLOG",
      isSinglePerDay ? ["MANUAL", modeVal, tDate, eType] : ["MANUAL", modeVal, tDate, eType, id]
    );
    const entry = {
      id,
      mode: modeVal,
      trading_date: tDate,
      entry_type: eType,
      pre_check: bodyObj.pre_check || null,
      emotion_chips: bodyObj.emotion_chips || [],
      market_day_chip: bodyObj.market_day_chip || null,
      notes: String(bodyObj.notes || "").trim(),
      screenshot_id: null,
      logged_at: nowIso,
      briefing_id: bodyObj.briefing_id || null,
      briefing_context: null,
      source_origin: "MANUAL",
      replay_session_id: null,
      import_hash: manualHash,
    };
    st.day_logs.push(entry);
    st.revisions.journal += 1;
    await persistLocalState(pid);
    return { revision: st.revisions.journal, entry };
  }

  if (pathname === "/api/briefings" || pathname === "/api/briefings/archive") {
    const latest = await loadStaticLatestBriefing();
    if (!latest) {
      return { revision: rootSt.revisions.briefings || 0, briefings: [], days: [] };
    }
    const localRev = (rootSt.briefing_reviews || []).find(
      (r) => (r.briefing_id && r.briefing_id === latest.id) || r.trading_date === latest.trading_date
    );
    const enriched = localRev
      ? {
          ...latest,
          review: {
            accuracy: localRev.accuracy,
            note: localRev.note || "",
            reviewed_at: localRev.reviewed_at,
          },
        }
      : latest;
    const dayTrades = (st.blind_trades || []).filter(
      (t) => t.trading_date === enriched.trading_date && t.status === "COMPLETE"
    );
    const dayLogs = (st.day_logs || []).filter((d) => d.trading_date === enriched.trading_date);
    const btCount = dayTrades.length;
    const wins = dayTrades.filter((t) => Number(t.net_pnl_usd_cents || 0) > 0).length;
    const losses = dayTrades.filter((t) => Number(t.net_pnl_usd_cents || 0) < 0).length;
    const netPnlCents = dayTrades.reduce((acc, t) => acc + Number(t.net_pnl_usd_cents || 0), 0);
    const noTradeLogged = dayLogs.some((d) => d.entry_type === "NO_TRADE");
    const missedLogged = dayLogs.some((d) => d.entry_type === "MISSED_SETUP");
    const outcomeLabel =
      btCount > 0
        ? `${btCount} Blind-Trade(s)`
        : noTradeLogged
          ? "Bewusster No-Trade"
          : missedLogged
            ? "Setup verpasst"
            : dayLogs.length > 0
              ? `${dayLogs.length} Journal-Log(s)`
              : "Keine Session";
    return {
      revision: rootSt.revisions.briefings || 0,
      briefings: [enriched],
      days: [
        {
          trading_date: enriched.trading_date,
          primary_briefing: enriched,
          phases: [enriched],
          linked_trades_count: btCount,
          linked_day_logs_count: dayLogs.length,
          session_net_pnl_usd_cents: netPnlCents,
          session_summary: {
            trades_count: 0,
            backtest_trades_count: btCount,
            wins,
            losses,
            total_net_r: null,
            net_pnl_usd_cents: netPnlCents,
            outcome_label: outcomeLabel,
          },
        },
      ],
    };
  }

  if (pathname.startsWith("/api/briefings/") && pathname.endsWith("/review") && method === "PATCH") {
    const briefingId = decodeURIComponent(pathname.slice("/api/briefings/".length, -"/review".length));
    const latest = await loadStaticLatestBriefing();
    const tDate = (latest && latest.trading_date) || new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const reviewItem = {
      briefing_id: briefingId,
      trading_date: tDate,
      accuracy: bodyObj.accuracy,
      note: String(bodyObj.note || "").trim(),
      reviewed_at: nowIso,
    };
    rootSt.briefing_reviews = (rootSt.briefing_reviews || []).filter(
      (r) => r.briefing_id !== briefingId && r.trading_date !== tDate
    );
    rootSt.briefing_reviews.push(reviewItem);
    rootSt.revisions.briefings = (rootSt.revisions.briefings || 0) + 1;
    await persistLocalState(DEFAULT_PLAYBOOK_ID);
    return {
      revision: rootSt.revisions.briefings,
      briefing: latest ? { ...latest, review: { accuracy: reviewItem.accuracy, note: reviewItem.note, reviewed_at: nowIso } } : null,
    };
  }

  if (pathname === "/api/briefings/auto-sync") {
    return { synced: 0, briefings: [] };
  }

  if (pathname === "/api/stage-vault") {
    const r = evaluatePhase2ReadinessLocal(
      st.blind_trades,
      st.day_logs,
      st.learn_progress,
      st.config,
      st.coach_trades,
      pid
    );
    return {
      stage_0_backtest: {
        passed: r.gates.blind_sample.passed && r.gates.net_edge_stress.passed,
        complete_trades: r.blind_trade_count,
        target_trades: 50,
        expectancy_r: r.gates.net_edge_stress.current.expectancy_r,
        positive_expectancy: r.gates.net_edge_stress.passed,
      },
      stage_1_live_sim_qualifying: {
        passed: false,
        qualifying_started_at: null,
        consecutive_green_months: 0,
        best_green_months: 0,
        target_green_months: 3,
        discipline_score_pct: r.gates.discipline.current.discipline_score_pct,
        target_discipline_pct: "90.00",
      },
      stage_2_live_monitoring: {
        current_balance_usd_cents: st.config.live_starting_balance_usd_cents,
        peak_balance_usd_cents: st.config.live_starting_balance_usd_cents,
        current_drawdown_pct: "0.00",
        derisk_warning_triggered: false,
        active_contracts: st.config.active_contracts,
      },
    };
  }

  if (pathname === "/api/analytics") {
    const r = evaluatePhase2ReadinessLocal(
      st.blind_trades,
      st.day_logs,
      st.learn_progress,
      st.config,
      st.coach_trades,
      pid
    );
    const wins = st.blind_trades.filter((t) => Number(t.net_pnl_usd_cents || 0) > 0).length;
    const losses = st.blind_trades.filter((t) => Number(t.net_pnl_usd_cents || 0) < 0).length;
    const breakevens = st.blind_trades.filter((t) => Number(t.net_pnl_usd_cents || 0) === 0).length;
    let eq = 0;
    let peak = 0;
    let maxDd = 0;
    let curLossStreak = 0;
    let longestLossStreak = 0;
    for (const t of st.blind_trades) {
      const pnl = Number(t.net_pnl_usd_cents || 0);
      eq += pnl;
      if (eq > peak) peak = eq;
      if (peak - eq > maxDd) maxDd = peak - eq;
      if (pnl < 0) {
        curLossStreak += 1;
        if (curLossStreak > longestLossStreak) longestLossStreak = curLossStreak;
      } else {
        curLossStreak = 0;
      }
    }
    const missedSetups = st.day_logs.filter((d) => d.entry_type === "MISSED_SETUP").length;
    const ruleViolations = st.blind_trades.filter((t) => Boolean(t.rule_violation) || t.process_grade === "C").length;
    return {
      mode: params.get("mode") || "BACKTEST",
      summary: {
        complete_trades: r.blind_trade_count,
        needs_enrichment: 0,
        wins,
        losses,
        breakevens,
        win_rate_pct: r.blind_trade_count ? ((wins / r.blind_trade_count) * 100).toFixed(2) : "0.00",
        expectancy_r: r.gates.net_edge_stress.current.expectancy_r,
        total_net_pnl_usd_cents: st.blind_trades.reduce((a, t) => a + Number(t.net_pnl_usd_cents || 0), 0),
        total_fees_usd_cents: st.blind_trades.reduce((a, t) => a + Number(t.fees_usd_cents || 0), 0),
        max_drawdown_usd_cents: maxDd,
        longest_loss_streak: longestLossStreak,
        by_setup: {},
      },
      hypotheses: { evaluated_trades: r.gates.hypothesis_clarity.current.evaluated_trades, totals: r.gates.hypothesis_clarity.current.totals, series: [] },
      discipline: {
        discipline_score_pct: r.gates.discipline.current.discipline_score_pct,
        current_streak: r.gates.discipline.current.current_streak,
        best_streak: r.gates.discipline.current.current_streak,
        no_trade_wins: r.blind_no_trade_count,
        missed_setups: missedSetups,
        rule_violations: ruleViolations,
      },
      tax_reserve_ytd: {},
      briefing_regime: null,
      validation_hygiene: null,
    };
  }

  throw Object.assign(
    new Error("Diese Funktion ist auf dem Heim-PC verfügbar (Handy läuft im fokussierten Offline-Modus)."),
    { status: 501 }
  );
}
