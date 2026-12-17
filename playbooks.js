/* Edge (MNQ): Zentrale Frontend-Playbook-Registry (1:1 Paritaet zu backend/playbooks.py) */

export const DEFAULT_PLAYBOOK_ID = "ib_retest_30m";
export const VALID_PLAYBOOK_IDS = ["ib_retest_30m", "orb_15m", "mean_reversion"];
const ACTIVE_PLAYBOOK_LS_KEY = "edge_active_playbook_v1";

export const IB_RETEST_MODULE_IDS = [
  "mod_01_mnq_math",
  "mod_02_market_clock",
  "mod_03_indicators",
  "mod_04_multi_timeframe",
  "mod_05_setup_b",
  "mod_06_setup_a",
  "mod_07_execution_psych",
  "mod_08_decision_tree",
];

export const IB_RETEST_DRILL_IDS = [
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

export const ORB_15M_MODULE_IDS = [
  "orb_mod_01_logic",
  "orb_mod_02_clock_news",
  "orb_mod_03_range_vwap",
  "orb_mod_04_retest_vs_break",
  "orb_mod_05_stop_space",
  "orb_mod_06_decision_tree",
];

export const ORB_15M_DRILL_IDS = [
  "orb_drill_fakeout_01",
  "orb_drill_fakeout_02",
  "orb_drill_fakeout_03",
  "orb_drill_news_01",
  "orb_drill_news_02",
  "orb_drill_news_03",
  "orb_drill_stop_01",
  "orb_drill_stop_02",
  "orb_drill_stop_03",
  "orb_drill_space_01",
  "orb_drill_space_02",
  "orb_drill_space_03",
  "orb_drill_entry_01",
  "orb_drill_entry_02",
  "orb_drill_entry_03",
  "orb_drill_light_01",
  "orb_drill_light_02",
  "orb_drill_light_03",
];

export const MR_MODULE_IDS = [
  "mr_mod_01_logic",
  "mr_mod_02_vwap_magnet",
  "mr_mod_03_ib_fakeout",
  "mr_mod_04_wall_reject",
  "mr_mod_05_stop_regime",
  "mr_mod_06_decision_tree",
];

export const MR_DRILL_IDS = [
  "mr_drill_fakeout_01",
  "mr_drill_fakeout_02",
  "mr_drill_fakeout_03",
  "mr_drill_wall_01",
  "mr_drill_wall_02",
  "mr_drill_wall_03",
  "mr_drill_magnet_01",
  "mr_drill_magnet_02",
  "mr_drill_magnet_03",
  "mr_drill_stop_01",
  "mr_drill_stop_02",
  "mr_drill_stop_03",
  "mr_drill_trend_01",
  "mr_drill_trend_02",
  "mr_drill_trend_03",
  "mr_drill_light_01",
  "mr_drill_light_02",
  "mr_drill_light_03",
];

export const PLAYBOOK_REGISTRY = {
  ib_retest_30m: {
    id: "ib_retest_30m",
    name: "IB-Retest 30m (VWAP)",
    short_label: "IB-Retest 30m",
    status: "active",
    tagline: "30-Minuten Initial Balance Ausbruch + ruhiger 5m-Retest in VWAP-Richtung",
    primary_setup: "IB_RETEST_B",
    primary_setup_label: "Variante B (IB-Retest)",
    control_setup: "VWAP_PULLBACK_A",
    control_setup_label: "Variante A (VWAP-Pullback)",
    allowed_setups: ["IB_RETEST_B", "VWAP_PULLBACK_A", "OTHER"],
    replay_setups: ["IB_RETEST_B", "VWAP_PULLBACK_A"],
    stop_min_ticks: 48,
    stop_max_ticks: 100,
    stop_min_points: 12,
    stop_max_points: 25,
    default_rr: "2.0",
    range_start_et: "09:30",
    range_end_et: "10:00",
    range_label: "IB 30m",
    entry_start_et: "10:00",
    entry_end_et: "11:35",
    time_stop_et: "11:45",
    has_1000_news_guard: false,
    mandatory_module_ids: IB_RETEST_MODULE_IDS,
    mandatory_drill_ids: IB_RETEST_DRILL_IDS,
  },
  orb_15m: {
    id: "orb_15m",
    name: "ORB 15m (Opening Range Breakout)",
    short_label: "ORB 15m",
    status: "active",
    tagline: "15-Minuten Opening Range Ausbruch + Retest (oder Direkt-Break) mit 10:00-ET-News-Schutz",
    primary_setup: "ORB_15M_RETEST",
    primary_setup_label: "ORB 15m Retest (Haupt)",
    control_setup: "ORB_15M_BREAK",
    control_setup_label: "ORB 15m Direkt-Break (Kontrolle)",
    allowed_setups: ["ORB_15M_RETEST", "ORB_15M_BREAK", "OTHER"],
    replay_setups: ["ORB_15M_RETEST", "ORB_15M_BREAK"],
    stop_min_ticks: 48,
    stop_max_ticks: 120,
    stop_min_points: 12,
    stop_max_points: 30,
    default_rr: "2.0",
    range_start_et: "09:30",
    range_end_et: "09:45",
    range_label: "OR 15m",
    entry_start_et: "09:45",
    entry_end_et: "11:00",
    time_stop_et: "11:45",
    has_1000_news_guard: true,
    mandatory_module_ids: ORB_15M_MODULE_IDS,
    mandatory_drill_ids: ORB_15M_DRILL_IDS,
  },
  mean_reversion: {
    id: "mean_reversion",
    name: "Mean Reversion (IB-Fakeout & Wand-Fade)",
    short_label: "Mean Reversion",
    status: "active",
    tagline: "Gescheiterte IB-Ausbrüche und Wand-Abweisungen (PDH/PDL/EU/Asia) zurück Richtung VWAP-Magnet",
    primary_setup: "MR_IB_FAKEOUT",
    primary_setup_label: "IB-Fakeout-Fade (Haupt)",
    control_setup: "MR_VWAP_FADE",
    control_setup_label: "Wand-Abweisung zum VWAP (Kontrolle)",
    allowed_setups: ["MR_IB_FAKEOUT", "MR_VWAP_FADE", "OTHER"],
    replay_setups: ["MR_IB_FAKEOUT", "MR_VWAP_FADE"],
    stop_min_ticks: 48,
    stop_max_ticks: 120,
    stop_min_points: 12,
    stop_max_points: 30,
    default_rr: "2.0",
    range_start_et: "09:30",
    range_end_et: "10:00",
    range_label: "IB 30m",
    entry_start_et: "10:00",
    entry_end_et: "11:25",
    time_stop_et: "11:45",
    has_1000_news_guard: false,
    mandatory_module_ids: MR_MODULE_IDS,
    mandatory_drill_ids: MR_DRILL_IDS,
  },
};

export function normalizePlaybookId(raw) {
  const cleaned = String(raw || "").trim().toLowerCase();
  if (cleaned === "orb_15m") return "orb_15m";
  if (cleaned === "mean_reversion") return "mean_reversion";
  return DEFAULT_PLAYBOOK_ID;
}

export function getPlaybookSpec(playbookId = null) {
  return PLAYBOOK_REGISTRY[normalizePlaybookId(playbookId || getActivePlaybookId())];
}

export function listPlaybookSpecs() {
  return VALID_PLAYBOOK_IDS.map((pid) => PLAYBOOK_REGISTRY[pid]);
}

let memoryActivePlaybook = DEFAULT_PLAYBOOK_ID;

export function getActivePlaybookId() {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(ACTIVE_PLAYBOOK_LS_KEY);
      if (saved) {
        const norm = normalizePlaybookId(saved);
        const spec = PLAYBOOK_REGISTRY[norm];
        if (spec && spec.status === "active") {
          memoryActivePlaybook = norm;
          return norm;
        }
      }
    }
  } catch (_) {
    // Fallback auf In-Memory-Wert (z. B. Node.js-Tests)
  }
  return memoryActivePlaybook;
}

export function setActivePlaybookId(playbookId) {
  const norm = normalizePlaybookId(playbookId);
  const spec = PLAYBOOK_REGISTRY[norm];
  if (!spec || spec.status !== "active") {
    throw new Error(`Playbook '${norm}' ist noch nicht freigeschaltet.`);
  }
  memoryActivePlaybook = norm;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ACTIVE_PLAYBOOK_LS_KEY, norm);
    }
  } catch (_) {
    // Best-Effort
  }
  return norm;
}

export function formatSetupLabel(setupCode) {
  switch (setupCode) {
    case "IB_RETEST_B":
      return "Variante B (IB-Retest)";
    case "VWAP_PULLBACK_A":
      return "Variante A (VWAP-Pullback)";
    case "ORB_15M_RETEST":
      return "ORB 15m Retest";
    case "ORB_15M_BREAK":
      return "ORB 15m Direkt-Break";
    case "MR_IB_FAKEOUT":
      return "IB-Fakeout-Fade";
    case "MR_VWAP_FADE":
      return "Wand-Abweisung zum VWAP";
    default:
      return "Sonstiges";
  }
}
