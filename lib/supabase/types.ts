export type SimState = {
  id: number;
  active_user_id: string | null;
  scenario_id: string | null;
  sim_date: string; // YYYY-MM-DD
  updated_at: string;
};

export type SimEvent<P = Record<string, unknown>> = {
  id: number;
  created_at: string;
  type: string;
  payload: P;
};

export type PingPayload = { message: string; sent_at: number };

export type ConnectionStatus = "unconfigured" | "connecting" | "live" | "error";
