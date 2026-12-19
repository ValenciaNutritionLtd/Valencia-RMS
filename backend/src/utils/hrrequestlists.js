// Shared read-only HR request list queries. The caller supplies the authorized employee scope.
function createHrRequestService({ db, getLeaveLabel, getHrLeaveDisplayStatus }) {
// Request lists are independent of the biometric attendance date range.
// Reuse these reads in the register and the lightweight HR-only refresh endpoint.
const loadHrRequestRows = async (users) => {
  const userIds = users.map(user => Number(user.user_id)).filter(Boolean);
  if (!userIds.length) return { hrLeaveRows: [], hrFieldVisitRows: [], visitCol: null, personCol: null };
  const placeholders = userIds.map(() => "?").join(",");
  const [memberCols] = await db.query("SHOW COLUMNS FROM field_visit_members");
  const cols = memberCols.map(c => String(c.Field).toLowerCase());
  const visitCol = ["field_visit_id", "visit_id"].find(c => cols.includes(c));
  const personCol = ["employee_id", "user_id", "member_id"].find(c => cols.includes(c));
  if (!visitCol || !personCol) throw new Error("Unsupported field_visit_members schema");
  const [hrLeaveRows] = await db.query(
    `
    SELECT
      la.leave_id,
      la.employee_id,
      la.leave_type,
      la.total_days,
      la.duration_type,
      la.half_day_session,
      la.reason,
      la.status,
      la.review_remark,

      COALESCE(
        la.revert_status,
        'none'
      ) AS revert_status,

      la.revert_reason,

      DATE_FORMAT(
        la.revert_requested_at,
        '%Y-%m-%d %H:%i:%s'
      ) AS revert_requested_at,

      la.revert_reviewed_by,

      DATE_FORMAT(
        la.revert_reviewed_at,
        '%Y-%m-%d %H:%i:%s'
      ) AS revert_reviewed_at,

      la.revert_review_remark,

      COALESCE(
        la.escalated_for_approval,
        0
      ) AS escalated_for_approval,

      DATE_FORMAT(
        la.start_date,
        '%Y-%m-%d'
      ) AS start_date,

      DATE_FORMAT(
        la.end_date,
        '%Y-%m-%d'
      ) AS end_date,

      la.reviewed_by,

      DATE_FORMAT(
        la.reviewed_at,
        '%Y-%m-%d %H:%i:%s'
      ) AS reviewed_at,

      la.escalated_by,

      DATE_FORMAT(
        la.escalated_at,
        '%Y-%m-%d %H:%i:%s'
      ) AS escalated_at,

      DATE_FORMAT(
        la.applied_at,
        '%Y-%m-%d %H:%i:%s'
      ) AS applied_at,

      employee.employee_code,
      employee.full_name AS employee_name,
      employee.email AS employee_email,
      employee.designation,
      employee.department_id,

      department.department_name,
      role.role_name,

      reviewer.full_name AS reviewed_by_name,
      reviewer.email AS reviewed_by_email,

      escalator.full_name AS escalated_by_name,
      escalator.email AS escalated_by_email,

      revert_reviewer.full_name
        AS revert_reviewed_by_name,

      revert_reviewer.email
        AS revert_reviewed_by_email

    FROM leave_applications la

    INNER JOIN users employee
      ON employee.user_id = la.employee_id

    LEFT JOIN departments department
      ON department.department_id =
         employee.department_id

    LEFT JOIN roles role
      ON role.role_id = employee.role_id

    LEFT JOIN users reviewer
      ON reviewer.user_id = la.reviewed_by

    LEFT JOIN users escalator
      ON escalator.user_id = la.escalated_by

    LEFT JOIN users revert_reviewer
      ON revert_reviewer.user_id =
         la.revert_reviewed_by

    WHERE
      la.employee_id IN (${placeholders})

      AND LOWER(
        TRIM(la.status)
      ) IN (
        'pending',
        'approved',
        'rejected'
      )

    ORDER BY
      CASE
        WHEN LOWER(
          TRIM(la.status)
        ) = 'pending'
        THEN 1

        WHEN LOWER(
          TRIM(la.status)
        ) = 'approved'
        THEN 2

        WHEN LOWER(
          TRIM(la.status)
        ) = 'rejected'
        THEN 3

        ELSE 4
      END,

      la.applied_at DESC,
      la.leave_id DESC
    `,
    userIds
  );

  const [hrFieldVisitRows] = await db.query(
    `
    SELECT
      fv.visit_id,
      fv.employee_id,

      fv.visit_type,

      DATE_FORMAT(
        fv.visit_date,
        '%Y-%m-%d'
      ) AS visit_date,

      DATE_FORMAT(
        COALESCE(fv.end_date, fv.visit_date),
        '%Y-%m-%d'
      ) AS end_date,

      fv.duration_type,
      fv.half_day_session,
      fv.start_time,
      fv.end_time,

      fv.location,
      fv.comment,
      fv.status,

      fv.reviewed_by,
      fv.review_remark,

      DATE_FORMAT(
        fv.reviewed_at,
        '%Y-%m-%d %H:%i:%s'
      ) AS reviewed_at,

      employee.employee_code,
      employee.full_name AS employee_name,
      employee.email AS employee_email,
      employee.designation,
      employee.department_id,

      department.department_name,
      role.role_name,

      reviewer.full_name AS reviewed_by_name,
      reviewer.email AS reviewed_by_email

    FROM employee_field_visits fv

    INNER JOIN users employee
      ON employee.user_id = fv.employee_id

    LEFT JOIN departments department
      ON department.department_id =
         employee.department_id

    LEFT JOIN roles role
      ON role.role_id =
         employee.role_id

    LEFT JOIN users reviewer
      ON reviewer.user_id =
         fv.reviewed_by

    WHERE
      (
        fv.employee_id IN (${placeholders})
        OR EXISTS (
          SELECT 1
          FROM field_visit_members fvm
          WHERE fvm.${visitCol} = fv.visit_id
          AND fvm.${personCol} IN (${placeholders})
        )
      )

      AND LOWER(
        TRIM(fv.status)
      ) IN (
        'pending', 'approved', 'rejected', 'changes_requested'
      )

    ORDER BY
      CASE
        WHEN LOWER(
          TRIM(fv.status)
        ) = 'pending'
        THEN 1

        WHEN LOWER(
          TRIM(fv.status)
        ) = 'approved'
        THEN 2

        WHEN LOWER(
          TRIM(fv.status)
        ) = 'rejected'
        THEN 3

        ELSE 4
      END,

      fv.visit_date DESC,
      fv.visit_id DESC
    `,
    [...userIds, ...userIds]
  );

  return { hrLeaveRows, hrFieldVisitRows, visitCol, personCol };
};

const buildHrRequestLists = async (users, { hrLeaveRows, hrFieldVisitRows, visitCol, personCol }) => {
  const leaveApplications =
    hrLeaveRows.map((leave) => ({
      revert_status:
        leave.revert_status ||
        "none",

      revert_reason:
        leave.revert_reason ||
        null,

      revert_requested_at:
        leave.revert_requested_at ||
        null,

      revert_reviewed_by:
        leave.revert_reviewed_by ||
        null,

      revert_reviewed_by_name:
        leave.revert_reviewed_by_name ||
        null,

      revert_reviewed_by_email:
        leave.revert_reviewed_by_email ||
        null,

      revert_reviewed_at:
        leave.revert_reviewed_at ||
        null,

      revert_review_remark:
        leave.revert_review_remark ||
        null,

      leave_id:
        leave.leave_id,

      employee_id:
        leave.employee_id,

      employee_code:
        leave.employee_code,

      employee_name:
        leave.employee_name,

      employee_email:
        leave.employee_email,

      designation:
        leave.designation,

      department_id:
        leave.department_id,

      department_name:
        leave.department_name,

      role_name:
        leave.role_name,

      leave_type:
        getLeaveLabel(
          leave.leave_type
        ),

      leave_code:
        leave.leave_type,

      start_date:
        leave.start_date,

      end_date:
        leave.end_date,

      applied_at: leave.applied_at || null,

      total_days:
        leave.total_days,

      duration_type:
        leave.duration_type,

      half_day_session:
        leave.half_day_session,

      reason:
        leave.reason,

      display_status:
        getHrLeaveDisplayStatus(
          leave
        ),

      status:
        leave.status,

      escalated_for_approval:
        Number(
          leave.escalated_for_approval ||
            0
        ),

      escalated_by_name:
        leave.escalated_by_name ||
        null,

      escalated_at:
        leave.escalated_at ||
        null,

      reviewed_by_name:
        leave.reviewed_by_name ||
        null,

      reviewed_at:
        leave.reviewed_at ||
        null,

      review_remark:
        leave.review_remark ||
        null,
    }));

  // Group visits: return the same visit once per participant for HR visibility.
  const hrVisitIds = [...new Set(hrFieldVisitRows.map(v => Number(v.visit_id)).filter(Boolean))];
  let hrVisitMembers = [];
  if (hrVisitIds.length) {
    if (visitCol && personCol) {
      const placeholders = hrVisitIds.map(() => '?').join(',');
      [hrVisitMembers] = await db.query(`SELECT ${visitCol} visit_id, ${personCol} employee_id FROM field_visit_members WHERE ${visitCol} IN (${placeholders})`,hrVisitIds);
    }
  }
  const hrMemberMap = new Map();
  hrVisitMembers.forEach(m=>{
    const id=Number(m.visit_id);
    if (!hrMemberMap.has(id)) hrMemberMap.set(id, new Set());
    if (Number(m.employee_id) > 0) hrMemberMap.get(id).add(Number(m.employee_id));
  });

  const hrFieldVisitsOriginal =
    hrFieldVisitRows.map(
      (visit) => ({
        visit_id:
          visit.visit_id,
        participant_ids: [...new Set([Number(visit.employee_id), ...(hrMemberMap.get(Number(visit.visit_id)) || [])])],

        employee_id:
          visit.employee_id,

        employee_name:
          visit.employee_name,

        employee_code:
          visit.employee_code,

        employee_email:
          visit.employee_email,

        designation:
          visit.designation,

        department_id:
          visit.department_id,

        department_name:
          visit.department_name,

        role_name:
          visit.role_name,

        visit_type:
          visit.visit_type,

        visit_date:
          visit.visit_date,

        end_date:
          visit.end_date,

        duration_type:
          visit.duration_type,

        half_day_session:
          visit.half_day_session,

        start_time:
          visit.start_time,

        end_time:
          visit.end_time,

        location:
          visit.location,

        status:
          visit.status,

        reviewed_by:
          visit.reviewed_by,

        reviewed_by_name:
          visit.reviewed_by_name ||
          null,

        reviewed_by_email:
          visit.reviewed_by_email ||
          null,

        reviewed_at:
          visit.reviewed_at ||
          null,

        comment:
          visit.comment ||
          null,

        review_remark:
          visit.review_remark ||
          null,
      })
    );

  const hrUserMap = new Map(users.map(u => [Number(u.user_id),u]));
  const hrFieldVisits = hrFieldVisitsOriginal.flatMap(visit =>
    visit.participant_ids.map(employeeId => {
      const participant=hrUserMap.get(Number(employeeId));
      if (!participant) return null;
      return { ...visit, employee_id:employeeId, employee_name:participant.full_name,
        employee_code:participant.employee_code,employee_email:participant.email,
        designation:participant.designation,department_id:participant.department_id,
        department_name:participant.department_name,role_name:participant.role_name,
        submitted_by_name:visit.employee_name,
        submitted_by_id: visit.employee_id,
        participant_names: visit.participant_ids.map(id => hrUserMap.get(Number(id))?.full_name).filter(Boolean) };
    }).filter(Boolean)
  );

  const fieldVisitSummary = {
    total:
      hrFieldVisits.length,

    pending:
      hrFieldVisits.filter(
        (item) =>
          String(item.status)
            .toLowerCase() ===
          "pending"
      ).length,

    approved:
      hrFieldVisits.filter(
        (item) =>
          String(item.status)
            .toLowerCase() ===
          "approved"
      ).length,

    rejected:
      hrFieldVisits.filter(
        (item) =>
          String(item.status)
            .toLowerCase() ===
          "rejected"
      ).length,

    employees:
      new Set(
        hrFieldVisits
          .map(
            (item) =>
              Number(
                item.employee_id
              )
          )
          .filter(Boolean)
      ).size,

    locations:
      new Set(
        hrFieldVisits
          .map(
            (item) =>
              String(
                item.location || ""
              ).trim()
          )
          .filter(Boolean)
      ).size,
  };

  const leaveApplicationSummary = {
    total:
      leaveApplications.length,

    pending:
      leaveApplications.filter(
        (item) =>
          item.display_status ===
          "Pending"
      ).length,

    escalated:
      leaveApplications.filter(
        (item) =>
          item.display_status ===
          "Escalated"
      ).length,

    approved:
      leaveApplications.filter(
        (item) =>
          item.display_status ===
          "Approved"
      ).length,

    rejected:
      leaveApplications.filter(
        (item) =>
          item.display_status ===
          "Rejected"
      ).length,
  };

  return {
    leave_applications: leaveApplications,
    leave_application_summary: leaveApplicationSummary,
    field_visits: hrFieldVisits,
    field_visit_summary: fieldVisitSummary,
  };
};

  return { loadHrRequestRows, buildHrRequestLists };
}

module.exports = { createHrRequestService };
