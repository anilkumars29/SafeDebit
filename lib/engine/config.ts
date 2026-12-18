// All SafeDebit money rules in one place. Plain deterministic numbers, no AI.
//
// ILLUSTRATIVE: the regulatory limits below reflect our reading of RBI rules for
// full-KYC PPIs and e-mandates and MUST be checked against the latest RBI
// master directions / circulars before any real use.

export const REGULATORY = {
  /** Max balance in a full-KYC prepaid wallet (PPI) */
  walletBalanceCap: 200_000,
  /** Recurring e-mandate debits up to this amount need no additional factor of authentication */
  recurringNoAfaLimit: 15_000,
} as const;

export const RESERVE = {
  /** Never take the bank balance below this when topping up the reserve */
  livingFloor: 2_000,
  /** Also cover dues in the first N days after the next expected income (late-salary cover) */
  lateIncomeCoverDays: 7,
  /** Safety buffer on top of forecast dues */
  bufferPct: 0.05,
  /** Yearly dues are saved for gradually over this many months (sinking fund) */
  sinkingFundMonths: 6,
} as const;

export const FORECAST = {
  horizonDays: 45,
  /** Only income at or above this confidence is counted when projecting cover */
  minIncomeConfidence: 0.6,
} as const;

export const PLAN = {
  /** Alerts are raised this many days before a projected shortfall (plus the 24-hour pre-debit notice) */
  alertDays: [3, 1] as readonly number[],
  /** Least-damage actions are only proposed for dues this close */
  actionWindowDays: 3,
  /** A due date may be moved by at most this many days */
  maxDateMoveDays: 5,
  /** expected income must exceed the shortfall by this margin before we suggest a date move */
  dateMoveMargin: 1.25,
  /** while an EMI/insurance due this close is short, spends may not take the bank below the living floor */
  protectSpendDays: 7,
} as const;

export const BRIDGE = {
  lender: "Paytm Postpaid · lending partner (simulated)",
  /** ILLUSTRATIVE flat fee per bridge */
  flatFee: 49,
  maxAmount: 10_000,
  maxShareOfMonthlyIncome: 0.3,
  maxBridgesIn60Days: 1, // "fewer than 2"
  maxFailedDebitsIn60Days: 1,
  lookbackDays: 60,
  /** Repayment counts as on time if completed within this many days of the expected date */
  onTimeGraceDays: 7,
  roundTo: 100,
} as const;

export const AFFORDABILITY = {
  maxEmiShareOfIncome: 0.4,
  bufferPct: 0.1,
  /** requested EMI up to this multiple of the safe amount is a "stretch", above is "unsafe" */
  stretchMultiple: 1.25,
  lookbackMonths: 3,
} as const;

export type EngineConfig = {
  regulatory: typeof REGULATORY;
  reserve: typeof RESERVE;
  forecast: typeof FORECAST;
  plan: typeof PLAN;
  bridge: typeof BRIDGE;
  affordability: typeof AFFORDABILITY;
};

export const DEFAULT_CONFIG: EngineConfig = {
  regulatory: REGULATORY,
  reserve: RESERVE,
  forecast: FORECAST,
  plan: PLAN,
  bridge: BRIDGE,
  affordability: AFFORDABILITY,
};
