export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** "2026-12-20" -> "20 Dec" */
export function shortDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}
