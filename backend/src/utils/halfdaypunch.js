// Missing attendance is a review flag, not a change in leave or payroll status.
const halfDayPunchWarning = ({
  leave, checkIn, checkOut, date, today, biometricLastDate, isNonWorkingDay,
}) => {
  // Do not flag future/current dates or dates whose biometric import is not available yet.
  if (!leave || leave.duration_type !== "half_day" || isNonWorkingDay ||
      !date || !today || date >= today || !biometricLastDate || date > biometricLastDate) return null;
  if (checkIn && checkIn !== "-") return null;
  const session = String(leave.half_day_session || "").trim().toLowerCase();
  const workingHalf = session === "first_half" ? "Second Half" :
    session === "second_half" ? "First Half" : "";
  if (!workingHalf) return null;
  const message = checkOut && checkOut !== "-" ? "No punch-in found" : "No punch data found";
  return `${message} – ${workingHalf}`;
};

module.exports = { halfDayPunchWarning };
