export const HOLIDAY_YEAR =
  2026;

export const MAX_OPTIONAL_HOLIDAYS =
  1;

export const HOLIDAYS_2027 = [
  { date: "2027-01-01", name: "New Year's Day", type: "optional" },
  { date: "2027-01-15", name: "Makar Sankranti", type: "optional" },
  { date: "2027-01-26", name: "Republic Day", type: "fixed" },
  { date: "2027-02-19", name: "Chhatrapati Shivaji Maharaj Jayanti", type: "optional" },
  { date: "2027-03-06", name: "Maha Shivaratri", type: "optional" },
  { date: "2027-03-10", name: "Ramzan Eid", type: "optional" },
  { date: "2027-03-22", name: "Holi", type: "optional" },
  { date: "2027-03-26", name: "Good Friday", type: "optional" },
  { date: "2027-04-07", name: "Gudi Padwa", type: "optional" },
  { date: "2027-05-01", name: "Maharashtra Day", type: "fixed" },
  { date: "2027-05-17", name: "Bakri Eid", type: "optional" },
  { date: "2027-06-16", name: "Muharram", type: "optional" },
  { date: "2027-08-15", name: "Independence Day", type: "fixed" },
  { date: "2027-08-15", name: "Parsi New Year", type: "optional" },
  { date: "2027-08-17", name: "Raksha Bandhan", type: "optional" },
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

export const HOLIDAYS = [
  {
    date: "2026-01-26",
    name: "Republic Day",
    type: "fixed",
  },

  {
    date: "2026-05-01",
    name:
      "Maharashtra Day / Buddha Pournima",
    type: "fixed",
  },

  {
    date: "2026-08-15",
    name:
      "Independence Day / Parsi New Year",
    type: "fixed",
  },

  {
    date: "2026-10-02",
    name:
      "Gandhi Jayanti",
    type: "fixed",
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