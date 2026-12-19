// Shape of the trained model file (lib/ai/model.json), written by `npm run train`.
import type { LogReg } from "./stats";
import trained from "./model.json";

export type AIModel = {
  version: number;
  trainedAt: string;
  trainedOn: string;
  detector: LogReg & {
    /** ask the user to confirm at or above this probability */
    askThreshold: number;
    /** include in the reserve without confirmation at or above this probability */
    autoInclude: number;
  };
  dues: {
    /** month-of-year multipliers for electricity bills, Jan..Dec */
    electricitySeason: number[];
    /** P90 = P50 x this, learned from residuals on training users */
    p90Multiplier: number;
  };
  income: {
    /** Beta prior for "salary is late" (pseudo-counts) */
    latePrior: { late: number; onTime: number };
    /** typical lateness when late, in days */
    lateLagMedian: number;
    lateLagP90: number;
  };
  risk: {
    horizons: Record<"7" | "3" | "1", LogReg>;
    threshold: number;
    thresholdReason: string;
  };
};

export const MODEL = trained as AIModel;
