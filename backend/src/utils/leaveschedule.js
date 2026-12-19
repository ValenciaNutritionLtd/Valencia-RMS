// Calendar dates are calculated in UTC to avoid DST or browser timezone shifts.
const LONG_LEAVE_DAYS = 3;
const ADVANCE_NOTICE_DAYS = 15;
const LEAVE_GAP_DAYS = 10;
const normalize = value => String(value ?? "").trim().toLowerCase();
const isClPl = type => ["casual", "mandatory", "privileged"].includes(normalize(type));
// Half-day CL is permitted even within the gap; PL remains full-day only.
const isGapRestricted = row => isClPl(row.leave_type) &&
  !(normalize(row.leave_type) === "casual" && Number(row.total_days) === 0.5);


function validDay(value) {
  const day = String(value ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const parsed = new Date(day + "T00:00:00Z");
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === day ? day : "";
}

function addCalendarDays(value, count) {
  const day = validDay(value);
  if (!day) return "";
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}

function indiaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const isLongLeave = row => isClPl(row.leave_type) && Number(row.total_days) >= LONG_LEAVE_DAYS;
const isActiveLeave = row =>
  ["pending", "approved"].includes(normalize(row.status)) &&
  normalize(row.revert_status) !== "approved";

function noticeMessage(candidate, today) {
  const start = validDay(candidate.start_date);
  const earliest = addCalendarDays(today, ADVANCE_NOTICE_DAYS);
  if (isLongLeave(candidate) && start && earliest && start < earliest) {
    return `Casual or Privileged Leave of 3 or more leave days requires 15 calendar days' advance notice. Earliest start date: ${earliest}.`;
  }
  return "";
}

function gapMessage(candidate, existingRows = []) {
  if (!isGapRestricted(candidate)) return "";
  const start = validDay(candidate.start_date);
  const end = validDay(candidate.end_date || candidate.start_date);
  if (!start || !end || end < start) return "";
  const overlaps = (a, b, c, d) => a <= d && b >= c;
  for (const row of existingRows) {
    if (!isActiveLeave(row) || !isGapRestricted(row)) continue;
    if (candidate.leave_id != null && String(row.leave_id) === String(candidate.leave_id)) continue;
    const oldStart = validDay(row.start_date);
    const oldEnd = validDay(row.end_date || row.start_date);
    if (!oldStart || !oldEnd || oldEnd < oldStart) continue;
    if (isLongLeave(row)) {
      const gapStart = addCalendarDays(oldEnd, 1);
      const gapEnd = addCalendarDays(oldEnd, LEAVE_GAP_DAYS);
      if (overlaps(start, end, gapStart, gapEnd)) {
        return `A 10-calendar-day gap follows your ${normalize(row.status)} long Casual/Privileged Leave ending ${oldEnd}. Full-day Casual Leave and Privileged Leave are unavailable through ${gapEnd}. Half-day CL remains permitted. Full-day CL or PL may resume from ${addCalendarDays(gapEnd, 1)}.`;
      }
    }
    // Check the opposite booking order too: a newly requested long leave cannot
    // create a restricted period that conflicts with another reserved Casual or Privileged Leave.
    if (isLongLeave(candidate)) {
      const gapStart = addCalendarDays(end, 1);
      const gapEnd = addCalendarDays(end, LEAVE_GAP_DAYS);
      if (overlaps(oldStart, oldEnd, gapStart, gapEnd)) {
        return `This long leave would require a 10-calendar-day gap through ${gapEnd}, conflicting with your ${normalize(row.status)} leave on ${oldStart} to ${oldEnd}. Choose another date or resolve the existing application.`;
      }
    }
  }
  return "";
}

// Date-independent reservation data, scoped to the employee. Never use
// client-side history as the source of truth for submission validation.
async function loadLeaveSchedule(db, employeeId) {
  const [rows] = await db.query(`
    SELECT leave_id, leave_type, DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date,
      DATE_FORMAT(COALESCE(end_date,start_date),'%Y-%m-%d') AS end_date,
      total_days, status, COALESCE(revert_status,'none') AS revert_status
    FROM leave_applications
    WHERE employee_id=?
      AND LOWER(TRIM(leave_type)) IN ('casual','mandatory','privileged')
      AND LOWER(TRIM(status)) IN ('pending','approved')
      AND LOWER(COALESCE(revert_status,'none')) <> 'approved'
    ORDER BY start_date, leave_id
  `, [employeeId]);
  return rows;
}

function scheduleMessage(candidate, existingRows, today, { historicalHrRecord = false } = {}) {
  // Authorized HR historical recordings describe leave that already happened;
  // do not retroactively invalidate previously taken leave.
  if (historicalHrRecord) return "";
  return noticeMessage(candidate, today) || gapMessage(candidate, existingRows);
}

module.exports = { LONG_LEAVE_DAYS, ADVANCE_NOTICE_DAYS, LEAVE_GAP_DAYS,
  validDay, addCalendarDays, indiaToday, isClPl, isLongLeave,
  isActiveLeave, noticeMessage, gapMessage, loadLeaveSchedule, scheduleMessage };
