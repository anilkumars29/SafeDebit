// The 12 one-click demo scenarios (the hero story first, then the 11 single-topic ones). Each builds a WorldSpec for a given demo
// month (the current calendar month in the live demo; any month in tests).

import { addDays, addMonths, dateIn, firstDay, lastDay, nextWeekday, prevWeekday, type ISODate, type YearMonth } from "./dates";
import {
  MANDATE_PRIORITY,
  type Anchor,
  type HandPaidCommitment,
  type Mandate,
  type MandateType,
  type OneOff,
  type PendingRefund,
  type Persona,
  type SimEventRecord,
  type SpendProfile,
  type WorldSpec,
} from "./types";

export const SCENARIO_IDS = [
  "hero_demo",
  "normal_month",
  "runs_out_early",
  "salary_late",
  "dues_cluster",
  "big_bill",
  "hand_paid_rent",
  "refund_pending",
  "irregular_income",
  "new_autopay_check",
  "bridge_repaid",
  "bridge_not_allowed",
] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export type ExpectedOutcome = {
  summary: string;
  /** initial attempts that must FAIL in the demo month */
  failures: { type: MandateType; day: number }[];
  /** initial attempts that must SUCCEED in the demo month */
  successes?: { type: MandateType; day: number }[];
  /** true = no mandate attempt fails anywhere in the demo month */
  noFailures?: boolean;
};

export type ScenarioDef = {
  id: ScenarioId;
  n: number;
  title: string;
  story: string;
  personaName: string;
  personaLine: string;
  keyDates: { day: number; label: string }[];
  expected: ExpectedOutcome;
  /** day of the demo month the user switches SafeDebit on (default 1) */
  optInDay?: number;
  /** what we expect with SafeDebit ON (rule forecaster) */
  expectedOn: string;
  build: (demoMonth: YearMonth) => WorldSpec;
  /** the one-story demo: highlighted on the panel, with numbered story moments */
  hero?: boolean;
};

// ---------------------------------------------------------------------------
// builders
// ---------------------------------------------------------------------------

const MIX_CITY: SpendProfile = { mix: { groceries: 3, food: 3, travel: 2, shopping: 1.5, transfer: 0.6 } };
const MIX_FRUGAL: SpendProfile = { mix: { groceries: 4, food: 1.5, travel: 2, shopping: 0.8, transfer: 0.8 } };
const MIX_GIG: SpendProfile = { mix: { groceries: 3, food: 2, travel: 4, shopping: 0.6, transfer: 0.8 } };

function mandate(
  id: string,
  type: MandateType,
  payee: string,
  amount: number | [typical: number, min: number, max: number],
  dueDay: number,
  method: Mandate["method"] = "upi_autopay",
  extra: Partial<Mandate> = {},
): Mandate {
  return {
    id,
    type,
    payee,
    amount: typeof amount === "number" ? { kind: "fixed", value: amount } : { kind: "variable", typical: amount[0], min: amount[1], max: amount[2] },
    frequency: "monthly",
    dueDay,
    priority: MANDATE_PRIORITY[type],
    method,
    ...extra,
  };
}

function handPaid(id: string, kind: HandPaidCommitment["kind"], payee: string, amount: number, dayFrom: number, dayTo: number, fixedDays?: Record<string, number>): HandPaidCommitment {
  const vpa = `${payee.toLowerCase().replace(/[^a-z]+/g, ".").replace(/\.$/, "")}@oksbi`;
  return { id, kind, payee, vpa, amount, dayFrom, dayTo, fixedDays };
}

type Parts = {
  mandates: Mandate[];
  handPaid?: HandPaidCommitment[];
  spend?: SpendProfile;
  monthEnd: [number, number];
  anchors?: Anchor[];
  oneOffs?: OneOff[];
  refunds?: PendingRefund[];
  events?: SimEventRecord[];
  overrides?: Record<string, number>;
  historyMonths?: number;
  spillDays?: number;
};

function world(ym: YearMonth, persona: Persona, p: Parts): WorldSpec {
  return {
    seed: `${persona.id}@${ym}`,
    persona,
    mandates: p.mandates,
    handPaid: p.handPaid ?? [],
    spend: p.spend ?? MIX_CITY,
    monthEnd: p.monthEnd,
    start: firstDay(addMonths(ym, -(p.historyMonths ?? 6))),
    end: p.spillDays ? addDays(lastDay(ym), p.spillDays) : lastDay(ym),
    anchors: p.anchors ?? [],
    oneOffs: p.oneOffs ?? [],
    refunds: p.refunds ?? [],
    events: p.events ?? [],
    mandateAmountOverrides: p.overrides,
  };
}

/** day in the demo month (or a month offset from it); day 0 = last day */
const at = (ym: YearMonth, day: number, monthOffset = 0): ISODate => dateIn(addMonths(ym, monthOffset), day);
const hard = (date: ISODate, balance: number): Anchor => ({ date, balance, hard: true });
const buy = (date: ISODate, amount: number, counterparty: string, category: OneOff["category"], channel: OneOff["channel"] = "upi_merchant", note?: string): OneOff => ({
  date,
  amount,
  direction: "debit",
  category,
  counterparty,
  channel,
  note,
});

// ---------------------------------------------------------------------------
// the scenarios
// ---------------------------------------------------------------------------

export const SCENARIOS: ScenarioDef[] = [
  {
    // Only Priya's inputs are set here (income, dues, purchases, one repayment from a friend).
    // Every alert, offer and payment in the story is the engine's and the AI's own reaction.
    id: "hero_demo",
    hero: true,
    expectedOn: "Nothing fails: a small bridge covers the late salary and is repaid on the 7th, rent goes through, SIP and insurance are paid from the reserve.",
    n: 12,
    title: "Priya: the full story",
    story: "Late salary, rent by hand, a phone on EMI and a shopping weekend: every SafeDebit feature in one month.",
    personaName: "Priya",
    personaLine: "Software tester, Bengaluru · ₹45,000 salary",
    keyDates: [
      { day: 1, label: "Salary missing (usually ₹45,000)" },
      { day: 5, label: "EMI ₹8,500" },
      { day: 6, label: "Rent ₹12,000 (UPI to landlord)" },
      { day: 7, label: "Salary ₹45,000 (late)" },
      { day: 9, label: "Phone EMI request ₹8,900/month" },
      { day: 15, label: "SIP ₹3,000" },
      { day: 20, label: "Insurance ₹2,400" },
    ],
    expected: {
      summary: "EMI bounces on the 5th, rent fails on the 6th, then SIP (15th) and insurance (20th) bounce too.",
      failures: [
        { type: "EMI", day: 5 },
        { type: "SIP", day: 15 },
        { type: "insurance", day: 20 },
      ],
    },
    build: (ym) => {
      const sat = nextWeekday(at(ym, 7), 6); // the first weekend after the late salary: 7th-13th
      const sun = addDays(sat, 1);
      return world(
        ym,
        {
          id: "priya-story",
          name: "Priya",
          city: "Bengaluru",
          language: "kn",
          occupation: "Software tester",
          income: { kind: "salary", amount: 45000, payDay: 1, employer: "Nimbus Softech Pvt Ltd", moved: { [ym]: 7 } },
          openingBalance: 8000,
        },
        {
          mandates: [
            mandate("story-emi", "EMI", "Sahyog Finance: Personal Loan", 8500, 5, "enach"),
            mandate("story-power", "utility", "BESCOM Electricity", [1500, 1200, 1900], 11),
            mandate("story-sip", "SIP", "Arka Mutual Fund: Flexi Cap SIP", 3000, 15),
            mandate("story-ins", "insurance", "Suraksha Health Insurance", 2400, 20),
            mandate("story-ott", "subscription", "Netflix", 199, 24),
          ],
          handPaid: [handPaid("story-rent", "rent", "Lakshmamma K", 12000, 3, 6, { [ym]: 6 })],
          monthEnd: [6000, 9000],
          oneOffs: [
            { date: at(ym, 6), amount: 10400, direction: "credit", category: "transfer", counterparty: "Sneha R", channel: "upi_person", note: "Repaid her share of a trip" },
            buy(sat, 7800, "Myntra", "shopping", "card", "Weekend sale"),
            buy(sun, 2650, "Toit Brewpub", "food", "upi_merchant", "Dinner with friends"),
            buy(sun, 24990, "Croma", "shopping", "card", "Smart TV, weekend sale"),
          ],
          events: [
            {
              date: at(ym, 9),
              type: "new_mandate_requested",
              payload: { payee: "PhoneKart: Smartphone EMI", type: "EMI", amount: 8900, frequency: "monthly", dueDay: 9, tenureMonths: 9, method: "upi_autopay" },
            },
          ],
          anchors: [hard(at(ym, 0, -1), 6000), hard(at(ym, 4), 1600), hard(at(ym, 15), 1900), hard(at(ym, 20), 1300)],
        },
      );
    },
  },
  {
    id: "normal_month",
    expectedOn: "No failures; dues paid from the reserve.",
    n: 1,
    title: "A normal month",
    story: "Salary on the 1st, rent by hand, EMI, SIP and power bill all clear comfortably.",
    personaName: "Priya",
    personaLine: "Software tester, Bengaluru · ₹45,000 salary",
    keyDates: [
      { day: 1, label: "Salary ₹45,000" },
      { day: 3, label: "Rent ₹12,000 (UPI to landlord)" },
      { day: 10, label: "EMI ₹6,500" },
      { day: 15, label: "SIP ₹3,000" },
      { day: 18, label: "Electricity ~₹1,800" },
    ],
    expected: { summary: "Nothing fails.", failures: [], noFailures: true },
    build: (ym) =>
      world(
        ym,
        {
          id: "priya",
          name: "Priya",
          city: "Bengaluru",
          language: "kn",
          occupation: "Software tester",
          income: { kind: "salary", amount: 45000, payDay: 1, employer: "Nimbus Softech Pvt Ltd" },
          openingBalance: 8000,
        },
        {
          mandates: [
            mandate("priya-emi", "EMI", "Sahyog Finance: Personal Loan", 6500, 10, "enach"),
            mandate("priya-sip", "SIP", "Arka Mutual Fund: Flexi Cap SIP", 3000, 15),
            mandate("priya-power", "utility", "BESCOM Electricity", [1800, 1500, 2200], 18),
            mandate("priya-ott", "subscription", "Netflix", 199, 22),
          ],
          handPaid: [handPaid("priya-rent", "rent", "Lakshmamma K", 12000, 3, 3)],
          monthEnd: [6000, 9000],
        },
      ),
  },
  {
    id: "runs_out_early",
    expectedOn: "Reserve set aside on payday protects the EMI; some spending is held back.",
    n: 2,
    title: "Runs out early",
    story: "A shopping spree and a weekend trip burn ₹25,000 by mid-month; the EMI on the 20th bounces.",
    personaName: "Ravi",
    personaLine: "Sales executive, Hyderabad · ₹38,000 salary",
    keyDates: [
      { day: 1, label: "Salary ₹38,000" },
      { day: 5, label: "Myntra ₹8,400" },
      { day: 7, label: "Amazon ₹6,200" },
      { day: 20, label: "EMI ₹7,200" },
      { day: 25, label: "SIP ₹2,500" },
      { day: 28, label: "Insurance ₹1,900" },
    ],
    expected: { summary: "EMI fails on the 20th.", failures: [{ type: "EMI", day: 20 }] },
    build: (ym) => {
      const sat = nextWeekday(at(ym, 8), 6);
      const sun = addDays(sat, 1);
      return world(
        ym,
        {
          id: "ravi",
          name: "Ravi",
          city: "Hyderabad",
          language: "hi",
          occupation: "Sales executive",
          income: { kind: "salary", amount: 38000, payDay: 1, employer: "Deccan Distributors Ltd" },
          openingBalance: 5000,
        },
        {
          mandates: [
            mandate("ravi-emi", "EMI", "Sunrise Auto Loans: Bike EMI", 7200, 20, "enach"),
            mandate("ravi-sip", "SIP", "Arka Mutual Fund: Index SIP", 2500, 25),
            mandate("ravi-ins", "insurance", "Suraksha Life: Term Plan (monthly)", 1900, 28),
          ],
          monthEnd: [3000, 6000],
          oneOffs: [
            buy(at(ym, 5), 8400, "Myntra", "shopping", "card", "End-of-season sale"),
            buy(at(ym, 7), 6200, "Amazon", "shopping", "card", "Headphones + smartwatch"),
            buy(sat, 2700, "redBus", "travel", "upi_merchant", "Weekend trip: bus tickets"),
            buy(sat, 5800, "Coorg Hills Homestay", "travel", "upi_merchant", "Weekend trip: stay"),
            buy(sun, 1900, "Coorg Coffee Estate Cafe", "food", "upi_merchant", "Weekend trip: food"),
          ],
          anchors: [hard(at(ym, 20), 3800)],
        },
      );
    },
  },
  {
    id: "salary_late",
    expectedOn: "Short reserve before the late salary; a bridge pays the EMI and is repaid from the salary on the 7th.",
    n: 3,
    title: "Salary is late",
    story: "Salary usually lands on the 1st but arrives on the 7th this month; the EMI on the 5th bounces.",
    personaName: "Meena",
    personaLine: "Staff nurse, Bengaluru · ₹42,000 salary",
    keyDates: [
      { day: 4, label: "Balance ~₹2,100" },
      { day: 5, label: "EMI ₹8,000" },
      { day: 7, label: "Salary ₹42,000 (late)" },
      { day: 8, label: "EMI retry" },
    ],
    expected: { summary: "EMI fails on the 5th (retry clears on the 8th after salary).", failures: [{ type: "EMI", day: 5 }] },
    build: (ym) =>
      world(
        ym,
        {
          id: "meena",
          name: "Meena",
          city: "Bengaluru",
          language: "kn",
          occupation: "Staff nurse",
          income: { kind: "salary", amount: 42000, payDay: 1, employer: "Sparsh Care Hospital", moved: { [ym]: 7 } },
          openingBalance: 6000,
        },
        {
          mandates: [
            mandate("meena-emi", "EMI", "Sahyog Finance: Personal Loan", 8000, 5, "enach"),
            mandate("meena-sip", "SIP", "Arka Mutual Fund: Flexi Cap SIP", 2000, 10),
            mandate("meena-power", "utility", "BESCOM Electricity", [1400, 1100, 1800], 16),
            mandate("meena-music", "subscription", "Spotify Premium", 119, 21),
          ],
          monthEnd: [4000, 7000],
          anchors: [hard(at(ym, 0, -1), 3000), hard(at(ym, 4), 2100)],
        },
      ),
  },
  {
    id: "dues_cluster",
    expectedOn: "Reserve covers all three dues.",
    n: 4,
    title: "Dues cluster together",
    story: "EMI, insurance and SIP fall on three consecutive days with only ₹11,000 in the bank.",
    personaName: "Arjun",
    personaLine: "Graphic designer, Bengaluru · ₹52,000 salary",
    keyDates: [
      { day: 21, label: "Balance ~₹11,000" },
      { day: 22, label: "EMI ₹9,000" },
      { day: 23, label: "Insurance ₹2,400" },
      { day: 24, label: "SIP ₹5,000" },
    ],
    expected: {
      summary: "EMI clears on the 22nd; insurance (23rd) and SIP (24th) fail.",
      failures: [
        { type: "insurance", day: 23 },
        { type: "SIP", day: 24 },
      ],
      successes: [{ type: "EMI", day: 22 }],
    },
    build: (ym) =>
      world(
        ym,
        {
          id: "arjun",
          name: "Arjun",
          city: "Bengaluru",
          language: "en",
          occupation: "Graphic designer",
          income: { kind: "salary", amount: 52000, payDay: 1, employer: "Pixelwala Studio LLP" },
          openingBalance: 9000,
        },
        {
          mandates: [
            mandate("arjun-ott", "subscription", "Netflix", 299, 5),
            mandate("arjun-power", "utility", "BESCOM Electricity", [1600, 1200, 2100], 12),
            mandate("arjun-emi", "EMI", "Sunrise Auto Loans: Car EMI", 9000, 22, "enach"),
            mandate("arjun-ins", "insurance", "Suraksha Health Insurance", 2400, 23),
            mandate("arjun-sip", "SIP", "Arka Mutual Fund: Small Cap SIP", 5000, 24),
          ],
          handPaid: [handPaid("arjun-rent", "rent", "Prakash Hegde", 14000, 3, 5)],
          monthEnd: [6000, 9000],
          anchors: [hard(at(ym, 21), 11000)],
        },
      ),
  },
  {
    id: "big_bill",
    expectedOn: "Reserve covers the premium and the bill spike.",
    n: 5,
    title: "A big yearly bill",
    story: "The yearly term-insurance premium of ₹14,500 comes due, the same month the power bill spikes to ₹4,200.",
    personaName: "Kavya",
    personaLine: "School teacher, Mysuru · ₹48,000 salary",
    keyDates: [
      { day: 8, label: "Electricity ₹4,200 (usual ~₹1,600)" },
      { day: 12, label: "Yearly premium ₹14,500" },
    ],
    expected: {
      summary: "The yearly premium fails on the 12th.",
      failures: [{ type: "insurance", day: 12 }],
      successes: [{ type: "utility", day: 8 }],
    },
    build: (ym) =>
      world(
        ym,
        {
          id: "kavya",
          name: "Kavya",
          city: "Mysuru",
          language: "kn",
          occupation: "School teacher",
          income: { kind: "salary", amount: 48000, payDay: 1, employer: "Sharada Vidya Mandir" },
          openingBalance: 9000,
        },
        {
          mandates: [
            mandate("kavya-sip", "SIP", "Arka Mutual Fund: Balanced SIP", 4000, 5),
            mandate("kavya-power", "utility", "CESC Electricity", [1600, 1300, 1900], 8),
            mandate("kavya-term", "insurance", "Suraksha Life: Term Plan (annual)", 14500, 12, "enach", {
              frequency: "yearly",
              dueMonth: Number(ym.slice(5)),
            }),
            mandate("kavya-ott", "subscription", "Netflix", 199, 18),
          ],
          handPaid: [handPaid("kavya-help", "house_help", "Shanthamma", 2500, 1, 2)],
          monthEnd: [6000, 10000],
          overrides: { [`kavya-power@${ym}`]: 4200 },
          anchors: [hard(at(ym, 12), 9000)],
          historyMonths: 13, // so last year's premium is visible once in history
        },
      ),
  },
  {
    id: "hand_paid_rent",
    expectedOn: "AI finds the ₹15,000 rent from the payment pattern, asks to confirm and keeps it aside; rent and EMI both go through (rules: EMI saved only by luck).",
    n: 6,
    title: "Rent paid by hand",
    story: "₹15,000 rent and ₹4,000 house help go by plain UPI transfer, with no mandate. The balance looks healthy on the 1st, but the EMI on the 8th bounces.",
    personaName: "Suresh",
    personaLine: "Electrician, Bengaluru · ₹34,000 salary",
    keyDates: [
      { day: 1, label: "Salary ₹34,000 · House help ₹4,000" },
      { day: 4, label: "Rent ₹15,000 (UPI to landlord)" },
      { day: 8, label: "EMI ₹6,000" },
    ],
    expected: { summary: "EMI fails on the 8th because of the hand-paid rent.", failures: [{ type: "EMI", day: 8 }] },
    build: (ym) =>
      world(
        ym,
        {
          id: "suresh",
          name: "Suresh",
          city: "Bengaluru",
          language: "kn",
          occupation: "Electrician",
          income: { kind: "salary", amount: 34000, payDay: 1, employer: "Prakash Electricals" },
          openingBalance: 4000,
        },
        {
          mandates: [
            mandate("suresh-emi", "EMI", "Sunrise Auto Loans: Bike EMI", 6000, 8, "enach"),
            mandate("suresh-ott", "subscription", "Netflix Mobile", 149, 20),
          ],
          handPaid: [
            handPaid("suresh-help", "house_help", "Savitha M", 4000, 1, 1),
            handPaid("suresh-rent", "rent", "Venkatesh Rao", 15000, 2, 5, { [ym]: 4 }),
          ],
          spend: MIX_FRUGAL,
          monthEnd: [2500, 4500],
          oneOffs: [buy(at(ym, 2), 3800, "Apollo Pharmacy", "shopping", "upi_merchant", "Medicines")],
          anchors: [hard(at(ym, 8), 4600)],
        },
      ),
  },
  {
    id: "refund_pending",
    expectedOn: "Reserve covers the EMI without waiting for the refund.",
    n: 7,
    title: "Refund stuck in transit",
    story: "A ₹3,000 refund initiated on the 8th only lands on the 26th, so the EMI on the 20th comes up ₹1,800 short.",
    personaName: "Neha",
    personaLine: "HR associate, Pune · ₹41,000 salary",
    keyDates: [
      { day: 5, label: "Myntra order ₹3,000" },
      { day: 8, label: "Refund initiated" },
      { day: 20, label: "EMI ₹7,500" },
      { day: 26, label: "Refund lands ₹3,000" },
    ],
    expected: { summary: "EMI fails on the 20th.", failures: [{ type: "EMI", day: 20 }] },
    build: (ym) =>
      world(
        ym,
        {
          id: "neha",
          name: "Neha",
          city: "Pune",
          language: "hi",
          occupation: "HR associate",
          income: { kind: "salary", amount: 41000, payDay: 1, employer: "Sahyadri Staffing Pvt Ltd" },
          openingBalance: 7000,
        },
        {
          mandates: [
            mandate("neha-sip", "SIP", "Arka Mutual Fund: Flexi Cap SIP", 2000, 7),
            mandate("neha-power", "utility", "MSEDCL Electricity", [1300, 1000, 1700], 14),
            mandate("neha-emi", "EMI", "Sahyog Finance: Personal Loan", 7500, 20, "enach"),
            mandate("neha-ott", "subscription", "Netflix", 199, 25),
          ],
          handPaid: [handPaid("neha-rent", "rent", "Sunita Kulkarni", 10000, 1, 3)],
          monthEnd: [4000, 7000],
          oneOffs: [buy(at(ym, 5), 3000, "Myntra", "shopping", "card", "Order (later returned)")],
          refunds: [
            {
              id: "RF-MYN-3000",
              merchant: "Myntra",
              expectedAmount: 3000,
              initiatedDate: at(ym, 8),
              expectedDate: at(ym, 15),
              actualDate: at(ym, 26),
            },
          ],
          events: [{ date: at(ym, 8), type: "refund_initiated", payload: { merchant: "Myntra", amount: 3000, expectedBy: at(ym, 15) } }],
          anchors: [hard(at(ym, 20), 5700)],
        },
      ),
  },
  {
    id: "irregular_income",
    expectedOn: "AI finds the rent and, on the 2nd, suggests paying it after the payout on the 7th; rent and EMI both go through (rules: rent bounces).",
    n: 8,
    title: "Irregular gig income",
    story: "Weekly delivery payouts swing between ₹4,000 and ₹9,500; a weak week leaves the two-wheeler EMI short.",
    personaName: "Imran",
    personaLine: "Delivery partner, Bengaluru · weekly payouts",
    keyDates: [
      { day: 15, label: "Two-wheeler EMI ₹5,500" },
      { day: 20, label: "SIP ₹1,000" },
    ],
    expected: { summary: "EMI fails on the 15th after a low payout week.", failures: [{ type: "EMI", day: 15 }] },
    build: (ym) => {
      const lowMonday = prevWeekday(at(ym, 15), 1);
      return world(
        ym,
        {
          id: "imran",
          name: "Imran",
          city: "Bengaluru",
          language: "hi",
          occupation: "Delivery partner",
          income: {
            kind: "weekly",
            weekday: 1,
            min: 4000,
            max: 9500,
            payer: "DeliverNow Partner Payouts",
            fixed: { [lowMonday]: 4100, [addDays(lowMonday, -7)]: 4800 },
          },
          openingBalance: 3000,
        },
        {
          mandates: [
            mandate("imran-emi", "EMI", "Sunrise Auto Loans: Two-wheeler EMI", 5500, 15, "enach"),
            mandate("imran-sip", "SIP", "Arka Mutual Fund: Index SIP", 1000, 20),
          ],
          handPaid: [handPaid("imran-rent", "rent", "Shabana Begum", 6000, 5, 7)],
          spend: MIX_GIG,
          monthEnd: [1500, 3000],
          anchors: [hard(at(ym, 15), 3900)],
        },
      );
    },
  },
  {
    id: "new_autopay_check",
    expectedOn: "Safe EMI check returns stretch or unsafe with a safe amount.",
    n: 9,
    title: "New AutoPay request",
    story: "With ₹14,000 a month already committed, Rahul tries to set up a ₹6,800/month phone EMI on the 9th.",
    personaName: "Rahul",
    personaLine: "Customer support associate, Bengaluru · ₹32,000 salary",
    keyDates: [
      { day: 1, label: "Salary ₹32,000" },
      { day: 9, label: "New AutoPay request ₹6,800/month" },
      { day: 12, label: "EMI ₹3,500" },
    ],
    expected: { summary: "No failures; a 'new mandate requested' event fires on the 9th (affordability check comes in Phase 3).", failures: [], noFailures: true },
    build: (ym) =>
      world(
        ym,
        {
          id: "rahul",
          name: "Rahul",
          city: "Bengaluru",
          language: "en",
          occupation: "Customer support associate",
          income: { kind: "salary", amount: 32000, payDay: 1, employer: "Helpdesk Global Services" },
          openingBalance: 4500,
        },
        {
          mandates: [
            mandate("rahul-emi", "EMI", "Sahyog Finance: Consumer Durable EMI", 3500, 12, "enach"),
            mandate("rahul-sip", "SIP", "Arka Mutual Fund: Index SIP", 1000, 20),
            mandate("rahul-power", "utility", "BESCOM Electricity", [900, 700, 1200], 15),
            mandate("rahul-ins", "insurance", "Suraksha Health Insurance", 600, 25),
          ],
          handPaid: [handPaid("rahul-rent", "rent", "Girish Kumar", 8000, 4, 6)],
          spend: { mix: { groceries: 5, food: 1.5, travel: 3, shopping: 1, transfer: 0.5 } },
          monthEnd: [3000, 5000],
          events: [
            {
              date: at(ym, 9),
              type: "new_mandate_requested",
              payload: { payee: "PhoneKart: Smartphone EMI", type: "EMI", amount: 6800, frequency: "monthly", dueDay: 9, tenureMonths: 12, method: "upi_autopay" },
            },
          ],
        },
      ),
  },
  {
    id: "bridge_repaid",
    optInDay: 27,
    expectedOn: "Switches SafeDebit on late (27th) with the EMI ₹2,300 short; a small bridge pays it on the 28th, repaid from the salary on the 1st.",
    n: 10,
    title: "Short at month end",
    story: "The EMI on the 28th is ₹2,300 short; next month's salary (visible in the first week) would cover it.",
    personaName: "Divya",
    personaLine: "Marketing coordinator, Bengaluru · ₹40,000 salary",
    keyDates: [
      { day: 28, label: "EMI ₹8,500 (₹2,300 short)" },
      { day: 1, label: "Next salary ₹40,000 (next month)" },
    ],
    expected: { summary: "EMI fails on the 28th.", failures: [{ type: "EMI", day: 28 }] },
    build: (ym) =>
      world(
        ym,
        {
          id: "divya",
          name: "Divya",
          city: "Bengaluru",
          language: "kn",
          occupation: "Marketing coordinator",
          income: { kind: "salary", amount: 40000, payDay: 1, employer: "Brandcraft Media Pvt Ltd" },
          openingBalance: 5000,
        },
        {
          mandates: [
            mandate("divya-sip", "SIP", "Arka Mutual Fund: Flexi Cap SIP", 2000, 5),
            mandate("divya-ott", "subscription", "Spotify Premium", 129, 10),
            mandate("divya-power", "utility", "BESCOM Electricity", [1300, 1000, 1700], 15),
            mandate("divya-emi", "EMI", "Griha Finance: Personal Loan", 8500, 28, "enach"),
          ],
          handPaid: [handPaid("divya-rent", "rent", "Mohan Das", 11000, 1, 3)],
          monthEnd: [3000, 6000],
          anchors: [hard(at(ym, 28), 6200)],
          spillDays: 7,
        },
      ),
  },
  {
    id: "bridge_not_allowed",
    optInDay: 15,
    expectedOn: "Switches on the 15th; bridge refused (2 failed debits in 60 days) and a date move is offered instead.",
    n: 11,
    title: "Too risky to bridge",
    story: "Low, uneven shop income and two shortfalls in the last 60 days; the EMI on the 18th is short again.",
    personaName: "Karthik",
    personaLine: "Tailoring shop owner, Bengaluru · daily QR collections",
    keyDates: [
      { day: 18, label: "Business-loan EMI ₹4,500" },
      { day: 25, label: "Micro-insurance ₹700" },
    ],
    expected: { summary: "EMI fails on the 18th (after 2 earlier shortfalls in 60 days).", failures: [{ type: "EMI", day: 18 }] },
    build: (ym) =>
      world(
        ym,
        {
          id: "karthik",
          name: "Karthik",
          city: "Bengaluru",
          language: "kn",
          occupation: "Tailoring shop owner",
          income: { kind: "daily", min: 300, max: 1600, closedWeekday: 0, payer: "Shop QR collections" },
          openingBalance: 2500,
        },
        {
          mandates: [
            mandate("karthik-emi", "EMI", "Sahyog Finance: Business Loan", 4500, 18, "enach"),
            mandate("karthik-ins", "insurance", "Suraksha Life: Micro Insurance", 700, 25),
          ],
          handPaid: [handPaid("karthik-rent", "rent", "Nagaraj Shetty", 5000, 3, 6)],
          spend: MIX_FRUGAL,
          monthEnd: [1000, 2500],
          anchors: [hard(at(ym, 25, -2), 400), hard(at(ym, 18, -1), 2200), hard(at(ym, 18), 2600)],
        },
      ),
  },
];

export const SCENARIO_BY_ID: Record<ScenarioId, ScenarioDef> = Object.fromEntries(SCENARIOS.map((s) => [s.id, s])) as Record<ScenarioId, ScenarioDef>;

export function isScenarioId(id: string): id is ScenarioId {
  return (SCENARIO_IDS as readonly string[]).includes(id);
}
