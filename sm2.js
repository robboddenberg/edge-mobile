/* Edge (MNQ): SM-2 Spaced-Repetition-Engine & verlustfreier LearnProgress-Merge (Track M) */

export const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const VALID_RATINGS = new Set(["again", "hard", "good", "easy"]);

export const MANDATORY_MODULE_IDS = [
  "mod_01_mnq_math",
  "mod_02_market_clock",
  "mod_03_indicators",
  "mod_04_multi_timeframe",
  "mod_05_setup_b",
  "mod_06_setup_a",
  "mod_07_execution_psych",
  "mod_08_decision_tree",
];

export const MANDATORY_DRILL_IDS = [
  "drill_fakeout_01",
  "drill_fakeout_02",
  "drill_fakeout_03",
  "drill_fakeout_04",
  "drill_runaway_01",
  "drill_runaway_02",
  "drill_runaway_03",
  "drill_runaway_04",
  "drill_stop_01",
  "drill_stop_02",
  "drill_stop_03",
  "drill_stop_04",
  "drill_space_01",
  "drill_space_02",
  "drill_space_03",
  "drill_space_04",
  "drill_light_01",
  "drill_light_02",
  "drill_light_03",
  "drill_light_04",
  "drill_tf_01",
  "drill_tf_02",
  "drill_tf_03",
  "drill_tf_04",
];

function round2(val) {
  return Math.round(val * 100) / 100;
}

export function isValidIsoDate(str) {
  return typeof str === "string" && /^\d{4}-\d{2}-\d{2}$/.test(str);
}

export function todayIsoUtc(nowDate = new Date()) {
  return nowDate.toISOString().slice(0, 10);
}

export function addDaysIso(isoDate, days) {
  const parts = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
}

export function createEmptyLearnProgress(nowIso = new Date().toISOString()) {
  return {
    schema_version: 1,
    updated_at: nowIso,
    completed_modules: [],
    cards: {},
    active_blind_progress: {},
    completed_blind_sessions: [],
  };
}

export function defaultCardState(todayIso, nowIso = new Date().toISOString()) {
  return {
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    next_review_at: todayIso,
    last_result: "",
    total_reviews: 0,
    correct_count: 0,
    updated_at: nowIso,
  };
}

/**
 * Berechnet den naechsten SM-2-Kartenzustand nach Bewertung (again | hard | good | easy).
 * Gibt { card, requeueInSession } zurueck.
 */
export function rateDrillCard(prevCard, rating, todayIso, nowIso = new Date().toISOString()) {
  if (!VALID_RATINGS.has(rating)) {
    throw new Error(`Ungültiges SM-2 Rating: ${rating}`);
  }
  if (!isValidIsoDate(todayIso)) {
    throw new Error(`Ungültiges ISO-Datum: ${todayIso}`);
  }

  const prev = prevCard
    ? { ...defaultCardState(todayIso, nowIso), ...prevCard }
    : defaultCardState(todayIso, nowIso);

  let ef = Number(prev.ease_factor);
  if (!Number.isFinite(ef) || ef < 1.3) ef = 2.5;
  let rep = Math.max(0, Math.floor(Number(prev.repetitions) || 0));
  let interval = Math.max(0, Math.floor(Number(prev.interval_days) || 0));
  const totalReviews = Math.max(0, Math.floor(Number(prev.total_reviews) || 0)) + 1;
  let correctCount = Math.max(0, Math.floor(Number(prev.correct_count) || 0));
  let requeueInSession = false;

  if (rating === "again") {
    rep = 0;
    interval = 0;
    ef = Math.max(1.3, round2(ef - 0.2));
    requeueInSession = true;
  } else if (rating === "hard") {
    interval = rep === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
    rep = Math.max(1, rep);
    ef = Math.max(1.3, round2(ef - 0.15));
  } else if (rating === "good") {
    if (rep === 0) interval = 1;
    else if (rep === 1) interval = 6;
    else interval = Math.max(1, Math.round(interval * ef));
    rep += 1;
    correctCount += 1;
  } else if (rating === "easy") {
    if (rep === 0) interval = 4;
    else if (rep === 1) interval = 8;
    else interval = Math.max(1, Math.round(interval * ef * 1.3));
    rep += 1;
    ef = Math.min(5.0, round2(ef + 0.15));
    correctCount += 1;
  }

  return {
    card: {
      ease_factor: ef,
      interval_days: Math.min(3650, interval),
      repetitions: rep,
      next_review_at: addDaysIso(todayIso, interval),
      last_result: rating,
      total_reviews: totalReviews,
      correct_count: correctCount,
      updated_at: nowIso,
    },
    requeueInSession,
  };
}

/**
 * Liefert die priorisierte Drill-Warteschlange:
 * 1) Faellige Karten (next_review_at <= todayIso) nach Fälligkeit / schwaechstem Ergebnis
 * 2) Noch nie geuebte Karten
 * 3) Optional alle restlichen Karten fuer freies Wiederholen
 */
export function buildDueDrillQueue(drillIds, cardsMap, todayIso, includeUpcoming = false) {
  const safeCards = cardsMap || {};
  const due = [];
  const unseen = [];
  const upcoming = [];

  for (const id of drillIds) {
    if (FORBIDDEN_KEYS.has(id)) continue;
    const state = Object.prototype.hasOwnProperty.call(safeCards, id) ? safeCards[id] : null;
    if (!state || !state.total_reviews) {
      unseen.push({ id, priority: 1, next: todayIso });
    } else if (!state.next_review_at || state.next_review_at <= todayIso || state.last_result === "again") {
      const weight = state.last_result === "again" ? 0 : state.last_result === "hard" ? 1 : 2;
      due.push({ id, priority: weight, next: state.next_review_at || todayIso });
    } else if (includeUpcoming) {
      upcoming.push({ id, priority: 3, next: state.next_review_at });
    }
  }

  due.sort((a, b) => a.priority - b.priority || a.next.localeCompare(b.next));
  upcoming.sort((a, b) => a.next.localeCompare(b.next));
  return [...due, ...unseen, ...upcoming].map((item) => item.id);
}

/**
 * Exakte Paritaet zu Gate 1 in backend/domain/replay_engine.py:
 * 8/8 Module + >= 20 beantwortete Pflicht-Drills + >= 85 % (mind. 21/24) auf good/easy.
 */
export function computeTheoryGateSummary(progress) {
  const safe = progress || createEmptyLearnProgress();
  const completedSet = new Set(Array.isArray(safe.completed_modules) ? safe.completed_modules : []);
  const cards = safe.cards || {};

  let completedModules = 0;
  for (const modId of MANDATORY_MODULE_IDS) {
    if (completedSet.has(modId)) completedModules += 1;
  }

  let answeredDrills = 0;
  let masteredDrills = 0;
  let dueDrills = 0;
  const today = todayIsoUtc();

  for (const cid of MANDATORY_DRILL_IDS) {
    const card = Object.prototype.hasOwnProperty.call(cards, cid) ? cards[cid] : null;
    if (card && Number(card.total_reviews) > 0) {
      answeredDrills += 1;
      if (card.last_result === "good" || card.last_result === "easy") {
        masteredDrills += 1;
      }
      if (!card.next_review_at || card.next_review_at <= today || card.last_result === "again") {
        dueDrills += 1;
      }
    } else {
      dueDrills += 1;
    }
  }

  const totalMandatory = MANDATORY_DRILL_IDS.length;
  const masteryPct = round2((masteredDrills / totalMandatory) * 100);
  const passed =
    completedModules === MANDATORY_MODULE_IDS.length &&
    answeredDrills >= 20 &&
    masteryPct >= 85;

  return {
    passed,
    completedModules,
    totalModules: MANDATORY_MODULE_IDS.length,
    answeredDrills,
    masteredDrills,
    totalDrills: totalMandatory,
    dueDrills,
    masteryPct,
  };
}

/**
 * Verlustfreier Merge zweier LearnProgress-Objekte ohne Prototype-Pollution.
 */
export function mergeLearnProgressLocal(existing, incoming, nowIso = new Date().toISOString()) {
  const a = existing || createEmptyLearnProgress(nowIso);
  const b = incoming || createEmptyLearnProgress(nowIso);

  const completedModules = Array.from(
    new Set([...(a.completed_modules || []), ...(b.completed_modules || [])])
  ).sort();
  const completedBlind = Array.from(
    new Set([...(a.completed_blind_sessions || []), ...(b.completed_blind_sessions || [])])
  ).sort();
  const completedBlindSet = new Set(completedBlind);

  const activeBlind = {};
  for (const src of [a.active_blind_progress || {}, b.active_blind_progress || {}]) {
    for (const [sid, idx] of Object.entries(src)) {
      if (FORBIDDEN_KEYS.has(sid) || completedBlindSet.has(sid)) continue;
      const num = Math.max(0, Math.floor(Number(idx) || 0));
      if (activeBlind[sid] === undefined || num > activeBlind[sid]) {
        activeBlind[sid] = num;
      }
    }
  }

  const cards = {};
  for (const [cid, card] of Object.entries(a.cards || {})) {
    if (!FORBIDDEN_KEYS.has(cid)) cards[cid] = { ...card };
  }
  for (const [cid, inc] of Object.entries(b.cards || {})) {
    if (FORBIDDEN_KEYS.has(cid)) continue;
    const cur = cards[cid];
    if (
      !cur ||
      Number(inc.total_reviews || 0) > Number(cur.total_reviews || 0) ||
      (Number(inc.total_reviews || 0) === Number(cur.total_reviews || 0) &&
        String(inc.updated_at || "") > String(cur.updated_at || ""))
    ) {
      cards[cid] = { ...inc };
    }
  }

  const updatedAt = [a.updated_at || "", b.updated_at || "", nowIso].sort().pop();
  return {
    schema_version: 1,
    updated_at: updatedAt,
    completed_modules: completedModules,
    cards,
    active_blind_progress: activeBlind,
    completed_blind_sessions: completedBlind,
  };
}
