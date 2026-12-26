const HOLIDAY_YEAR = 2026;

/*
2026 Holiday Leave Policy:
Employees can choose Holiday Leave
from the available festival holidays.
*/
const MAX_FESTIVAL_LEAVES = 4;

const HOLIDAYS_2027 = [
  { date: "2027-01-01", name: "New Year's Day", type: "optional" },
  { date: "2027-01-26", name: "Republic Day", type: "fixed" },
  { date: "2027-05-01", name: "Maharashtra Day", type: "fixed" },
  { date: "2027-08-15", name: "Independence Day", type: "fixed" },
  { date: "2027-08-15", name: "Parsi New Year", type: "optional" },
  { date: "2027-08-25", name: "Krishna Janmashtami", type: "optional" },
  { date: "2027-08-28", name: "Paryushana Parvarambha", type: "optional" },
  { date: "2027-09-04", name: "Ganesh Chaturthi", type: "optional" },
  { date: "2027-09-04", name: "Samvatsari Parva", type: "optional" },
  { date: "2027-09-14", name: "Anant Chaturdashi / Ganesh Visarjan", type: "optional" },
  { date: "2027-09-30", name: "Sharad Navratri", type: "optional" },
  { date: "2027-10-02", name: "Mahatma Gandhi Jayanti", type: "fixed" },
  { date: "2027-10-09", name: "Dussehra / Vijayadashami", type: "optional" },
  { date: "2027-10-14", name: "Sharad Purnima", type: "optional" },
  { date: "2027-10-18", name: "Karva Chauth", type: "optional" },
  { date: "2027-10-27", name: "Dhanteras", type: "optional" },
  { date: "2027-10-29", name: "Diwali / Deepavali", type: "optional" },
  { date: "2027-10-30", name: "Gujarati New Year", type: "optional" },
  { date: "2027-10-31", name: "Bhai Dooj", type: "optional" },
  { date: "2027-11-04", name: "Chhath Puja", type: "optional" },
  { date: "2027-12-25", name: "Christmas Day", type: "optional" },
];

// One selectable day per date; fixed holidays take precedence over optional ones.
const groupHolidaysByDate = (holidays) => {
  const byDate = new Map();
  for (const holiday of holidays) {
    const existing = byDate.get(holiday.date);
    byDate.set(holiday.date, existing ? {
      ...existing,
      name: `${existing.name} / ${holiday.name}`,
      type: existing.type === "fixed" || holiday.type === "fixed" ? "fixed" : "optional",
    } : { ...holiday });
  }
  return [...byDate.values()];
};

const HOLIDAYS = [
  /* =========================
     FIXED COMPANY HOLIDAYS
  ========================= */

  {
    date: "2026-01-26",
    name: "Republic Day",
    type: "fixed",
  },

  {
    date: "2026-05-01",
    name: "Maharashtra Day",
    type: "fixed",
  },

  {
    date: "2026-08-15",
    name: "Independence Day",
    type: "fixed",
  },

  {
    date: "2026-10-02",
    name: "Mahatma Gandhi Jayanti",
    type: "fixed",
  },


  /* =========================
     FESTIVAL HOLIDAY OPTIONS
  ========================= */

  {
    date: "2026-03-03",
    name: "Holi",
    type: "optional",
  },

  {
    date: "2026-03-19",
    name: "Gudhi Padwa",
    type: "optional",
  },

  {
    date: "2026-03-21",
    name: "Ramzan Eid",
    type: "optional",
  },

  {
    date: "2026-09-14",
    name: "Ganesh Chaturthi",
    type: "optional",
  },

  {
    date: "2026-11-08",
    name: "Diwali - Laxmi Pujan",
    type: "optional",
  },

  {
    date: "2026-11-10",
    name: "Gujarati New Year",
    type: "optional",
  },

  {
    date: "2026-12-25",
    name: "Christmas",
    type: "optional",
  },

  ...HOLIDAYS_2027,
];

const OPTIONAL_HOLIDAYS =
  HOLIDAYS.filter(
    (holiday) =>
      holiday.type ===
      "optional"
  );

const findOptionalHolidayByDate =
  (date) =>
    OPTIONAL_HOLIDAYS.find(
      (holiday) =>
        holiday.date === date
    ) || null;

/*
2027 onward annual allowance is 4.
The approved 2027 company holiday calendar is defined above.
*/
const getMaxFestivalLeavesForYear =
  (year) => {
    const numericYear =
      Number(year);

    if (
  numericYear === 2026
) {
  return 4;
}

    if (
      numericYear >= 2027
    ) {
      return 4;
    }

    return 0;
  };

module.exports = {
  HOLIDAYS_2027,
  groupHolidaysByDate,
  HOLIDAY_YEAR,
  MAX_FESTIVAL_LEAVES,
  HOLIDAYS,
  OPTIONAL_HOLIDAYS,
  findOptionalHolidayByDate,
  getMaxFestivalLeavesForYear,
};