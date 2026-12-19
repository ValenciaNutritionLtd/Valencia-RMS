const date = value => String(value ?? "").slice(0, 10);

/** Request dates are independent of the selected biometric attendance period. */
export function matchesRequestDates(startValue, endValue, range, today) {
  if (!range || range.mode === "all") return true;
  const start = date(startValue);
  const end = date(endValue || startValue);
  if (!start || !end || end < start) return false;
  if (range.mode === "today") return start <= today && end >= today;
  if (range.mode === "upcoming") return end >= today;
  if (range.mode === "custom") {
    if (range.from && range.to && range.from > range.to) return false;
    return (!range.from || end >= range.from) && (!range.to || start <= range.to);
  }
  return true;
}

export function summarizeFieldRows(rows, effectiveStatus) {
  const summary = { total: rows.length, pending: 0, approved: 0, rejected: 0, employees: 0, locations: 0 };
  for (const row of rows) {
    const status = effectiveStatus(row);
    if (["pending", "approved", "rejected"].includes(status)) summary[status]++;
  }
  summary.employees = new Set(rows.map(row => Number(row.employee_id)).filter(Boolean)).size;
  summary.locations = new Set(rows.map(row => String(row.location || "").trim()).filter(Boolean)).size;
  return summary;
}

// Counts use the date/name/department/type scope, before the status-only table filter.
export function summarizeLeaveRows(rows) {
  const byStatus = Object.create(null);
  for (const row of rows) {
    const status = String(row.display_status || "").trim();
    byStatus[status] = (byStatus[status] || 0) + 1;
  }
  return { total: rows.length, pending: byStatus.Pending || 0,
    escalated: byStatus.Escalated || 0, approved: byStatus.Approved || 0,
    rejected: byStatus.Rejected || 0, byStatus };
}
