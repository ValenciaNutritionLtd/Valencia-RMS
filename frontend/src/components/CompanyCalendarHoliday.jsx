import { HOLIDAYS_2027 } from "../data/holidays";
import "./CompanyCalendarHoliday.css";
import { getIndiaHolidayDate, isHolidayYearOpen } from "../utils/festivalApplication";

const holidaysOn = (date, today = getIndiaHolidayDate()) => {
  return isHolidayYearOpen(Number(String(date).slice(0, 4)), today)
    ? HOLIDAYS_2027.filter((holiday) => holiday.date === date)
    : [];
};
const isWeeklyOff = (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;

export function CompanyHolidayLabel({ date, today }) {
  const holidays = holidaysOn(date, today);
  if (!holidays.length) return null;
  const fixed = holidays.some((holiday) => holiday.type === "fixed");
  const name = holidays.map((holiday) => holiday.name).join(" / ");
  return (
    <span className={`company-calendar-holiday-label ${fixed ? "fixed" : "optional"}`} title={name}>
      {name}
    </span>
  );
}

export function CompanyHolidayDetails({ date, today }) {
  const holidays = holidaysOn(date, today);
  if (!holidays.length) return null;
  const fixed = holidays.some((holiday) => holiday.type === "fixed");
  return (
    <section className="company-calendar-holiday-details">
      {holidays.map((holiday) => (
        <div key={holiday.name}>
          <strong>{holiday.name}</strong>
          <small>{holiday.type === "fixed" ? "Fixed company holiday" : isWeeklyOff(date) ? "Weekly off" : fixed ? "Already a fixed holiday" : "Optional festival holiday"}</small>
        </div>
      ))}
    </section>
  );
}

export function hasCompanyHoliday(date, today) {
  return holidaysOn(date, today).length > 0;
}
