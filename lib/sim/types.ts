import type { ISODate, YearMonth } from "./dates";
import type { ActionResult } from "../actions/types";

export type { ISODate, YearMonth };

export type Language = "kn" | "hi" | "en";

// ---------------------------------------------------------------------------
// Persona
// ---------------------------------------------------------------------------

export type IncomePattern =
  | {
      kind: "salary";
      amount: number;
      payDay: number; // 0 = last day of month
      employer: string;
      /** month -> actual pay day, for late salaries */
      moved?: Record<YearMonth, number>;
    }
  | {
      kind: "weekly"; // gig payouts
      weekday: number; // 1 = Monday
      min: number;
      max: number;
      payer: string;
      /** exact payout amounts on specific dates */
      fixed?: Record<ISODate, number>;
    }
  | {
      kind: "daily"; // shop QR collections, settled daily
      min: number;
      max: number;
      closedWeekday: number;
      payer: string;
    };

export type Persona = {
  id: string;
  name: string;
  city: string;
  language: Language;
  occupation: string;
  income: IncomePattern;
  openingBalance: number;
};

// ---------------------------------------------------------------------------
// Mandates (UPI AutoPay / e-NACH)
// ---------------------------------------------------------------------------

export type MandateType = "EMI" | "SIP" | "insurance" | "subscription" | "utility";

export const MANDATE_PRIORITY: Record<MandateType, number> = {
  EMI: 1,
  insurance: 2,
  utility: 3,
  SIP: 4,
  subscription: 5,
};

export type MandateAmount =
  | { kind: "fixed"; value: number }
  | { kind: "variable"; typical: number; min: number; max: number };

export type Mandate = {
  id: string;
  type: MandateType;
  payee: string;
  amount: MandateAmount;
  frequency: "monthly" | "yearly";
  dueDay: number;
  /** yearly mandates only: calendar month (1-12) it is due */
  dueMonth?: number;
  priority: number;
  method: "upi_autopay" | "enach";
  /** first month the mandate is active (inclusive) */
  startMonth?: YearMonth;
};

// ---------------------------------------------------------------------------
// Hand-paid commitments: regular UPI-to-person payments with NO mandate.
// They look like ordinary transfers in the data; the AI must find them.
// ---------------------------------------------------------------------------

export type HandPaidCommitment = {
  id: string;
  kind: "rent" | "house_help" | "family_support" | "other";
  payee: string;
  vpa: string;
  amount: number;
  dayFrom: number;
  dayTo: number;
  /** month -> exact day it was paid that month */
  fixedDays?: Record<YearMonth, number>;
};

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

export type TxCategory =
  | "salary"
  | "payout"
  | "rent"
  | "groceries"
  | "shopping"
  | "food"
  | "travel"
  | "transfer"
  | "refund"
  | "mandate"
  | "bounce_charge"
  | "wallet_topup" // SafeDebit: bank -> wallet reserve
  | "bridge_repayment" // SafeDebit: repaying the Postpaid bridge
  | "bill_payment" // user action: an AutoPay due paid by hand
  | "goal_topup" // user action: bank -> savings goal in the wallet
  | "goal_withdraw"; // user action: savings goal -> bank

export type TxChannel = "upi_person" | "upi_merchant" | "card" | "mandate" | "bank_transfer";

export type Transaction = {
  id: string;
  date: ISODate;
  amount: number; // whole rupees, always positive
  direction: "credit" | "debit";
  category: TxCategory;
  counterparty: string;
  channel: TxChannel;
  vpa?: string;
  mandateId?: string;
  status: "success" | "failed";
  note?: string;
  /** which account moved money; absent = bank */
  account?: "bank" | "wallet" | "postpaid";
};

export type PendingRefund = {
  id: string;
  merchant: string;
  expectedAmount: number;
  initiatedDate: ISODate;
  expectedDate: ISODate;
  actualDate: ISODate;
};

export type MandateExecution = {
  id: string;
  mandateId: string;
  type: MandateType;
  payee: string;
  dueDate: ISODate;
  date: ISODate;
  attempt: 1 | 2;
  amount: number;
  balanceBefore: number;
  status: "success" | "failed";
  /** SafeDebit ON: how it was paid */
  funding?: { reserve: number; bridge: number };
};

export type SimEventRecord = {
  date: ISODate;
  type: string;
  payload: Record<string, unknown>;
};

// ---------------------------------------------------------------------------
// World spec: everything needed to deterministically simulate one user
// ---------------------------------------------------------------------------

export type SpendKind = "groceries" | "food" | "travel" | "shopping" | "transfer";

export type SpendProfile = {
  mix: Partial<Record<SpendKind, number>>;
};

/** Target balance at the end of everyday spending on `date` (before mandates run).
 * Hard anchors are hit exactly (scenario-defined); soft ones are month-end
 * savings targets that a prudent spender respects. */
export type Anchor = { date: ISODate; balance: number; hard: boolean };

export type OneOff = {
  date: ISODate;
  amount: number;
  direction: "credit" | "debit";
  category: TxCategory;
  counterparty: string;
  channel: TxChannel;
  vpa?: string;
  note?: string;
};

export type WorldSpec = {
  seed: string;
  persona: Persona;
  mandates: Mandate[];
  handPaid: HandPaidCommitment[];
  spend: SpendProfile;
  /** soft month-end balance target range */
  monthEnd: [number, number];
  start: ISODate;
  end: ISODate;
  anchors: Anchor[];
  oneOffs: OneOff[];
  refunds: PendingRefund[];
  events: SimEventRecord[];
  /** `${mandateId}@${YYYY-MM}` -> amount, for one-off bill spikes */
  mandateAmountOverrides?: Record<string, number>;
};

export type DayRecord = {
  date: ISODate;
  open: number;
  close: number;
  credits: number;
  debits: number;
  failures: number;
  /** bounce charges not yet recovered at end of day */
  pending?: number;
  /** SafeDebit ON: wallet balances at end of day */
  reserve?: number;
  spendable?: number;
};

export type MandateDue = { mandateId: string; date: ISODate; amount: number };

export type WorldRun = {
  spec: WorldSpec;
  days: DayRecord[];
  transactions: Transaction[];
  executions: MandateExecution[];
  events: SimEventRecord[];
  /** every scheduled mandate due, including beyond `end` up to month end */
  dues: MandateDue[];
  /** what the user did on the phone and what came of it (absent when nothing was done) */
  actions?: ActionResult[];
};
