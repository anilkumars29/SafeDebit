// Loaded before tests and local test servers (NODE_OPTIONS="--import ./scripts/block-sarvam.mjs").
// Sarvam credits are limited: automated runs must never reach it. Every attempt fails here, like an
// empty balance, and is written to the log as "[sarvam blocked]". Real requests never leave the machine.
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.includes("sarvam.ai")) return real(input, init);
  console.log("[sarvam blocked]", new URL(url).pathname);
  return Response.json({ error: { message: "No credits available.", code: "insufficient_quota_error" } }, { status: 402 });
};
