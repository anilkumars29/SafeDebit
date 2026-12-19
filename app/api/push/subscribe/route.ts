import { NextRequest } from "next/server";
import { serverSupabase } from "@/lib/server/world";

// POST: save the phone's push subscription. DELETE: remove it.
export async function POST(req: NextRequest) {
  const { subscription, language } = (await req.json()) as { subscription: { endpoint: string; keys: { p256dh: string; auth: string } }; language?: string };
  if (!subscription?.endpoint || !subscription.keys?.p256dh) return Response.json({ error: "bad subscription" }, { status: 400 });
  const { error } = await serverSupabase()
    .from("push_subscriptions")
    .upsert({ endpoint: subscription.endpoint, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, language: language ?? "en" }, { onConflict: "endpoint" });
  if (error) return Response.json({ error: /relation|schema cache|does not exist/i.test(error.message) ? "Run supabase/phase5.sql first" : error.message }, { status: 500 });
  return Response.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const { endpoint } = (await req.json()) as { endpoint: string };
  await serverSupabase().from("push_subscriptions").delete().eq("endpoint", endpoint);
  return Response.json({ ok: true });
}
