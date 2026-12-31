"use strict";

// These database settings are scoped to an employee and a calendar year.
// An empty table means the standard policy applies to everyone.
async function loadEmployeeLeaveOverride(db, employeeId) {
  const [rows] = await db.query(
    "SELECT paid_leave_disabled_from_year, pl_carry_reset_year FROM employee_leave_year_exceptions WHERE employee_id = ? LIMIT 1",
    [employeeId]
  );
  return rows[0] || {};
}

function paidLeaveDisabled(override, year) {
  return override.paid_leave_disabled_from_year != null &&
    Number(year) >= Number(override.paid_leave_disabled_from_year);
}

function resetPlCarry(override, year) {
  return override.pl_carry_reset_year != null &&
    Number(year) === Number(override.pl_carry_reset_year);
}

module.exports = { loadEmployeeLeaveOverride, paidLeaveDisabled, resetPlCarry };
