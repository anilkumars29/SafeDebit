export type SimState = {
  id: number;
  active_user_id: string | null;
  scenario_id: string | null;
  sim_date: string; // YYYY-MM-DD
  updated_at: string;
  /** Phase 3 (supabase/phase3.sql); absent until that SQL has been run */
  safedebit_on?: boolean;
  decision_mode?: "ask" | "auto";
  /** Phase 4 (supabase/phase4.sql) */
  forecaster?: "rules" | "ai";
  /** Phase 5 (supabase/phase5.sql): actually send push / email alerts */
  real_alerts?: boolean;
};

export type SimDecision = {
  id: number;
  scenario_key: string;
  sim_date: string;
  decision_type: string;
  value: "accept" | "decline";
  created_at: string;
};

export type SimEvent<P = Record<string, unknown>> = {
  id: number;
  created_at: string;
  type: string;
  payload: P;
};

export type PingPayload = { message: string; sent_at: number };

export type ConnectionStatus = "unconfigured" | "connecting" | "live" | "error";
