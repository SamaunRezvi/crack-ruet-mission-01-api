// Timestamps always arrive as YYYY-MM-DDTHH:MM:SS+06:00 (Dhaka time).
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+06:00$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function validDate(y, mo, d) {
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

// Returns { sec, hour, hourKey, dayNum } or null when malformed.
function parseTs(value) {
  if (typeof value !== "string") return null;
  const m = TS_RE.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (h > 23 || mi > 59 || s > 59 || !validDate(y, mo, d)) return null;
  const dayNum = Math.floor(Date.UTC(y, mo - 1, d) / 86400000);
  return {
    sec: dayNum * 86400 + h * 3600 + mi * 60 + s - 6 * 3600,
    hour: h,
    hourKey: value.slice(0, 13),
    dayNum,
  };
}

// Returns the day number of a YYYY-MM-DD date or null when malformed.
function parseDay(value) {
  if (typeof value !== "string") return null;
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  if (!validDate(y, mo, d)) return null;
  return Math.floor(Date.UTC(y, mo - 1, d) / 86400000);
}

module.exports = { parseTs, parseDay };
