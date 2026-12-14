/* Edge (MNQ): Zentrale, DST-exakte Umrechnung America/New_York -> Europe/Berlin (MEZ/MESZ)
 *
 * Architektur-Regel:
 * - Intern (Backend, JSON, Replay-Pack, Hashes) bleibt America/New_York kanonisch.
 * - An der gesamten Oberflaeche werden ausschliesslich europaeische Uhrzeiten (Europe/Berlin) angezeigt.
 */

function parseDateParts(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || "").trim());
  if (!m) return null;
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) };
}

function parseTimeParts(timeStr) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(timeStr || "").trim());
  if (!m) return null;
  return { hh: Number(m[1]), mm: Number(m[2]) };
}

function partsInTimeZone(utcMs, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const map = {};
  for (const p of fmt.formatToParts(new Date(utcMs))) {
    if (p.type !== "literal") map[p.type] = Number(p.value);
  }
  return {
    y: map.year,
    mo: map.month,
    d: map.day,
    hh: map.hour === 24 ? 0 : map.hour,
    mm: map.minute,
  };
}

/**
 * Rechnet ein lokales Datum+Uhrzeit in America/New_York exakt in UTC-Millisekunden um.
 */
export function etWallClockToUtcMs(tradingDateStr, timeEtStr) {
  const dp = parseDateParts(tradingDateStr);
  const tp = parseTimeParts(timeEtStr);
  if (!dp || !tp) return null;

  const targetAsUtc = Date.UTC(dp.y, dp.mo - 1, dp.d, tp.hh, tp.mm, 0);
  // Start-Schaetzung: EST (UTC-5) -> 2 Iterationen treffen EST (UTC-5) & EDT (UTC-4) auf die Minute genau
  let utcMs = targetAsUtc + 5 * 3600 * 1000;
  for (let i = 0; i < 2; i += 1) {
    const ny = partsInTimeZone(utcMs, "America/New_York");
    const nyAsUtc = Date.UTC(ny.y, ny.mo - 1, ny.d, ny.hh, ny.mm, 0);
    const diffMs = targetAsUtc - nyAsUtc;
    if (diffMs === 0) break;
    utcMs += diffMs;
  }
  return utcMs;
}

function tzOffsetMinutes(utcMs, timeZone) {
  const p = partsInTimeZone(utcMs, timeZone);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.hh, p.mm, 0);
  return Math.round((asUtc - utcMs) / 60000);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function berlinTzLabelForUtcMs(utcMs) {
  // Europe/Berlin: +60 min = MEZ (Winter), +120 min = MESZ (Sommer)
  const off = tzOffsetMinutes(utcMs, "Europe/Berlin");
  return off >= 90 ? "MESZ" : "MEZ";
}

/**
 * Wandelt HH:MM (ET) fuer ein konkretes Datum in 'HH:MM' (Europe/Berlin) um.
 */
export function etClockToBerlin(tradingDateStr, timeEtStr) {
  const utcMs = etWallClockToUtcMs(tradingDateStr, timeEtStr);
  if (utcMs === null) return String(timeEtStr || "");
  const de = partsInTimeZone(utcMs, "Europe/Berlin");
  return `${pad2(de.hh)}:${pad2(de.mm)}`;
}

/**
 * Wandelt HH:MM (ET) fuer ein konkretes Datum in 'HH:MM MEZ' oder 'HH:MM MESZ' um.
 */
export function etClockToBerlinWithTz(tradingDateStr, timeEtStr) {
  const utcMs = etWallClockToUtcMs(tradingDateStr, timeEtStr);
  if (utcMs === null) return String(timeEtStr || "");
  const de = partsInTimeZone(utcMs, "Europe/Berlin");
  return `${pad2(de.hh)}:${pad2(de.mm)} ${berlinTzLabelForUtcMs(utcMs)}`;
}

/**
 * Erkennt US/EU-Zeitumstellungswochen (Maerz/Oktober), in denen der Versatz 5 statt 6 Std. betraegt.
 */
export function isUsEuDstMismatch(tradingDateStr) {
  const noonUtc = etWallClockToUtcMs(tradingDateStr, "12:00");
  if (noonUtc === null) return false;
  const deOff = tzOffsetMinutes(noonUtc, "Europe/Berlin");
  const nyOff = tzOffsetMinutes(noonUtc, "America/New_York");
  const diffHours = (deOff - nyOff) / 60;
  return Math.abs(diffHours - 6) > 0.01;
}

/**
 * Liefert alle zentralen MNQ-Handelsfenster DST-exakt in Europe/Berlin fuer ein Datum.
 */
export function getBerlinSessionWindows(tradingDateStr) {
  const dp = parseDateParts(tradingDateStr);
  if (!dp) {
    return {
      tz_label: "MEZ",
      is_dst_mismatch: false,
      asia_start: "00:00",
      eu_start: "08:00",
      ny_open: "15:30",
      ib_end: "16:00",
      entry_start: "16:05",
      time_stop: "17:45",
    };
  }
  const prevUtc = Date.UTC(dp.y, dp.mo - 1, dp.d) - 86400000;
  const prevD = new Date(prevUtc);
  const prevStr = `${prevD.getUTCFullYear()}-${pad2(prevD.getUTCMonth() + 1)}-${pad2(prevD.getUTCDate())}`;
  const openUtc = etWallClockToUtcMs(tradingDateStr, "09:30");

  return {
    tz_label: openUtc !== null ? berlinTzLabelForUtcMs(openUtc) : "MEZ",
    is_dst_mismatch: isUsEuDstMismatch(tradingDateStr),
    asia_start: etClockToBerlin(prevStr, "18:00"),
    eu_start: etClockToBerlin(tradingDateStr, "02:00"),
    ny_open: etClockToBerlin(tradingDateStr, "09:30"),
    ib_end: etClockToBerlin(tradingDateStr, "10:00"),
    entry_start: etClockToBerlin(tradingDateStr, "10:05"),
    time_stop: etClockToBerlin(tradingDateStr, "11:45"),
  };
}
