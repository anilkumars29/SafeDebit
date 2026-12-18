import type { Rng } from "./rng";
import type { SpendKind, TxCategory, TxChannel } from "./types";

type Pick = { counterparty: string; category: TxCategory; channel: TxChannel; vpa?: string };

const MERCHANTS: Record<Exclude<SpendKind, "transfer">, string[]> = {
  groceries: ["BigBasket", "Zepto", "More Supermarket", "Sri Lakshmi Provision Stores", "Namdhari's Fresh", "Reliance Smart"],
  food: ["Swiggy", "Zomato", "Udupi Grand", "Chai Point", "Meghana Foods", "Rameshwaram Cafe"],
  travel: ["Indian Oil Fuel Station", "HP Petrol Pump", "Namma Metro", "Uber", "Rapido", "Ola"],
  shopping: ["Amazon", "Flipkart", "Myntra", "Decathlon", "Croma", "Airtel Prepaid Recharge", "Jio Recharge"],
};

const FRIENDS = ["Kiran S", "Pooja R", "Manjunath B", "Sneha Iyer", "Abdul Rahman", "Deepak Joshi", "Ananya K", "Vikram N"];

/** Typical single-transaction size per kind, in rupees */
export const TYPICAL: Record<SpendKind, number> = {
  groceries: 480,
  food: 320,
  travel: 260,
  shopping: 1300,
  transfer: 600,
};

export function pickMerchant(kind: SpendKind, r: Rng): Pick {
  if (kind === "transfer") {
    const name = r.pick(FRIENDS);
    return {
      counterparty: name,
      category: "transfer",
      channel: "upi_person",
      vpa: `${name.toLowerCase().replace(/[^a-z]/g, ".")}@okhdfcbank`,
    };
  }
  const counterparty = r.pick(MERCHANTS[kind]);
  const channel: TxChannel = kind === "shopping" ? (r.chance(0.5) ? "card" : "upi_merchant") : r.chance(0.1) ? "card" : "upi_merchant";
  return { counterparty, category: kind, channel };
}
