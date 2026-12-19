import "server-only";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// Composio Connect, used as an MCP client from server routes only. The consumer key
// (ck_...) lives in .env.local / Vercel env and is sent in the x-consumer-api-key header.
const MCP_URL = "https://connect.composio.dev/mcp";

export type SendResult = { ok: boolean; detail: string };

function key() {
  const k = process.env.COMPOSIO_API_KEY;
  if (!k) throw new Error("COMPOSIO_API_KEY is not set");
  return k;
}

async function withClient<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { "x-consumer-api-key": key() } },
  });
  const client = new Client({ name: "safedebit-server", version: "1.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
  }
}

type ToolJson = { successful?: boolean; error?: string | null; data?: Record<string, unknown> };

async function call(c: Client, name: string, args: Record<string, unknown>): Promise<ToolJson> {
  const r = await c.callTool({ name, arguments: args });
  const text = (r.content as { type: string; text?: string }[] | undefined)?.find((x) => x.type === "text")?.text ?? "{}";
  try {
    return JSON.parse(text) as ToolJson;
  } catch {
    return { successful: false, error: text.slice(0, 300) };
  }
}

/** Which toolkits have an active connection in this Composio Connect account. */
export async function connectionStatus(toolkits: string[]): Promise<Record<string, boolean>> {
  return withClient(async (c) => {
    const j = await call(c, "COMPOSIO_SEARCH_TOOLS", {
      queries: toolkits.map((t) => ({ use_case: `check ${t} connection` })),
      session: { generate_id: true },
    });
    const statuses = (j.data?.toolkit_connection_statuses ?? []) as { toolkit: string; has_active_connection: boolean }[];
    return Object.fromEntries(toolkits.map((t) => [t, statuses.some((s) => s.toolkit === t && s.has_active_connection)]));
  });
}

/** Send one email through the Gmail account connected in Composio Connect. */
export async function sendEmail(to: string, subject: string, body: string): Promise<SendResult> {
  try {
    return await withClient(async (c) => {
      const j = await call(c, "COMPOSIO_MULTI_EXECUTE_TOOL", {
        tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: to, subject, body, is_html: false } }],
        sync_response_to_workbench: false,
        thought: "Send a SafeDebit alert email",
        current_step: "SENDING_ALERT",
      });
      const res = (j.data?.results as { error?: string; response?: unknown; data?: unknown }[] | undefined)?.[0];
      if (j.successful && res && !res.error) {
        const id = JSON.stringify(res).match(/"(?:id|threadId)":"([^"]+)"/)?.[1];
        return { ok: true, detail: id ? `gmail id ${id}` : "sent" };
      }
      return { ok: false, detail: String(res?.error ?? j.error ?? "send failed").slice(0, 400) };
    });
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}
