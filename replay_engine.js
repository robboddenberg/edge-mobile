/* Edge (MNQ): Deterministische JS-Replay- & 6-Gate-Readiness-Engine (Integer-Ticks & Integer-Cents) */

import { DEFAULT_PLAYBOOK_ID, getPlaybookSpec } from "./playbooks.js";
import {
  MANDATORY_DRILL_IDS,
  MANDATORY_MODULE_IDS,
  computeTheoryGateSummary,
  createEmptyLearnProgress,
} from "./sm2.js";

export const HARD_VIOLATION_DIAGNOSTICS = new Set([
  "STOP_EXCEEDS_MAX",
  "RED_DAY_VIOLATION",
  "COUNTER_VWAP",
  "NEWS_1000_VIOLATION",
  "NO_VWAP_MAGNET",
]);

/** Berechnet 15m Opening Range (09:30..09:45 ET) streng aus den 3 abgeschlossenen 5m-Kerzen (0 % Look-Ahead). */
export function computeOrb15LevelsFromBars(bars) {
  const orbBars = (bars || []).filter((b) => b.t === "09:30" || b.t === "09:35" || b.t === "09:40");
  if (orbBars.length !== 3) return null;
  let highTicks = -Infinity;
  let lowTicks = Infinity;
  for (const b of orbBars) {
    const ht = priceToTicks(b.h);
    const lt = priceToTicks(b.l);
    if (ht > highTicks) highTicks = ht;
    if (lt < lowTicks) lowTicks = lt;
  }
  return {
    or_high: ticksToPriceStr(highTicks),
    or_low: ticksToPriceStr(lowTicks),
    or_size_points: ticksToPriceStr(highTicks - lowTicks),
  };
}

/** Symmetrisches ROUND_HALF_UP (identisch zu Python Decimal ROUND_HALF_UP fuer +/- Zahlen). */
export function roundHalfUpInt(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return num >= 0 ? Math.floor(num + 0.5 + 1e-12) : -Math.floor(-num + 0.5 + 1e-12);
}

export function round2Str(val) {
  const scaled = roundHalfUpInt(Number(val) * 100);
  const sign = scaled < 0 ? "-" : "";
  const abs = Math.abs(scaled);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}

export function round4Str(val) {
  const scaled = roundHalfUpInt(Number(val) * 10000);
  const sign = scaled < 0 ? "-" : "";
  const abs = Math.abs(scaled);
  const whole = Math.floor(abs / 10000);
  const frac = String(abs % 10000).padStart(4, "0");
  return `${sign}${whole}.${frac}`;
}

export function priceToTicks(priceStr) {
  return roundHalfUpInt(Number(priceStr) * 4);
}

export function ticksToPriceStr(ticks) {
  return round2Str(ticks / 4);
}

function priceToHundredths(priceStr) {
  return roundHalfUpInt(Number(priceStr) * 100);
}

export function add5MinHHMM(hhmm) {
  const [hStr, mStr] = String(hhmm).split(":");
  const total = Number(hStr) * 60 + Number(mStr) + 5;
  const hh = String(Math.floor(total / 60) % 24).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Aggregiert streng aus den bisher aufgedeckten 5m-Kerzen echte 15m-Kerzen (0 % Look-Ahead-Bias).
 * Liefert { bars15m, partialCount } (partialCount: 1..3 fuer Badge "15m aktiv: k/3").
 */
export function aggregateBars15m(revealedBars5m) {
  const buckets = new Map();
  const order = [];
  for (const bar of revealedBars5m || []) {
    const [hStr, mStr] = bar.t.split(":");
    const min = Number(mStr);
    const bucketMin = Math.floor(min / 15) * 15;
    const key = `${hStr}:${String(bucketMin).padStart(2, "0")}`;
    let cur = buckets.get(key);
    if (!cur) {
      cur = {
        t: key,
        o: bar.o,
        h: bar.h,
        l: bar.l,
        c: bar.c,
        v: Number(bar.v || 0),
        vwap: bar.vwap,
        count: 1,
      };
      buckets.set(key, cur);
      order.push(cur);
    } else {
      if (priceToTicks(bar.h) > priceToTicks(cur.h)) cur.h = bar.h;
      if (priceToTicks(bar.l) < priceToTicks(cur.l)) cur.l = bar.l;
      cur.c = bar.c;
      cur.v += Number(bar.v || 0);
      cur.vwap = bar.vwap;
      cur.count += 1;
    }
  }
  const last = order[order.length - 1];
  return {
    bars15m: order,
    partialCount: last ? last.count : 0,
  };
}

/** Berechnet optionalen RTH-VWAP (Reset 09:30 ET) aus den bisher aufgedeckten 5m-Kerzen. */
export function computeRthVwapSeries(bars5m) {
  let cumPv = 0;
  let cumVol = 0;
  const out = [];
  for (const b of bars5m || []) {
    if (b.t < "09:30") {
      out.push(null);
      continue;
    }
    const typ = (Number(b.h) + Number(b.l) + Number(b.c)) / 3;
    const vol = Number(b.v || 0) > 0 ? Number(b.v) : 0;
    if (vol > 0) {
      cumPv += typ * vol;
      cumVol += vol;
    }
    out.push(cumVol > 0 ? round2Str(cumPv / cumVol) : round2Str(typ));
  }
  return out;
}

export function buildSessionBriefingContext(session) {
  return {
    briefing_id: session.session_id,
    phase: "LIVE_DESKTOP",
    traffic_light: session.traffic_light,
    trends: {
      monthly: session.trends.monthly,
      weekly: session.trends.weekly,
      daily: session.trends.daily,
    },
    trend_alignment: session.trend_alignment,
    atr_consumed_pct: session.atr_consumed_pct ?? null,
    ib_size_points: (session.levels && session.levels.ib_size_points) ?? null,
    has_high_impact_news: (session.news_events || []).some((ev) => ev.impact === "HIGH"),
  };
}

/** Stabiler synchroner FNV-1a-64-Ersatz-Hash falls crypto.subtle synchron nicht genutzt wird. */
export function computeSyncReplayHash(prefix, parts) {
  const raw = [prefix, ...parts].join("|");
  let h1 = 0xdeadbeef ^ raw.length;
  let h2 = 0x41c6ce57 ^ raw.length;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `js_${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

export function previewReplayOrder(session, req, config) {
  const spec = getPlaybookSpec(req.playbook_id || DEFAULT_PLAYBOOK_ID);
  const setupCode = req.setup || spec.primary_setup;
  if (!spec.replay_setups.includes(setupCode)) {
    throw new Error(`Setup '${setupCode}' passt nicht zum Playbook '${spec.short_label}'.`);
  }
  const bars = session.bars_5m || [];
  const idx = Number(req.entry_bar_index);
  if (idx < 0 || idx >= bars.length) {
    throw new Error("entry_bar_index liegt außerhalb der verfügbaren 5m-Kerzen.");
  }
  const entryBar = bars[idx];
  if (entryBar.t < spec.entry_start_et || entryBar.t > spec.entry_end_et) {
    throw new Error(
      `Einstieg für ${spec.short_label} ist nur im Fenster ${spec.entry_start_et} bis ${spec.entry_end_et} ET erlaubt.`
    );
  }
  const anchor = req.stop_anchor === "PREV_BAR" ? idx - 1 : idx;
  if (anchor < 0) throw new Error("PREV_BAR ist für den ersten Bar nicht möglich.");
  const anchorBar = bars[anchor];

  const entryTicks = priceToTicks(entryBar.c);
  const bufferTicks = priceToTicks(req.stop_buffer_points || "4.00");
  const isLong = req.direction === "LONG";
  const stopPriceTicks = isLong
    ? priceToTicks(anchorBar.l) - bufferTicks
    : priceToTicks(anchorBar.h) + bufferTicks;
  const stopTicks = isLong ? entryTicks - stopPriceTicks : stopPriceTicks - entryTicks;
  if (stopTicks <= 0) {
    throw new Error("Ungültiger Struktur-Stop: Stop liegt nicht hinter dem Einstiegskurs.");
  }

  const targetRr = req.target_rr || (config && config.default_replay_rr) || spec.default_rr || "2.0";
  const tpDistTicks = roundHalfUpInt(stopTicks * Number(targetRr));
  const tpPriceTicks = isLong ? entryTicks + tpDistTicks : entryTicks - tpDistTicks;
  const minTicks = (config && config.stop_min_ticks) || spec.stop_min_ticks;
  const maxTicks = (config && config.stop_max_ticks) || spec.stop_max_ticks;
  const corridorStatus =
    stopTicks > maxTicks ? "SKIP_REQUIRED" : stopTicks < minTicks ? "TOO_TIGHT_WARNING" : "OK";

  return {
    entryBar,
    entryTicks,
    stopPriceTicks,
    stopTicks,
    tpPriceTicks,
    targetRr,
    corridorStatus,
    entry_price: ticksToPriceStr(entryTicks),
    stop_price: ticksToPriceStr(stopPriceTicks),
    tp_price: ticksToPriceStr(tpPriceTicks),
    stop_points: round2Str(stopTicks / 4),
    risk_usd_cents: stopTicks * ((config && config.tick_value_usd_cents) || 50) * (req.contracts || 1),
  };
}

/**
 * 1:1 Port von backend/domain/replay_engine.py -> evaluate_replay_trade().
 */
export function evaluateReplayTrade(session, req, config = {}) {
  const spec = getPlaybookSpec(req.playbook_id || DEFAULT_PLAYBOOK_ID);
  const cfg = {
    tick_value_usd_cents: 50,
    default_fee_roundturn_usd_cents: 150,
    stop_min_ticks: spec.stop_min_ticks,
    stop_max_ticks: spec.stop_max_ticks,
    default_replay_rr: spec.default_rr,
    ...config,
  };
  const contracts = Number(req.contracts || 1);
  const setupCode = req.setup || spec.primary_setup;
  const effReq = { ...req, playbook_id: spec.id, setup: setupCode, contracts };
  const preview = previewReplayOrder(session, effReq, cfg);
  const { entryBar, entryTicks, stopPriceTicks, stopTicks, tpPriceTicks, targetRr } = preview;
  const bars = session.bars_5m;
  const idx = Number(req.entry_bar_index);
  const futureBars = bars.slice(idx + 1).filter((b) => b.t <= "11:40");
  if (!futureBars.length) {
    throw new Error("Keine Folgekerzen bis zum Zeit-Stop 11:45 ET vorhanden.");
  }

  const isLong = req.direction === "LONG";

  // 1. Primaer-Ausfuehrung (Gap-Fill + Worst-Case SL vor TP!)
  let exitReason = "TIME_STOP";
  let exitPriceTicks = priceToTicks(futureBars[futureBars.length - 1].c);
  let exitBarTimeEt = add5MinHHMM(futureBars[futureBars.length - 1].t);
  for (const bar of futureBars) {
    const openT = priceToTicks(bar.o);
    const lowT = priceToTicks(bar.l);
    const highT = priceToTicks(bar.h);
    if (isLong ? openT < stopPriceTicks : openT > stopPriceTicks) {
      exitReason = "SL";
      exitPriceTicks = openT;
      exitBarTimeEt = add5MinHHMM(bar.t);
      break;
    }
    const slHit = isLong ? lowT <= stopPriceTicks : highT >= stopPriceTicks;
    const tpHit = isLong ? highT >= tpPriceTicks : lowT <= tpPriceTicks;
    if (slHit) {
      exitReason = "SL";
      exitPriceTicks = stopPriceTicks;
      exitBarTimeEt = add5MinHHMM(bar.t);
      break;
    }
    if (tpHit) {
      exitReason = "TP";
      exitPriceTicks = tpPriceTicks;
      exitBarTimeEt = add5MinHHMM(bar.t);
      break;
    }
  }

  const pnlTicks = isLong ? exitPriceTicks - entryTicks : entryTicks - exitPriceTicks;
  const feesUsdCents = cfg.default_fee_roundturn_usd_cents * contracts;
  const grossUsdCents = pnlTicks * cfg.tick_value_usd_cents * contracts;
  const netUsdCents = grossUsdCents - feesUsdCents;
  const riskUsdCents = stopTicks * cfg.tick_value_usd_cents * contracts;
  const grossR = round2Str(grossUsdCents / riskUsdCents);
  const netR = round2Str(netUsdCents / riskUsdCents);
  const slip2Cents = 2 * cfg.tick_value_usd_cents * contracts;
  const netRSlip2 = round2Str((netUsdCents - slip2Cents) / riskUsdCents);

  // 2. Unabhaengige Hypothesen (1,5:1, 2,0:1, BE +1R)
  const tp15Dist = roundHalfUpInt(stopTicks * 1.5);
  const tp20Dist = stopTicks * 2;
  const tp15Ticks = isLong ? entryTicks + tp15Dist : entryTicks - tp15Dist;
  const tp20Ticks = isLong ? entryTicks + tp20Dist : entryTicks - tp20Dist;
  const beTriggerTicks = isLong ? entryTicks + stopTicks : entryTicks - stopTicks;

  let hit15 = false;
  for (const bar of futureBars) {
    const lowT = priceToTicks(bar.l);
    const highT = priceToTicks(bar.h);
    const slHit = isLong ? lowT <= stopPriceTicks : highT >= stopPriceTicks;
    const tpHit = isLong ? highT >= tp15Ticks : lowT <= tp15Ticks;
    if (slHit) {
      hit15 = false;
      break;
    }
    if (tpHit) {
      hit15 = true;
      break;
    }
  }

  let hit20 = false;
  let hit20Sl = false;
  for (const bar of futureBars) {
    const lowT = priceToTicks(bar.l);
    const highT = priceToTicks(bar.h);
    const slHit = isLong ? lowT <= stopPriceTicks : highT >= stopPriceTicks;
    const tpHit = isLong ? highT >= tp20Ticks : lowT <= tp20Ticks;
    if (slHit) {
      hit20 = false;
      hit20Sl = true;
      break;
    }
    if (tpHit) {
      hit20 = true;
      break;
    }
  }

  let h20TimeStopR = null;
  if (!hit20 && !hit20Sl) {
    const lastCloseT = priceToTicks(futureBars[futureBars.length - 1].c);
    const tsPnlTicks = isLong ? lastCloseT - entryTicks : entryTicks - lastCloseT;
    const tsNetCents = tsPnlTicks * cfg.tick_value_usd_cents * contracts - feesUsdCents;
    h20TimeStopR = round4Str(tsNetCents / riskUsdCents);
  }

  let beArmed = false;
  let beStoppedOut = false;
  for (const bar of futureBars) {
    const lowT = priceToTicks(bar.l);
    const highT = priceToTicks(bar.h);
    const closeT = priceToTicks(bar.c);
    if (!beArmed) {
      const slHit = isLong ? lowT <= stopPriceTicks : highT >= stopPriceTicks;
      const tp2Hit = isLong ? highT >= tp20Ticks : lowT <= tp20Ticks;
      const r1Hit = isLong ? highT >= beTriggerTicks : lowT <= beTriggerTicks;
      const retraceToEntry = isLong ? lowT <= entryTicks : highT >= entryTicks;
      const closePastEntry = isLong ? closeT <= entryTicks : closeT >= entryTicks;
      if (slHit) {
        beStoppedOut = false;
        break;
      }
      if (r1Hit && (retraceToEntry || closePastEntry)) {
        beStoppedOut = true;
        break;
      }
      if (tp2Hit) {
        beStoppedOut = false;
        break;
      }
      if (r1Hit) {
        beArmed = true;
      }
    } else {
      const beHit = isLong ? lowT <= entryTicks : highT >= entryTicks;
      const tp2Hit = isLong ? highT >= tp20Ticks : lowT <= tp20Ticks;
      if (beHit) {
        beStoppedOut = true;
        break;
      }
      if (tp2Hit) {
        beStoppedOut = false;
        break;
      }
    }
  }

  // 3. Objektive Regel-Diagnose
  const diagnostics = [];
  const entryOH = priceToHundredths(entryBar.o);
  const entryH = priceToHundredths(entryBar.c);
  const vwapH = priceToHundredths(entryBar.vwap);
  const isMrSetup = setupCode === "MR_IB_FAKEOUT" || setupCode === "MR_VWAP_FADE";
  if (isMrSetup) {
    const vwapMagnetOk = isLong ? entryH < vwapH : entryH > vwapH;
    diagnostics.push(vwapMagnetOk ? "VWAP_MAGNET_OK" : "NO_VWAP_MAGNET");
  } else {
    const vwapAligned = isLong ? entryH >= vwapH : entryH <= vwapH;
    diagnostics.push(vwapAligned ? "VWAP_ALIGNED" : "COUNTER_VWAP");
  }

  const candleConfirmed = isLong ? entryH > entryOH : entryH < entryOH;
  const retestZoneH = 1000; // 10,00 Punkte Retest-/Pullback-Zone

  if (setupCode === "IB_RETEST_B") {
    const ibHigh = session.levels && session.levels.ib_high;
    const ibLow = session.levels && session.levels.ib_low;
    let firstBreakIdx = -1;
    if (isLong && ibHigh != null) {
      const ibHighH = priceToHundredths(ibHigh);
      for (let i = 0; i < idx; i += 1) {
        if (bars[i].t >= "10:00" && priceToHundredths(bars[i].c) > ibHighH) {
          firstBreakIdx = i;
          break;
        }
      }
    } else if (!isLong && ibLow != null) {
      const ibLowH = priceToHundredths(ibLow);
      for (let i = 0; i < idx; i += 1) {
        if (bars[i].t >= "10:00" && priceToHundredths(bars[i].c) < ibLowH) {
          firstBreakIdx = i;
          break;
        }
      }
    }
    const hasIbBreak = firstBreakIdx >= 0;
    diagnostics.push(hasIbBreak ? "IB_BREAK_CONFIRMED" : "NO_IB_CLOSE");
    if (hasIbBreak) {
      const retestBars = bars.slice(firstBreakIdx + 1, idx + 1);
      let hasRetest = false;
      if (isLong && ibHigh != null) {
        const ibHighH = priceToHundredths(ibHigh);
        hasRetest = retestBars.some((b) => priceToHundredths(b.l) <= ibHighH + retestZoneH);
      } else if (!isLong && ibLow != null) {
        const ibLowH = priceToHundredths(ibLow);
        hasRetest = retestBars.some((b) => priceToHundredths(b.h) >= ibLowH - retestZoneH);
      }
      diagnostics.push(hasRetest ? "IB_RETEST_CONFIRMED" : "NO_IB_RETEST");
    }
    diagnostics.push(candleConfirmed ? "CONFIRMATION_CANDLE_OK" : "NO_CONFIRMATION_CANDLE");
  } else if (setupCode === "VWAP_PULLBACK_A") {
    const checkBars = idx > 0 ? [bars[idx - 1], entryBar] : [entryBar];
    const hasVwapPullback = isLong
      ? checkBars.some((b) => priceToHundredths(b.l) <= priceToHundredths(b.vwap) + retestZoneH)
      : checkBars.some((b) => priceToHundredths(b.h) >= priceToHundredths(b.vwap) - retestZoneH);
    diagnostics.push(hasVwapPullback ? "VWAP_PULLBACK_CONFIRMED" : "NO_VWAP_PULLBACK");
    diagnostics.push(candleConfirmed ? "CONFIRMATION_CANDLE_OK" : "NO_CONFIRMATION_CANDLE");
  } else if (setupCode === "ORB_15M_RETEST" || setupCode === "ORB_15M_BREAK") {
    const orbLvls = computeOrb15LevelsFromBars(bars);
    const orbHighH = orbLvls ? priceToHundredths(orbLvls.or_high) : null;
    const orbLowH = orbLvls ? priceToHundredths(orbLvls.or_low) : null;
    if (setupCode === "ORB_15M_RETEST") {
      let firstOrbBreakIdx = -1;
      if (isLong && orbHighH !== null) {
        for (let i = 0; i < idx; i += 1) {
          if (bars[i].t >= "09:45" && priceToHundredths(bars[i].c) > orbHighH) {
            firstOrbBreakIdx = i;
            break;
          }
        }
      } else if (!isLong && orbLowH !== null) {
        for (let i = 0; i < idx; i += 1) {
          if (bars[i].t >= "09:45" && priceToHundredths(bars[i].c) < orbLowH) {
            firstOrbBreakIdx = i;
            break;
          }
        }
      }
      const hasOrbBreak = firstOrbBreakIdx >= 0;
      diagnostics.push(hasOrbBreak ? "ORB_BREAK_CONFIRMED" : "NO_ORB_CLOSE");
      if (hasOrbBreak) {
        const retestBars = bars.slice(firstOrbBreakIdx + 1, idx + 1);
        let hasOrbRetest = false;
        if (isLong && orbHighH !== null) {
          hasOrbRetest = retestBars.some((b) => priceToHundredths(b.l) <= orbHighH + retestZoneH);
        } else if (!isLong && orbLowH !== null) {
          hasOrbRetest = retestBars.some((b) => priceToHundredths(b.h) >= orbLowH - retestZoneH);
        }
        diagnostics.push(hasOrbRetest ? "ORB_RETEST_CONFIRMED" : "NO_ORB_RETEST");
      }
      diagnostics.push(candleConfirmed ? "CONFIRMATION_CANDLE_OK" : "NO_CONFIRMATION_CANDLE");
    } else {
      let directBreakOk = false;
      if (isLong && orbHighH !== null) directBreakOk = entryH > orbHighH;
      else if (!isLong && orbLowH !== null) directBreakOk = entryH < orbLowH;
      diagnostics.push(directBreakOk ? "ORB_DIRECT_BREAK_OK" : "NO_ORB_CLOSE");
      diagnostics.push(candleConfirmed ? "CONFIRMATION_CANDLE_OK" : "NO_CONFIRMATION_CANDLE");
    }
    if (spec.has_1000_news_guard && entryBar.t < "10:00") {
      const has1000High = (session.news_events || []).some(
        (ev) => ev.impact === "HIGH" && ev.time_et === "10:00"
      );
      if (has1000High) diagnostics.push("NEWS_1000_VIOLATION");
    }
  } else if (setupCode === "MR_IB_FAKEOUT") {
    const ibHigh = session.levels && session.levels.ib_high;
    const ibLow = session.levels && session.levels.ib_low;
    const prevBar = idx > 0 ? bars[idx - 1] : null;
    let fakeoutOk = false;
    if (!isLong && ibHigh != null) {
      const ibHighH = priceToHundredths(ibHigh);
      const upSweep =
        priceToHundredths(entryBar.h) > ibHighH ||
        (prevBar !== null && prevBar.t >= "10:00" && priceToHundredths(prevBar.c) > ibHighH);
      fakeoutOk = upSweep && entryH < ibHighH;
    } else if (isLong && ibLow != null) {
      const ibLowH = priceToHundredths(ibLow);
      const dnSweep =
        priceToHundredths(entryBar.l) < ibLowH ||
        (prevBar !== null && prevBar.t >= "10:00" && priceToHundredths(prevBar.c) < ibLowH);
      fakeoutOk = dnSweep && entryH > ibLowH;
    }
    diagnostics.push(fakeoutOk ? "IB_FAKEOUT_CONFIRMED" : "NO_IB_FAKEOUT");
    diagnostics.push(candleConfirmed ? "CONFIRMATION_CANDLE_OK" : "NO_CONFIRMATION_CANDLE");
    const distToVwapH = isLong ? vwapH - entryH : entryH - vwapH;
    const minVwapSpaceH = stopTicks * 25;
    diagnostics.push(distToVwapH >= minVwapSpaceH ? "VWAP_SPACE_OK" : "VWAP_TOO_CLOSE");
  } else if (setupCode === "MR_VWAP_FADE") {
    const wallTolH = 300;
    let wallRejectOk = false;
    if (!isLong) {
      const highWalls = [
        session.levels && session.levels.pdh,
        session.levels && session.levels.eu_high,
        session.levels && session.levels.asia_high,
      ]
        .filter((lvl) => lvl != null)
        .map((lvl) => priceToHundredths(lvl));
      const barHiH = priceToHundredths(entryBar.h);
      wallRejectOk = highWalls.some((lw) => barHiH >= lw - wallTolH && entryH < lw);
    } else {
      const lowWalls = [
        session.levels && session.levels.pdl,
        session.levels && session.levels.eu_low,
        session.levels && session.levels.asia_low,
      ]
        .filter((lvl) => lvl != null)
        .map((lvl) => priceToHundredths(lvl));
      const barLoH = priceToHundredths(entryBar.l);
      wallRejectOk = lowWalls.some((lw) => barLoH <= lw + wallTolH && entryH > lw);
    }
    diagnostics.push(wallRejectOk ? "WALL_REJECT_CONFIRMED" : "NO_WALL_REJECT");
    diagnostics.push(candleConfirmed ? "CONFIRMATION_CANDLE_OK" : "NO_CONFIRMATION_CANDLE");
    const distToVwapH = isLong ? vwapH - entryH : entryH - vwapH;
    const minVwapSpaceH = stopTicks * 25;
    diagnostics.push(distToVwapH >= minVwapSpaceH ? "VWAP_SPACE_OK" : "VWAP_TOO_CLOSE");
  }

  if (stopTicks > cfg.stop_max_ticks) diagnostics.push("STOP_EXCEEDS_MAX");
  else if (stopTicks < cfg.stop_min_ticks) diagnostics.push("STOP_TOO_TIGHT");
  else diagnostics.push("STOP_IN_CORRIDOR");

  if (session.traffic_light === "RED") diagnostics.push("RED_DAY_VIOLATION");

  const levelEntries = [
    ["PDH", session.levels && session.levels.pdh],
    ["PDL", session.levels && session.levels.pdl],
    ["Asia-Hoch", session.levels && session.levels.asia_high],
    ["Asia-Tief", session.levels && session.levels.asia_low],
    ["EU-Hoch", session.levels && session.levels.eu_high],
    ["EU-Tief", session.levels && session.levels.eu_low],
  ];
  const obsCandidates = [];
  for (const [label, lvl] of levelEntries) {
    if (lvl == null) continue;
    const lvlH = priceToHundredths(lvl);
    if (isLong && lvlH > entryH) obsCandidates.push([label, lvlH - entryH]);
    else if (!isLong && lvlH < entryH) obsCandidates.push([label, entryH - lvlH]);
  }

  let nearestObstacle = null;
  const reqSpaceH = roundHalfUpInt(stopTicks * 25 * 1.5);
  if (obsCandidates.length) {
    obsCandidates.sort((a, b) => a[1] - b[1]);
    const [obsLabel, obsDistH] = obsCandidates[0];
    nearestObstacle = {
      label: obsLabel,
      distance_points: round2Str(obsDistH / 100),
      distance_r: round2Str(obsDistH / (stopTicks * 25)),
    };
    diagnostics.push(obsDistH < reqSpaceH ? "OBSTACLE_TOO_CLOSE" : "FREE_SPACE_OK");
  } else {
    diagnostics.push("FREE_SPACE_OK");
  }

  const enforcedRuleViolation = diagnostics.some((d) => HARD_VIOLATION_DIAGNOSTICS.has(d));
  let recommendedGrade = "A";
  if (enforcedRuleViolation) recommendedGrade = "C";
  else if (
    diagnostics.includes("NO_IB_CLOSE") ||
    diagnostics.includes("NO_IB_RETEST") ||
    diagnostics.includes("NO_ORB_CLOSE") ||
    diagnostics.includes("NO_ORB_RETEST") ||
    diagnostics.includes("NO_IB_FAKEOUT") ||
    diagnostics.includes("NO_WALL_REJECT") ||
    diagnostics.includes("VWAP_TOO_CLOSE") ||
    diagnostics.includes("NO_VWAP_PULLBACK") ||
    diagnostics.includes("NO_CONFIRMATION_CANDLE") ||
    diagnostics.includes("OBSTACLE_TOO_CLOSE") ||
    diagnostics.includes("STOP_TOO_TIGHT")
  ) {
    recommendedGrade = "B";
  }

  const warnTags = [
    "STOP_EXCEEDS_MAX",
    "STOP_TOO_TIGHT",
    "RED_DAY_VIOLATION",
    "COUNTER_VWAP",
    "NEWS_1000_VIOLATION",
    "NO_VWAP_MAGNET",
  ].filter((w) => diagnostics.includes(w));
  const sourceOrigin = req.replay_mode === "BLIND" ? "REPLAY_BLIND" : "REPLAY_COACH";
  const entryTimeEt = add5MinHHMM(entryBar.t);

  return {
    playbook_id: spec.id,
    session_id: session.session_id,
    trading_date: session.trading_date,
    replay_mode: req.replay_mode,
    source_origin: sourceOrigin,
    setup: setupCode,
    direction: req.direction,
    contracts,
    target_rr: targetRr,
    entry_bar_t: entryBar.t,
    entry_time_et: entryTimeEt,
    exit_bar_time_et: exitBarTimeEt,
    entry_price: ticksToPriceStr(entryTicks),
    stop_price: ticksToPriceStr(stopPriceTicks),
    tp_price: ticksToPriceStr(tpPriceTicks),
    exit_price: ticksToPriceStr(exitPriceTicks),
    exit_reason: exitReason,
    stop_ticks: stopTicks,
    stop_points: round2Str(stopTicks / 4),
    pnl_ticks: pnlTicks,
    pnl_points: round2Str(pnlTicks / 4),
    gross_pnl_usd_cents: grossUsdCents,
    fees_usd_cents: feesUsdCents,
    net_pnl_usd_cents: netUsdCents,
    gross_r: grossR,
    net_r: netR,
    net_r_slip2: netRSlip2,
    hypotheses: {
      hit_1_5r: hit15,
      hit_2_0r: hit20,
      be_stopped_out: beStoppedOut,
      h_2_0r_time_stop_r: h20TimeStopR,
    },
    diagnostics,
    nearest_obstacle: nearestObstacle,
    recommended_grade: recommendedGrade,
    enforced_rule_violation: enforcedRuleViolation,
    guardrail_warning: warnTags.length ? warnTags.join("|") : null,
    briefing_context: buildSessionBriefingContext(session),
    import_hash: computeSyncReplayHash("REPLAY_TRADE", [
      sourceOrigin,
      session.session_id,
      entryTimeEt,
      setupCode,
      req.direction,
      stopTicks,
      contracts,
    ]),
  };
}

/**
 * Clientseitige 6-Gate-Readiness-Engine fuer den Offline-PWA-Modus (Paritaet zu replay_engine.py).
 */
export function evaluatePhase2ReadinessLocal(
  backtestTrades,
  dayLogs,
  learnProgress,
  config = {},
  coachTrades = [],
  playbookId = DEFAULT_PLAYBOOK_ID
) {
  const spec = getPlaybookSpec(playbookId);
  const tickVal = Number(config.tick_value_usd_cents || 50);
  const defaultFeeRt = Number(config.default_fee_roundturn_usd_cents || 150);
  const blindTrades = (backtestTrades || []).filter((t) => t.source_origin === "REPLAY_BLIND");
  const completeBlind = blindTrades
    .filter((t) => t.status === "COMPLETE")
    .sort((a, b) => `${a.trading_date}|${a.logged_at}`.localeCompare(`${b.trading_date}|${b.logged_at}`));
  const blindLogs = (dayLogs || []).filter((d) => d.source_origin === "REPLAY_BLIND");
  const blindNoTrades = blindLogs.filter((d) => d.entry_type === "NO_TRADE");

  // Gate 1 (playbook-spezifisch)
  const g1 = computeTheoryGateSummary(learnProgress || createEmptyLearnProgress(), spec.id);

  // Gate 2
  const blindCount = completeBlind.length;
  const sessionsPlayed = new Set([
    ...((learnProgress && learnProgress.completed_blind_sessions) || []),
    ...completeBlind.map((t) => t.replay_session_id).filter(Boolean),
    ...blindNoTrades.map((d) => d.replay_session_id).filter(Boolean),
  ]).size;
  const gate2Passed = blindCount >= 50;

  // R-Reihe, Kosten-Stress & OOS
  const rValues = [];
  const stressedR = [];
  let zeroFeeCount = 0;
  let linkedCount = 0;
  const regimeCounts = {};
  const setupCounts = {};
  let cumActual = 0;
  let cum15 = 0;
  let cum20 = 0;
  let cumBe = 0;
  let hypCount = 0;

  for (const t of completeBlind) {
    if (Number(t.fees_usd_cents || 0) === 0) zeroFeeCount += 1;
    setupCounts[t.setup] = (setupCounts[t.setup] || 0) + 1;
    if (t.briefing_context) {
      linkedCount += 1;
      const al = t.briefing_context.trend_alignment || "NEUTRAL";
      regimeCounts[al] = (regimeCounts[al] || 0) + 1;
    }
    const st = Number(t.stop_ticks || 0);
    const ct = Number(t.contracts || 1);
    if (st > 0 && ct > 0) {
      const riskCents = st * tickVal * ct;
      const netR = Number(t.net_pnl_usd_cents) / riskCents;
      const feesR = Number(t.fees_usd_cents || 0) / riskCents;
      rValues.push(netR);

      const baseFee = Math.max(Number(t.fees_usd_cents || 0), defaultFeeRt * ct);
      const extraCostCents = baseFee + 2 * tickVal * ct;
      stressedR.push((Number(t.net_pnl_usd_cents) - extraCostCents) / riskCents);

      const h = t.hypotheses || {};
      const r15 =
        h.hit_1_5r === true ? 1.5 - feesR : t.exit_reason === "TIME_STOP" ? netR : -1.0 - feesR;
      const r20 =
        h.hit_2_0r === true
          ? 2.0 - feesR
          : h.h_2_0r_time_stop_r != null
            ? Number(h.h_2_0r_time_stop_r)
            : t.exit_reason === "TIME_STOP"
              ? netR
              : -1.0 - feesR;
      const rBe =
        h.be_stopped_out === true
          ? -feesR
          : h.hit_2_0r === true
            ? 2.0 - feesR
            : h.h_2_0r_time_stop_r != null
              ? Number(h.h_2_0r_time_stop_r)
              : t.exit_reason === "TIME_STOP"
                ? netR
                : -1.0 - feesR;
      cumActual += netR;
      cum15 += r15;
      cum20 += r20;
      cumBe += rBe;
      hypCount += 1;
    }
  }

  const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const expR = mean(rValues);
  const stressExpR = mean(stressedR);
  const stressOk = stressExpR !== null && stressExpR > 0;
  const gate3Passed = expR !== null && expR > 0 && zeroFeeCount === 0 && stressOk;

  // Gate 4: t-Statistik, 70/30 OOS & Ein-Regime-Check
  let tStat = null;
  if (rValues.length >= 2) {
    const m = expR;
    const variance =
      rValues.reduce((acc, v) => acc + (v - m) * (v - m), 0) / (rValues.length - 1);
    const sd = Math.sqrt(variance);
    if (sd > 0) tStat = m / (sd / Math.sqrt(rValues.length));
  }
  const activeSetups = Object.values(setupCounts).filter((cnt) => cnt >= 5).length;
  const tThreshold = activeSetups >= 2 ? 3.0 : 2.0;

  let oosAvailable = false;
  let oosDegradation = false;
  if (rValues.length >= 20) {
    oosAvailable = true;
    const splitIdx = Math.max(1, Math.floor(rValues.length * 0.7));
    const inMean = mean(rValues.slice(0, splitIdx));
    const outMean = mean(rValues.slice(splitIdx));
    if (inMean !== null && outMean !== null && inMean > 0 && (outMean <= 0 || outMean < inMean * 0.5)) {
      oosDegradation = true;
    }
  }

  let oneRegimeWarning = null;
  if (linkedCount >= 10) {
    const topEntry = Object.entries(regimeCounts).sort((a, b) => b[1] - a[1])[0];
    if (topEntry && (topEntry[1] / linkedCount) * 100 >= 85) {
      oneRegimeWarning = `${round2Str((topEntry[1] / linkedCount) * 100)} % deiner Trades stammen aus Regime ${topEntry[0]}.`;
    }
  }
  const gate4Passed =
    tStat !== null &&
    tStat >= tThreshold &&
    oosAvailable &&
    !oosDegradation &&
    linkedCount >= 50 &&
    oneRegimeWarning === null;

  // Gate 5: Disziplin & letzte 10 gespielte Sessions nach logged_at
  const discEvents = [];
  for (const t of completeBlind) {
    const isRed =
      (t.replay_diagnostics || []).includes("RED_DAY_VIOLATION") ||
      (t.briefing_context && t.briefing_context.traffic_light === "RED");
    const isViol = Boolean(t.rule_violation) || t.process_grade === "C" || isRed;
    const w = isViol ? 0 : t.process_grade === "B" ? 0.75 : 1.0;
    discEvents.push({ loggedAt: t.logged_at || "", td: t.trading_date || "", w, isViol, isRed });
  }
  for (const d of blindNoTrades) {
    discEvents.push({ loggedAt: d.logged_at || "", td: d.trading_date || "", w: 1.0, isViol: false, isRed: false });
  }
  discEvents.sort((a, b) => `${a.loggedAt}|${a.td}`.localeCompare(`${b.loggedAt}|${b.td}`));
  const discPct = discEvents.length
    ? (discEvents.reduce((acc, e) => acc + e.w, 0) / discEvents.length) * 100
    : 0;
  let streak = 0;
  for (const ev of discEvents) streak = ev.isViol ? 0 : streak + 1;
  const recentRedViolations = discEvents.slice(-10).filter((e) => e.isRed).length;
  const gate5Passed = discEvents.length > 0 && discPct >= 90 && recentRedViolations === 0;

  // Gate 6: Hypothesen-Klarheit
  const variants = [
    ["1,5:1", cum15],
    ["2,0:1", cum20],
    ["Break-Even (+1 R)", cumBe],
  ].sort((a, b) => b[1] - a[1]);
  const [bestVariant, bestCumR] = variants[0];
  const gate6Passed = hypCount >= 50 && bestCumR > 0;
  const gate6Warning =
    hypCount >= 50 && bestCumR - cumActual > 3.0
      ? `Alternative ${bestVariant} liegt ${round2Str(bestCumR - cumActual)} R vor deiner aktuellen Ausführung.`
      : null;

  const gates = {
    theory_drills: {
      passed: g1.passed,
      current: {
        completed_modules: g1.completedModules,
        total_modules: g1.totalModules,
        answered_drills: g1.answeredDrills,
        mastered_drills: g1.masteredDrills,
        total_drills: g1.totalDrills,
        mastery_pct: round2Str(g1.masteryPct),
      },
      target: `${g1.totalModules}/${g1.totalModules} Module, >= ${g1.minAnswered} Drills, >= 85 % Beherrschung`,
      reason: g1.passed
        ? "Theorie-Fundament und Pflicht-Drills bestanden."
        : `Schließe alle ${g1.totalModules} Micro-Lektionen ab und beherrsche mind. 85 % der ${g1.totalDrills} Pflicht-Drills.`,
      warning: null,
    },
    blind_sample: {
      passed: gate2Passed,
      current: {
        blind_complete_trades: blindCount,
        blind_no_trades: blindNoTrades.length,
        blind_sessions_played: sessionsPlayed,
      },
      target: ">= 50 Blind-Trades",
      reason: gate2Passed
        ? "Mindest-Stichprobe von 50 Blind-Trades erreicht."
        : `Noch ${Math.max(0, 50 - blindCount)} abgeschlossene Blind-Trades bis zur Mindest-Stichprobe.`,
      warning: null,
    },
    net_edge_stress: {
      passed: gate3Passed,
      current: {
        expectancy_r: expR !== null ? round2Str(expR) : null,
        zero_fee_trades_count: zeroFeeCount,
        stress_2x_expectancy_r: stressExpR !== null ? round2Str(stressExpR) : null,
        edge_survives_stress: stressOk,
      },
      target: "Netto-R > 0, 0 Gebühren-Lücken, 2x-Stress bestanden",
      reason: gate3Passed
        ? "Kante bleibt nach realen Gebühren und 2x-Stress positiv."
        : "Netto-Erwartung muss > 0 R sein und den 2x-Kosten- plus 2-Tick-Slippage-Test überleben.",
      warning: null,
    },
    stats_oos: {
      passed: gate4Passed,
      current: {
        t_stat: tStat !== null ? round2Str(tStat) : null,
        t_threshold: round2Str(tThreshold),
        oos_available: oosAvailable,
        oos_degradation: oosDegradation,
        linked_trades_count: linkedCount,
        one_regime_warning: oneRegimeWarning,
      },
      target: `t >= ${round2Str(tThreshold)}, OOS stabil, >= 50 verknüpfte Trades`,
      reason: gate4Passed
        ? "Statistische Signifikanz, 70/30 OOS und Regime-Breite bestanden."
        : "t-Statistik, Out-of-Sample-Stabilität oder Regime-Vielfalt noch nicht ausreichend.",
      warning: oneRegimeWarning,
    },
    discipline: {
      passed: gate5Passed,
      current: {
        discipline_score_pct: round2Str(discPct),
        recent_red_violations: recentRedViolations,
        current_streak: streak,
      },
      target: ">= 90,00 % Disziplin & 0 Rote-Ampel-Verstöße (letzte 10 Sessions)",
      reason: gate5Passed
        ? "Prozess-Disziplin stabil über 90 % ohne aktuelle Rote-Ampel-Verstöße."
        : "Prozess-Disziplin unter 90 % oder Rote-Ampel-Verstoß in den letzten 10 Sessions.",
      warning: null,
    },
    hypothesis_clarity: {
      passed: gate6Passed,
      current: {
        evaluated_trades: hypCount,
        best_variant: bestVariant,
        best_cum_r: round2Str(bestCumR),
        actual_cum_r: round2Str(cumActual),
        totals: {
          actual_r: round2Str(cumActual),
          h_1_5r: round2Str(cum15),
          h_2_0r: round2Str(cum20),
          h_be: round2Str(cumBe),
        },
      },
      target: "Klarer positiver CRV-Sieger über >= 50 Blind-Trades",
      reason: gate6Passed
        ? `Spitzenreiter im Vergleich: ${bestVariant} (${round2Str(bestCumR)} R).`
        : "Noch keine belastbare positive CRV-Variante über mindestens 50 Blind-Trades.",
      warning: gate6Warning,
    },
  };

  const passedGates = Object.values(gates).filter((g) => g.passed).length;
  return {
    playbook_id: spec.id,
    overall_ready: passedGates === 6,
    passed_gates: passedGates,
    total_gates: 6,
    blind_trade_count: blindCount,
    blind_no_trade_count: blindNoTrades.length,
    coach_trade_count: (coachTrades || []).length,
    linked_trades_count: linkedCount,
    gates,
  };
}

/**
 * Deterministische Mischung der Blind-Sessions quer ueber alle Monate (verhindert Regime-Cluster-Bias
 * und Vortags-Vorwissen, bleibt aber ueber alle Geraete hinweg reproduzierbar).
 */
export function orderBlindSessionsDeterministic(sessions) {
  const list = Array.isArray(sessions) ? [...sessions] : [];
  const score = (sid) => {
    let h = 2166136261;
    const raw = `EDGE_BLIND_SHUFFLE_V1|${sid || ""}`;
    for (let i = 0; i < raw.length; i += 1) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  return list.sort((a, b) => {
    const sa = score(a.session_id);
    const sb = score(b.session_id);
    if (sa !== sb) return sa - sb;
    return String(a.session_id || "").localeCompare(String(b.session_id || ""));
  });
}
