// Spending bumps around major festivals (approximate dates, illustrative).
const FESTIVALS: Record<string, string> = {
  "2025-01-14": "Makar Sankranti",
  "2025-03-14": "Holi",
  "2025-03-30": "Ugadi",
  "2025-03-31": "Eid al-Fitr",
  "2025-08-15": "Independence Day",
  "2025-08-27": "Ganesh Chaturthi",
  "2025-10-02": "Dussehra",
  "2025-10-20": "Diwali",
  "2025-12-25": "Christmas",
  "2026-01-14": "Makar Sankranti",
  "2026-03-04": "Holi",
  "2026-03-19": "Ugadi",
  "2026-03-20": "Eid al-Fitr",
  "2026-08-15": "Independence Day",
  "2026-09-14": "Ganesh Chaturthi",
  "2026-10-20": "Dussehra",
  "2026-11-08": "Diwali",
  "2026-12-25": "Christmas",
  "2027-01-14": "Makar Sankranti",
  "2027-03-10": "Eid al-Fitr",
  "2027-03-22": "Holi",
  "2027-04-07": "Ugadi",
  "2027-08-15": "Independence Day",
  "2027-09-04": "Ganesh Chaturthi",
  "2027-10-09": "Dussehra",
  "2027-10-29": "Diwali",
  "2027-12-25": "Christmas",
};

export function festivalOn(iso: string): string | undefined {
  return FESTIVALS[iso];
}
