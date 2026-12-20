// The last three months the AI learned from, next to this month. Display only: it reads
// payments that are already in the simulated history and adds nothing.

import { addDays, addMonths, monthOf, ordinal, type YearMonth } from "../sim/dates";
import type { SimView } from "../sim";
import { inr, shortDate } from "../format";
import { aiRan, detectorMark, forecastMark, MODELS, type AiMark } from "./explain";
import { incomeProfile } from "./forecastIncome";
import { cycleStarts, isDiscretionary, PACE } from "./spendingPace";
import { median } from "./stats";

export type PastRow = { what: string; cells: string[]; learned: string | null; mark: AiMark | null };
export type PastMonths = { months: YearMonth[]; rows: PastRow[]; /** payments in the three past months */ payments: number };

export function pastMonths(view: SimView, demoMonth: YearMonth): PastMonths {
  const months = [-3, -2, -1, 0].map((n) => addMonths(demoMonth, n));
  const txs = view.transactions; // never later than the simulated day
  const before = txs.filter((t) => monthOf(t.date) < demoMonth);
  const ai = aiRan(view.run);
  const row = (what: string, cell: (ym: YearMonth) => string | null, learned: string | null, mark: AiMark | null): PastRow => ({
    what,
    cells: months.map((ym) => cell(ym) ?? (ym === demoMonth ? "Not yet" : "None")),
    learned: ai ? learned : null,
    mark: ai ? mark : null,
  });
  const entry = (ym: YearMonth, match: (t: (typeof txs)[number]) => boolean) => {
    const t = txs.find((x) => monthOf(x.date) === ym && x.status === "success" && match(x));
    return t ? `${inr(t.amount)} on ${shortDate(t.date)}` : null;
  };

  const profile = before.length ? incomeProfile(before, before.at(-1)!.date) : null;
  const payDay = profile?.kind === "salary" ? profile.payDay : undefined;
  const rent = view.safedebit?.detected.find((c) => c.kind === "rent");
  const rentPayee = view.run.spec.handPaid[0]?.payee;

  // spending in the first days after each salary, the way the pattern model compares it
  const days = PACE.minDay;
  const starts = cycleStarts(txs, view.simDate);
  const early = (start: string) => txs.filter((t) => isDiscretionary(t) && t.date >= start && t.date <= addDays(start, days - 1)).reduce((s, t) => s + t.amount, 0);
  const past = starts.filter((d) => monthOf(d) < demoMonth).slice(-PACE.maxCycles);
  const usual = past.length >= PACE.minCycles ? Math.round(median(past.map(early))) : null;

  return {
    months,
    payments: before.filter((t) => months.includes(monthOf(t.date))).length,
    rows: [
      row("Salary", (ym) => entry(ym, (t) => t.category === "salary" && t.direction === "credit"), payDay ? `Salary usually lands on the ${ordinal(payDay)}` : null, forecastMark(view)),
      ...(rentPayee ? [row(`Paid by hand to ${rentPayee}`, (ym) => entry(ym, (t) => t.counterparty === rentPayee && t.direction === "debit"), rent ? `This is her rent: ${rent.reason.charAt(0).toLowerCase()}${rent.reason.slice(1)}` : null, rent ? detectorMark(rent) : null)] : []),
      row(
        `Shopping, food and travel in the first ${days} days after salary`,
        (ym) => {
          const start = starts.find((d) => monthOf(d) === ym);
          return start ? inr(early(start)) : null;
        },
        usual === null ? null : `Her normal is about ${inr(usual)}`,
        usual === null ? null : { label: "learned her normal", model: MODELS.pace, confidence: null, signals: [`The middle value of her last ${past.length} income cycles`, `It speaks up only above ${PACE.minRatio} times her normal`] },
      ),
    ],
  };
}
