import "server-only";

// Composio REST API v3.1: send email through the user's connected Gmail account.
const BASE = "https://backend.composio.dev/api/v3.1";

export type SendResult = { ok: boolean; detail: string };

function key() {
  const k = process.env.COMPOSIO_API_KEY;
  if (!k) throw new Error("COMPOSIO_API_KEY is not set");
  return k;
}

export async function findConnection(toolkit: "gmail" | "whatsapp"): Promise<{ id: string } | null> {
  const r = await fetch(`${BASE}/connected_accounts?toolkit_slugs=${toolkit}&statuses=ACTIVE&account_type=ALL&limit=10`, { headers: { "x-api-key": key() } });
  if (!r.ok) throw new Error(`Composio ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const j = (await r.json()) as { items?: { id: string; is_disabled?: boolean }[] };
  const item = (j.items ?? []).find((i) => !i.is_disabled);
  return item ? { id: item.id } : null;
}

export async function sendEmail(to: string, subject: string, body: string): Promise<SendResult> {
  try {
    const conn = await findConnection("gmail");
    if (!conn) return { ok: false, detail: "No active Gmail connection in Composio" };
    const r = await fetch(`${BASE}/tools/execute/GMAIL_SEND_EMAIL`, {
      method: "POST",
      headers: { "x-api-key": key(), "content-type": "application/json" },
      body: JSON.stringify({ connected_account_id: conn.id, arguments: { recipient_email: to, subject, body } }),
    });
    const j = (await r.json().catch(() => ({}))) as { successful?: boolean; error?: string | null };
    return j.successful ? { ok: true, detail: "sent via Composio Gmail" } : { ok: false, detail: `Composio ${r.status}: ${j.error ?? "failed"}` };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}
