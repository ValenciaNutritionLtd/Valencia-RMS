// Explicit leave recipients are authoritative; department/global routing is only a fallback.
const overrideExists = (employee = "la.employee_id") => `EXISTS (
  SELECT 1 FROM user_mail_recipient_overrides lro
  WHERE lro.source_user_id = ${employee} AND lro.mail_type = 'leave'
)`;

const selectedRecipient = (employee = "la.employee_id") => `EXISTS (
  SELECT 1 FROM user_mail_recipient_overrides lrs
  WHERE lrs.source_user_id = ${employee} AND lrs.mail_type = 'leave'
    AND lrs.recipient_user_id = ?
)`;

function leaveAudienceScope(actorId, fallbackSql = "1 = 1", fallbackParams = [], employee = "la.employee_id") {
  return {
    sql: `(${selectedRecipient(employee)} OR (NOT (${overrideExists(employee)}) AND (${fallbackSql})))`,
    params: [actorId, ...fallbackParams],
  };
}

function adminLeaveScope(admin, globalAccess, employee = "la.employee_id", roleAlias = "employee_role", userAlias = "employee") {
  const role = `LOWER(TRIM(${roleAlias}.role_name))`;
  const fallback = globalAccess
    ? `${role} IN ('employee','admin','administrator')`
    : `${role} = 'employee' AND (
      EXISTS (SELECT 1 FROM user_departments eu WHERE eu.user_id = ${userAlias}.user_id
        AND eu.department_id IN (SELECT au.department_id FROM user_departments au WHERE au.user_id = ?))
      OR ${userAlias}.department_id IN (SELECT au.department_id FROM user_departments au WHERE au.user_id = ?)
      OR EXISTS (SELECT 1 FROM user_departments eu WHERE eu.user_id = ${userAlias}.user_id AND eu.department_id = ?)
      OR ${userAlias}.department_id = ?
    )`;
  return leaveAudienceScope(admin.user_id, fallback, globalAccess ? [] : [
    admin.user_id, admin.user_id, admin.department_id, admin.department_id
  ], employee);
}

function addAdminLeaveScope(parts, params, admin, globalAccess) {
  const scope = adminLeaveScope(admin, globalAccess);
  parts.push(scope.sql);
  params.push(...scope.params);
}

async function getLeaveOverrides(db, employeeId) {
  // Keep override rows even if a recipient has been disabled or has no email.
  // Never fall back to unselected recipients because a selected account is unavailable.
  const [rows] = await db.query(`
    SELECT o.recipient_user_id, u.user_id, u.full_name, u.email, u.status, r.role_name
    FROM user_mail_recipient_overrides o
    LEFT JOIN users u ON u.user_id = o.recipient_user_id
    LEFT JOIN roles r ON r.role_id = u.role_id
    WHERE o.source_user_id = ? AND o.mail_type = 'leave'
  `, [employeeId]);
  return rows;
}

const cleanEmails = list => [...new Set(list.map(email => String(email || "").trim().toLowerCase()).filter(Boolean))];
const isActive = row => String(row.status || "active").toLowerCase() === "active";

function routeLeaveMail(overrides, defaultTo, defaultCc) {
  const to = cleanEmails(overrides.length ? overrides.filter(isActive).map(row => row.email) : defaultTo);
  const cc = overrides.length ? [] : cleanEmails(defaultCc).filter(email => !to.includes(email));
  return { to, cc };
}

async function resolveLeaveMail(db, employeeId, defaultTo, defaultCc) {
  const overrides = await getLeaveOverrides(db, employeeId);
  return routeLeaveMail(overrides, defaultTo, defaultCc);
}

function canEscalateOverride(overrides) {
  return !overrides.length || overrides.some(row => isActive(row) && String(row.role_name || "").toLowerCase() === "superadmin");
}

// HR attendance calculations must retain all leave records. Restrict only the application inbox.
async function restrictLeaveInbox(db, lists, actorId) {
  const rows = lists.leave_applications || [];
  if (!rows.length) return lists;
  const employeeIds = [...new Set(rows.map(row => row.employee_id))];
  const [overrides] = await db.query(
    "SELECT source_user_id, recipient_user_id FROM user_mail_recipient_overrides WHERE mail_type = 'leave' AND source_user_id IN (?)",
    [employeeIds]
  );
  const byEmployee = new Map();
  for (const row of overrides) {
    const id = Number(row.source_user_id);
    if (!byEmployee.has(id)) byEmployee.set(id, new Set());
    byEmployee.get(id).add(Number(row.recipient_user_id));
  }
  const visible = rows.filter(row => !byEmployee.has(Number(row.employee_id)) || byEmployee.get(Number(row.employee_id)).has(Number(actorId)));
  const summary = { total: visible.length };
  for (const status of ["Pending", "Escalated", "Approved", "Rejected"]) {
    summary[status.toLowerCase()] = visible.filter(row => row.display_status === status).length;
  }
  return { ...lists, leave_applications: visible, leave_application_summary: summary };
}

module.exports = { overrideExists, selectedRecipient, leaveAudienceScope, adminLeaveScope, addAdminLeaveScope, getLeaveOverrides, routeLeaveMail, resolveLeaveMail, canEscalateOverride, restrictLeaveInbox };
