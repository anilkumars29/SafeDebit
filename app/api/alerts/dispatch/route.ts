import * as webpush from "web-push";
import { loadWorld, serverSupabase } from "@/lib/server/world";
import { sendEmail } from "@/lib/server/composio";
import { askedPurchase } from "@/lib/ask/afford";
import { voiceLinesFor, type Lang } from "@/lib/voice/templates";

// POST /api/alerts/dispatch: called by the panel after it moves the sim date,
// and by the phone after the user pays, splits or saves.
// The server recomputes the world from Supabase (never trusts the browser), and for
// today's alert events sends a real web push to subscribed phones and, for shortfalls
// bridge offers and spending heads-ups, an email via Composio Gmail. Each alert is sent at most once.
const PUSH_EVENTS = new Set(["shortfall_predicted", "bridge_offered", "mandate_paid_from_reserve", "commitment_detected", "autopay_check_result", "spending_pace", "user_payment", "user_split", "user_goal"]);
const EMAIL_SUBJECT: Record<string, string> = {
  shortfall_predicted: "SafeDebit: an AutoPay may fall short",
  bridge_offered: "SafeDebit: bridge offer and Key Fact Statement",
  spending_pace: "SafeDebit: a friendly spending heads-up",
};

export async function POST() {
  try {
    const { state, scenarioKey, view } = await loadWorld();
    if (!state.real_alerts) return Response.json({ skipped: "Send real alerts is off" });
    const sb = serverSupabase();
    const { data: subs } = await sb.from("push_subscriptions").select("*");
    const results: { alert: string; channel: string; status: string; detail?: string }[] = [];

    const claim = async (alertKey: string, channel: string) => {
      const { error } = await sb.from("alert_log").insert({ alert_key: alertKey, channel, status: "sending" });
      return !error; // unique key: false if already sent
    };
    const log = async (alertKey: string, status: string, detail: string) => {
      await sb.from("alert_log").delete().eq("alert_key", alertKey);
      // only successful sends are remembered; a failed send is retried on the next dispatch
      if (status === "sent") await sb.from("alert_log").insert({ alert_key: alertKey, channel: alertKey.split("|").pop(), status, detail: detail.slice(0, 500) });
    };

    const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (pub && priv) webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "https://safedebit.vercel.app", pub, priv);

    const byLang = new Map<Lang, ReturnType<typeof voiceLinesFor>>();
    const linesIn = (lang: Lang) => {
      if (!byLang.has(lang)) byLang.set(lang, voiceLinesFor(view, lang));
      return byLang.get(lang)!;
    };

    for (const line of linesIn("en")) {
      if (!PUSH_EVENTS.has(line.event)) continue;
      if (line.event === "autopay_check_result" && askedPurchase(view)) continue; // hero story: the user asks, so the answer isn't pushed first
      const base = `${scenarioKey}|${line.key}`;
      // push: every subscribed phone, in its own language
      if (pub && priv && subs?.length && (await claim(`${base}|push`, "push"))) {
        let sent = 0;
        let lastErr = "";
        for (const s of subs) {
          const text = linesIn((s.language as Lang) ?? "en").find((l) => l.key === line.key)?.text ?? line.text;
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: "SafeDebit", body: text, tag: line.key, url: "/app" }));
            sent++;
          } catch (e) {
            lastErr = e instanceof Error ? e.message : String(e);
            if (/410|404/.test(lastErr)) await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
          }
        }
        await log(`${base}|push`, sent ? "sent" : "failed", sent ? `${sent} phone(s)` : lastErr);
        results.push({ alert: line.event, channel: "push", status: sent ? "sent" : "failed", detail: sent ? `${sent} phone(s)` : lastErr });
      }
      // email: shortfall alert, the bridge Key Fact Statement, spending heads-up
      const to = process.env.ALERT_EMAIL_TO;
      if (to && line.event in EMAIL_SUBJECT && (await claim(`${base}|email`, "email"))) {
        const subject = EMAIL_SUBJECT[line.event];
        const body = `${line.text}\n\n(Simulated date ${view.simDate}, ${view.persona.name}. SafeDebit prototype for Paytm Build for India: simulated data, not a real account.)`;
        const r = await sendEmail(to, subject, body);
        await log(`${base}|email`, r.ok ? "sent" : "failed", r.detail);
        results.push({ alert: line.event, channel: "email", status: r.ok ? "sent" : "failed", detail: r.detail });
      }
    }
    return Response.json({ date: view.simDate, results });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
