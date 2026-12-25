// Only a saved review can identify who actually approved/rejected a leave.
export function leaveReviewerDisplay(leave) {
  const status = String(leave?.status || "").trim().toLowerCase();
  if (status === "pending" || !status) {
    return { name: leave?.admin_name ? `Assigned: ${leave.admin_name}` : "Pending review", role: null, email: null };
  }
  return { name: leave.reviewed_by_name || "Reviewer not recorded", role: leave.reviewed_by_role || null, email: leave.reviewed_by_email || null };
}
