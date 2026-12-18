// Cohort of simulated Paytm users for training/evaluating the Phase 4 AI.
// Mix of archetypes: salaried (various pay days), salaried with hand-paid rent,
// gig workers with weekly payouts, and small shop owners with daily QR income.
// Some months carry "shocks" (an unexpected expense, a late salary or a weak
// week) so that a realistic share of mandate executions fail.

import { addDays, addMonths, dateIn, firstDay, lastDay, prevWeekday, type YearMonth } from "./dates";
import { runWorld } from "./engine";
import { rng, roundTo, type Rng } from "./rng";
import {
  MANDATE_PRIORITY,
  type Anchor,
  type HandPaidCommitment,
  type IncomePattern,
  type Language,
  type Mandate,
  type MandateType,
  type OneOff,
  type Persona,
  type SpendProfile,
  type WorldRun,
  type WorldSpec,
} from "./types";

export type Archetype = "salaried" | "salaried_hand_rent" | "gig_weekly" | "shop_owner";

export type CohortUser = { userId: string; archetype: Archetype; spec: WorldSpec; run: WorldRun };

const FIRST = ["Aarav", "Aditi", "Akash", "Anjali", "Bhavana", "Chetan", "Deepa", "Farhan", "Gowri", "Harish", "Ishita", "Jagadish", "Kiran", "Lavanya", "Mahesh", "Naveen", "Nisha", "Pallavi", "Prakash", "Rakesh", "Rekha", "Sachin", "Sahana", "Salma", "Sandeep", "Shreya", "Tejas", "Usha", "Varun", "Yamini", "Zoya", "Mohan", "Asha", "Ganesh", "Rohini", "Vinay"];
const LAST = ["Rao", "Shetty", "Gowda", "Iyer", "Khan", "Sharma", "Patil", "Nair", "Reddy", "Hegde", "Kulkarni", "Naik", "Joshi", "Das", "Pillai", "Singh"];
const CITIES: [string, Language][] = [
  ["Bengaluru", "kn"],
  ["Bengaluru", "en"],
  ["Mysuru", "kn"],
  ["Hubballi", "kn"],
  ["Mangaluru", "kn"],
  ["Hyderabad", "hi"],
  ["Pune", "hi"],
  ["Delhi", "hi"],
  ["Lucknow", "hi"],
  ["Chennai", "en"],
];
const EMPLOYERS = ["Nimbus Softech Pvt Ltd", "Deccan Distributors Ltd", "Sparsh Care Hospital", "Brandcraft Media", "Helpdesk Global Services", "Kaveri Textiles", "Metro Logistics", "Sharada Vidya Mandir"];
const LENDERS = ["Sahyog Finance: Personal Loan", "Sunrise Auto Loans: Bike EMI", "Sunrise Auto Loans: Car EMI", "Griha Finance: Home Loan", "PhoneKart: Smartphone EMI", "Sahyog Finance: Consumer Durable EMI"];
const UTILITIES = ["BESCOM Electricity", "MSEDCL Electricity", "Tata Power", "BWSSB Water", "Indane Gas"];
const SUBS = ["Netflix", "Spotify Premium", "YouTube Premium", "Amazon Prime", "Airtel Broadband"];
const LANDLORDS = ["Ramesh Gowda", "Lakshmamma K", "Venkatesh Rao", "Shabana Begum", "Prakash Hegde", "Mohan Das", "Girish Kumar", "Sunita Kulkarni"];
const HELPERS = ["Savitha M", "Shanthamma", "Kamala Bai", "Gauri"];

const MIXES: Record<Archetype, SpendProfile> = {
  salaried: { mix: { groceries: 3, food: 3, travel: 2, shopping: 1.6, transfer: 0.6 } },
  salaried_hand_rent: { mix: { groceries: 3.5, food: 2.5, travel: 2, shopping: 1.2, transfer: 0.7 } },
  gig_weekly: { mix: { groceries: 3, food: 2, travel: 4, shopping: 0.6, transfer: 0.8 } },
  shop_owner: { mix: { groceries: 4, food: 1.5, travel: 1.5, shopping: 1, transfer: 1 } },
};

const vpaOf = (name: string, r: Rng) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}${r.int(1, 99)}@${r.pick(["oksbi", "okaxis", "okicici", "ybl"])}`;

function makeMandate(id: string, type: MandateType, payee: string, amount: Mandate["amount"], dueDay: number, r: Rng, extra: Partial<Mandate> = {}): Mandate {
  return { id, type, payee, amount, frequency: "monthly", dueDay, priority: MANDATE_PRIORITY[type], method: type === "EMI" && r.chance(0.6) ? "enach" : "upi_autopay", ...extra };
}

function buildUser(i: number, endMonth: YearMonth, months: number, seed: string): { archetype: Archetype; spec: WorldSpec } {
  const userId = `u${String(i + 1).padStart(3, "0")}`;
  const r = rng(seed, userId);
  const archetype = r.weighted<Archetype>({ salaried: 45, salaried_hand_rent: 20, gig_weekly: 20, shop_owner: 15 });
  const [city, language] = r.pick(CITIES);
  const name = `${r.pick(FIRST)} ${r.pick(LAST)}`;
  const startMonth = addMonths(endMonth, -(months - 1));

  // ---- income ----
  let income: IncomePattern;
  let monthly: number;
  let occupation: string;
  if (archetype === "gig_weekly") {
    const min = roundTo(r.range(3000, 5000), 100);
    const max = roundTo(min + r.range(3000, 6000), 100);
    income = { kind: "weekly", weekday: r.pick([1, 1, 1, 5]), min, max, payer: r.pick(["DeliverNow Partner Payouts", "RideEasy Driver Payouts", "QuickFix Pro Payouts"]) };
    monthly = ((min + max) / 2) * 4.33;
    occupation = r.pick(["Delivery partner", "Cab driver", "Home-services technician"]);
  } else if (archetype === "shop_owner") {
    const min = roundTo(r.range(250, 800), 50);
    const max = roundTo(min + r.range(800, 2500), 50);
    income = { kind: "daily", min, max, closedWeekday: r.pick([0, 0, 2]), payer: "Shop QR collections" };
    monthly = ((min + max) / 2) * 26;
    occupation = r.pick(["Kirana store owner", "Tailoring shop owner", "Mobile repair shop owner", "Tea stall owner"]);
  } else {
    const amount = roundTo(r.range(22000, 90000), 500);
    const payDay = Number(r.weighted({ "1": 50, "5": 12, "7": 12, "10": 8, "0": 18 })); // 0 = last day
    income = { kind: "salary", amount, payDay, employer: r.pick(EMPLOYERS) };
    monthly = amount;
    occupation = r.pick(["Software engineer", "Accountant", "Nurse", "Teacher", "Sales executive", "Office administrator", "Pharmacist"]);
  }

  // ---- commitments ----
  const handPaid: HandPaidCommitment[] = [];
  const payDay = income.kind === "salary" ? (income.payDay || 28) : 1;
  const afterPay = (lo: number, hi: number) => Math.min(28, payDay + r.int(lo, hi));
  if (archetype === "salaried_hand_rent" || archetype === "shop_owner" || (archetype === "gig_weekly" && r.chance(0.7))) {
    const landlord = r.pick(LANDLORDS);
    const rent = roundTo(monthly * r.range(0.2, 0.32), 500);
    const from = afterPay(1, 3);
    handPaid.push({ id: `${userId}-rent`, kind: "rent", payee: landlord, vpa: vpaOf(landlord, r), amount: rent, dayFrom: from, dayTo: Math.min(28, from + r.int(0, 3)) });
  }
  if (archetype === "salaried_hand_rent" && r.chance(0.6)) {
    const helper = r.pick(HELPERS);
    const d = afterPay(0, 2);
    handPaid.push({ id: `${userId}-help`, kind: "house_help", payee: helper, vpa: vpaOf(helper, r), amount: roundTo(r.range(2000, 6000), 500), dayFrom: d, dayTo: d });
  }
  if (r.chance(0.25)) {
    const parent = `${r.pick(["Amma", "Appa", "Papa", "Maa"])} (${name.split(" ")[1]})`;
    const d = afterPay(0, 4);
    handPaid.push({ id: `${userId}-family`, kind: "family_support", payee: parent, vpa: vpaOf(name.split(" ")[0] + " home", r), amount: roundTo(monthly * r.range(0.05, 0.12), 500), dayFrom: d, dayTo: d + 2 });
  }

  const mandates: Mandate[] = [];
  const loans = r.chance(0.75) ? (r.chance(0.3) ? 2 : 1) : 0;
  for (let k = 0; k < loans; k++) {
    mandates.push(makeMandate(`${userId}-emi${k + 1}`, "EMI", r.pick(LENDERS), { kind: "fixed", value: roundTo(monthly * r.range(0.08, 0.2), 100) }, r.int(2, 28), r));
  }
  if (r.chance(archetype === "salaried" || archetype === "salaried_hand_rent" ? 0.65 : 0.3)) {
    mandates.push(makeMandate(`${userId}-sip`, "SIP", "Arka Mutual Fund: SIP", { kind: "fixed", value: roundTo(monthly * r.range(0.03, 0.1), 500) }, r.int(1, 28), r));
  }
  if (r.chance(0.45)) {
    const yearly = r.chance(0.3);
    const monthlyPremium = roundTo(monthly * r.range(0.02, 0.05), 50);
    mandates.push(
      makeMandate(
        `${userId}-ins`,
        "insurance",
        yearly ? "Suraksha Life: Term Plan (annual)" : r.pick(["Suraksha Health Insurance", "Suraksha Life: Term Plan (monthly)"]),
        { kind: "fixed", value: yearly ? roundTo(monthlyPremium * 11, 500) : monthlyPremium },
        r.int(1, 28),
        r,
        yearly ? { frequency: "yearly", dueMonth: Number(addMonths(startMonth, r.int(0, 11)).slice(5)), method: "enach" } : {},
      ),
    );
  }
  if (r.chance(0.6)) {
    const typical = roundTo(r.range(700, 2500), 50);
    mandates.push(makeMandate(`${userId}-util`, "utility", r.pick(UTILITIES), { kind: "variable", typical, min: Math.round(typical * 0.7), max: Math.round(typical * 1.6) }, r.int(5, 25), r));
  }
  if (r.chance(0.5)) {
    mandates.push(makeMandate(`${userId}-sub`, "subscription", r.pick(SUBS), { kind: "fixed", value: r.pick([129, 149, 199, 299, 499, 649]) }, r.int(1, 28), r));
  }

  // ---- shocks: unexpected costs / late salary / weak weeks ----
  const anchors: Anchor[] = [];
  const oneOffs: OneOff[] = [];
  const moved: Record<string, number> = {};
  const fixedPayouts: Record<string, number> = {};
  const shockRate = archetype === "salaried" ? 0.1 : archetype === "salaried_hand_rent" ? 0.14 : 0.2;
  for (let k = 1; k < months; k++) {
    const ym = addMonths(startMonth, k);
    if (!r.chance(shockRate) || mandates.length === 0) continue;
    const target = r.pick(mandates);
    if (target.frequency === "yearly" && Number(ym.slice(5)) !== target.dueMonth) continue;
    const due = dateIn(ym, target.dueDay);
    const amount = target.amount.kind === "fixed" ? target.amount.value : target.amount.typical;
    const kind = r.pick(["expense", "expense", income.kind === "salary" ? "late_salary" : "weak_week"] as const);
    if (kind === "late_salary" && income.kind === "salary" && income.payDay > 0) {
      moved[ym] = Math.min(28, income.payDay + r.int(3, 8));
    } else if (kind === "weak_week" && income.kind === "weekly") {
      fixedPayouts[prevWeekday(due, income.weekday)] = income.min;
    } else {
      const shockDay = addDays(due, -r.int(1, 6));
      if (shockDay >= firstDay(ym)) {
        oneOffs.push({
          date: shockDay,
          amount: roundTo(r.range(0.6, 1.6) * amount + 1500, 100),
          direction: "debit",
          category: "shopping",
          counterparty: r.pick(["Apollo Pharmacy", "City Hospital", "Two-wheeler Service Centre", "Croma", "School Fees: St. Joseph's"]),
          channel: r.pick(["upi_merchant", "card"] as const),
          note: "Unexpected expense",
        });
      }
    }
    anchors.push({ date: due, balance: roundTo(amount * r.range(0.2, 0.85), 10), hard: true });
  }
  if (income.kind === "salary") income.moved = moved;
  if (income.kind === "weekly") income.fixed = fixedPayouts;

  const persona: Persona = {
    id: userId,
    name,
    city,
    language,
    occupation,
    income,
    openingBalance: roundTo(monthly * r.range(0.1, 0.4), 100),
  };
  const endRange: [number, number] = [roundTo(monthly * 0.05, 100), roundTo(monthly * 0.2, 100)];

  return {
    archetype,
    spec: {
      seed: `${seed}:${userId}`,
      persona,
      mandates,
      handPaid,
      spend: MIXES[archetype],
      monthEnd: endRange,
      start: firstDay(startMonth),
      end: lastDay(endMonth),
      anchors,
      oneOffs,
      refunds: [],
      events: [],
    },
  };
}

export function generateCohort({ count = 200, endMonth, months = 9, seed = "safedebit-cohort-v1" }: { count?: number; endMonth: YearMonth; months?: number; seed?: string }): CohortUser[] {
  return Array.from({ length: count }, (_, i) => {
    const { archetype, spec } = buildUser(i, endMonth, months, seed);
    return { userId: spec.persona.id, archetype, spec, run: runWorld(spec) };
  });
}
