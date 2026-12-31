// Employee self-service: Sick/Unpaid Sick half days are for today's IST date only.
export const isTodayOnlyHalfDay = (leaveType) =>
  leaveType === "sick" || leaveType === "unpaid_sick";

export const canSelectHalfDay = (leaveType) =>
  Boolean(leaveType) && leaveType !== "mandatory" && leaveType !== "festival";

export function changeLeaveDuration(previous, leaveType, durationType, today) {
  const halfDay = durationType === "half_day";
  if (halfDay && !canSelectHalfDay(leaveType)) return previous;
  const startDate = halfDay && isTodayOnlyHalfDay(leaveType)
    ? today : previous.start_date;
  return {
    ...previous,
    duration_type: durationType,
    start_date: startDate,
    end_date: halfDay ? startDate : previous.end_date,
    half_day_session: halfDay ? previous.half_day_session || "first_half" : "first_half",
  };
}
