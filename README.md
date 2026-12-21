# SafeDebit

**Your AutoPays never bounce, and you always know what you can safely spend.**

A prototype for the **Paytm Build for India AI Hackathon** (Bengaluru, December 2026), where it reached the **top 10**.

**Try it:** [control panel](https://safedebit.vercel.app/panel) (laptop) · [phone app](https://safedebit.vercel.app/app) (phone) · [results](https://safedebit.vercel.app/judge)

![The control panel at the end of Priya's month: 0 AutoPays failed with SafeDebit, against 3 without it](docs/screenshots/panel.png)

## The problem

In India, millions of people pay EMIs, SIPs, insurance and bills by UPI AutoPay. When the salary is a few days late, or a weekend of shopping empties the account, the AutoPay bounces: a bounce charge, a mark on the credit record, and a missed payment. Rent paid by hand to a landlord is often forgotten by every app, because it has no mandate.

## What SafeDebit does

- **Sees what is coming.** It learns each person's salary day, their dues and the payments they make by hand (like rent), and predicts when money will fall short.
- **Keeps money aside.** When income lands, the money for the coming dues moves into a reserve, so it can't be spent by mistake.
- **Covers the gap.** If the salary is late, it offers a small, clearly priced bridge that pays the bill directly and repays itself from the next salary.
- **Answers before you buy.** "Can I buy a new phone on EMI of ₹8,900 a month?" gets a straight answer and the safe amount.
- **Talks your language.** Voice alerts and questions in English, ಕನ್ನಡ and हिन्दी.

**AI predicts and understands; plain code does all the money maths.** No AI model can move money or put a number on screen that the engine didn't compute. Every screen marks which parts came from an AI model (purple **AI** chips, with a "Why?") and which from fixed rules (grey **Rule** chips).

## Screenshots

Priya's month, on the phone:

| AI finds her rent | Salary is late: a bridge | "Can I afford this phone?" | A spending heads-up |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/phone-1-rent.png" width="200" alt="The phone asks: we found a regular payment of 12,000 rupees, is this your rent?"> | <img src="docs/screenshots/phone-2-bridge.png" width="200" alt="A bridge offer of 8,500 rupees with the fee and repayment shown"> | <img src="docs/screenshots/phone-3-afford.png" width="200" alt="Afford Check: not safe, a safe EMI is up to 2,300 rupees"> | <img src="docs/screenshots/phone-4-headsup.png" width="200" alt="A friendly heads-up that she spent 5.8 times her usual pace"> |

| Pay a friend by voice | A warning before kept money is used | Why the AI said so | Savings goals, after dues |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/phone-5-voice-pay.png" width="200" alt="Send money, understood from a casual spoken sentence"> | <img src="docs/screenshots/phone-6-warning.png" width="200" alt="Paying 6,500 rupees would use money kept for the EMI; it offers the safe 3,313 rupees"> | <img src="docs/screenshots/phone-7-why.png" width="200" alt="The Why sheet: which AI model, how sure, and what it looked at"> | <img src="docs/screenshots/phone-8-goals.png" width="200" alt="A savings goal and the upcoming dues, all covered"> |

And what the AI learned from her last three months (simulated history):

![Salary on the 1st, rent of 12,000 rupees around the 5th, and her usual early-month spending of about 2,160 rupees](docs/screenshots/panel-history.png)

## How to demo it yourself

Everything is simulated: no real bank, no real money, no sign-in. You only need a browser.

### 1. Open the two screens
- **Laptop:** https://safedebit.vercel.app/panel. This is the control panel. It moves the simulated calendar.
- **Phone:** https://safedebit.vercel.app/app. This is Priya's app. On an iPhone, use Safari, then **Share → Add to Home Screen** for the full-screen app.
- **Only a laptop?** Open the app in a second, narrow browser window next to the panel.

The two screens stay in sync live. It is **one shared demo** for everyone, so if someone else is using it at the same time, you will see their clicks too.

### 2. Set up (on the panel)
1. Click the last card, **12. Priya: the full story**.
2. Set **SafeDebit ON**, **Ask on phone**, **Forecaster: AI**, and keep **Send real alerts: Off** (On sends a real push and email to the project owner).
3. Click **↺ Restart story**. You are on 1 December.
4. Optional, on the phone: **Settings → English** and **Turn on voice alerts** to hear it speak.

### 3. Play the story
Click **Next moment ⏭** on the panel. When the panel says **Waiting**, answer on the phone.

| Day | What happens | What you do on the phone |
| --- | --- | --- |
| 1 | The AI finds rent paid by hand, and warns the EMI on the 5th may bounce | Tap **Yes** |
| 2 | Salary is late; a ₹8,500 bridge is offered with its full cost | Tap **Accept** |
| 5 | The EMI is paid: no bounce | Nothing |
| 6 | Rent goes through. Switch **Forecaster: Rules** on the panel: without the AI, rent fails. Switch back to **AI** | Nothing |
| 7 | Salary lands; the bridge repays itself; dues money is set aside | Nothing |
| 9 | Priya wants a phone on EMI | Tap the mic and say **"Can I buy a new phone on EMI of ₹8,900 a month?"** (or tap the suggestion), then **Cancel** |
| 14 | After a shopping weekend, a friendly heads-up | Tap **Got it** |
| 15, 20 | SIP and insurance are still paid, from the reserve | Nothing |
| 21 | Optional: **Pay by voice**, "Send ₹800 to Vikram for dinner", demo PIN **1234** | Try "Send ₹6,500 to Vikram" too |
| 22 | Optional: "I want to save ₹30,000 for a Goa trip by June" | **Set this goal**, then **Approve** |

### 4. See the difference
Click day **31** on the timeline, then switch **SafeDebit OFF** and **ON**:

- **Without SafeDebit:** 3 AutoPays fail, the rent fails, ₹2,000 in bounce charges.
- **With SafeDebit:** nothing fails.

Then open **[/judge](https://safedebit.vercel.app/judge)** for the result across 200 simulated users.

The full 3-minute stage script, with what to say at each moment, is in [DEMO.md](DEMO.md). Step-by-step checks for every feature are in [TESTING.md](TESTING.md).

### Things to try
- Ask in Kannada or Hindi (switch the language in Settings first).
- Ask anything in **Ask SafeDebit** on the SafeDebit tab: "When is my next due?", "How much did I spend on Swiggy last month?"
- The other 11 scenario cards each show one problem: a late salary, a big yearly premium, irregular gig income and more.
- **Show AI labels: Off** on the panel hides the AI chips.

## Good to know

- **Everything is simulated.** Priya, the 200 users, the bridge, fees and limits are illustrative, not real Paytm data or rules.
- **Voice uses paid services.** Priya's December story is pre-recorded in all three languages. Other lines use Sarvam live, and fall back to the phone's own voice if it isn't available. Typing always works.
- **This is a prototype, not a Paytm product.** It doesn't use Paytm's logo or systems.

## How it is built

| Part | Tech |
| --- | --- |
| App and panel | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, a PWA for iPhone |
| Shared live demo | Supabase (Postgres and Realtime) |
| Money engine | Plain TypeScript rules, no AI (`lib/engine`) |
| Prediction models | Our own models (logistic regression and statistics), trained in TypeScript on simulated users and tested on separate ones (`ml/`, `lib/ai`) |
| Understanding sentences | Plain-code patterns first; Groq `openai/gpt-oss-120b` only for unusual wording |
| Speech | Sarvam text-to-speech and speech-to-text; Groq Whisper as the backup |
| Alerts | Web push, and email through Composio |
| Hosting | Vercel |

Run the tests with `npm test`. They never call the paid voice service.

## For developers

| Route | What it is |
| --- | --- |
| `/app` | Phone app (iPhone PWA, mobile-first) |
| `/panel` | Laptop control panel, drives the phone live |
| `/judge` | Results across the 200 simulated users |

The panel and phone stay in sync through **Supabase Realtime** (`sim_state`, `sim_events`, `sim_decisions` and `user_actions`).

```
app/            routes: /app, /panel, /judge, and the API routes in app/api
components/     phone, panel and AI-label components
lib/sim         scenario engine (simulated users, the story)
lib/engine      money engine (no AI)
lib/ai          prediction models and AI labels
lib/ask         Ask SafeDebit and Afford Check
lib/pay         payments by voice
lib/goals       savings goals
lib/voice       voice lines and clips
ml/             training and evaluation
supabase/       SQL to run once
public/voice*   pre-recorded voice clips
```

### Scenario engine

`simulate(scenario, simDate)` in `lib/sim` is a pure, seeded function that returns a user's full state on a date (balance, transactions, mandate outcomes, upcoming dues). The phone and the panel both call it with the shared `sim_state`, so they always agree. `sim_state.scenario_id` holds `"<scenarioId>@<YYYY-MM>"` to pin the demo month.

- 12 demo scenarios (11 single-topic ones, plus `hero_demo`, card 12 and the default): `lib/sim/scenarios.ts` (each with persona, key dates and expected baseline outcome)
- The world here runs **without** SafeDebit: AutoPays bounce when the bank balance is short (₹500 illustrative charge, one retry after 3 days)
- `npm test` checks every scenario's expected outcome across 24 different demo months
- `npm run cohort` writes ~200 simulated users (9 months each) to `data/cohort/*.jsonl` (gitignored) and prints a summary

### Run locally (PowerShell)

```powershell
cd SafeDebit
npm install
Copy-Item .env.example .env.local   # then fill in your Supabase URL + anon key
npm run dev
```

Open http://localhost:3000/panel and http://localhost:3000/app.
To try it on your iPhone on the same Wi-Fi, use `npm run dev -- -H 0.0.0.0` and open `http://<laptop-ip>:3000/app`. Installing as a PWA and the service worker need HTTPS, so use the Vercel URL for that.

#### Supabase

Run `supabase/schema.sql` once in **Supabase Dashboard → SQL Editor → New query → Run**. It creates the tables, seeds the single `sim_state` row, enables Realtime on both tables and adds **demo-only** open RLS policies.

### Deploy (Vercel CLI)

```powershell
npx vercel login                 # once
npx vercel link                  # once: creates/links the project
npx vercel env add NEXT_PUBLIC_SUPABASE_URL production
npx vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY production
npx vercel --prod                # deploy to production
```

Re-deploy any time with `npx vercel --prod`.

### Install on iPhone

1. Open **Safari** (it must be Safari) and go to `https://<your-vercel-url>/app`.
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Launch **SafeDebit** from the home screen. It opens full screen with no browser bar.
4. Tap **Turn on voice alerts** once per launch (iOS blocks sound until you tap).

### Money engine (no AI)

All money decisions are plain deterministic code in `lib/engine` (no AI); every limit lives in `lib/engine/config.ts`. Regulatory numbers there are illustrative and must be checked against the latest RBI rules.

- `simulate(scenario, date, "off" | "on")`: the ON world copies OFF exactly until the user switches SafeDebit on, then AutoPays run from a wallet reserve that is topped up when income lands (never below a ₹2,000 living floor)
- `Forecaster` interface (`lib/engine/forecast.ts`); `RuleForecaster` only knows declared mandates and the usual pay day. Phase 4 plugs in the AI forecaster
- Least-damage plan (pause SIP/subscription, move a date), a small Postpaid bridge (pays the biller directly, ₹49 illustrative fee, repaid from the next income, Key Fact Statement), and a safe-EMI check for new AutoPays
- Run `supabase/phase3.sql` once to enable the OFF/ON switch and phone decisions (`sim_decisions`)
- `npm run report` prints OFF vs ON per scenario; `npm run impact` runs the 200-user cohort and writes `data/results/phase3_rule_forecaster.json`

### AI models

`lib/ai` holds four AI parts behind the same `Forecaster` interface as the rules. They only make predictions with a confidence; every money move is still the deterministic Phase 3 engine. AI is now the default forecaster for the ON world, and the panel's **Forecaster: Rules / AI** switch compares the two live. Run `supabase/phase4.sql` once to enable that switch.

| Part | File | What it predicts |
| --- | --- | --- |
| Hand-paid commitment detector | `detectCommitments.ts` | regular UPI-to-person payments with no mandate (rent, house help, money home), with a reason line; the phone asks "Is this your rent?" (`confirm_commitment`) |
| Due amounts | `forecastDues.ts` | P50 / P90 per due; seasonal electricity; yearly dues from the last payment |
| Income | `forecastIncome.ts` | pay day and chance of a late salary; P25 / P50 weekly or daily income for gig and shop users |
| Failure risk | `riskModel.ts` | chance an AutoPay fails if nothing is done, scored 7, 3 and 1 day(s) before the due date |

Training is TypeScript (`ml/`), so the same feature code runs in training and in the app. The trained model is plain JSON (`lib/ai/model.json`).

- `npm run train`: fits on **train users (70%, fixed seed), months 1-6 only**
- `npm run eval`: scores on **test users (30%), months 7-9**, against rule baselines, including a messy-data check of the detector. It also runs the cohort through OFF / ON (rules) / ON (AI) and writes `data/results/phase4_ai.json`

The scenario users and the demo month are never used in training.

### Voice, Ask SafeDebit, real alerts, judge view

- **Phone** (`/app`): Paytm-style palette, navy header, four real tabs (Home, SafeDebit, History, Settings), skeleton loaders, sliding toasts, press effects, Indian number format everywhere.
- **Voice alerts** (Sarvam `bulbul` TTS via `GET /api/tts`, cached by text and language at the server, CDN and browser). They are hand-written templates in English, Kannada and Hindi (`lib/voice/templates.ts`), with the engine's exact numbers inserted last.
- **Where the voice comes from** (`lib/voice/client.ts`): 1. ready-made clips in `public/voice` for every line of the hero story (`lib/voice/heroLines.ts`, December 2026, English, Kannada and Hindi); 2. Sarvam live for any other line; 3. the phone's own voice if Sarvam fails, in the chosen language or else in English. It never shows an error. A test fails if a hero line changes and has no clip.
- **Speech to text** (`lib/server/speech.ts`): Sarvam, then Groq `whisper-large-v3` in the language from Settings.
- **Automated runs never call Sarvam** (credits are limited): `scripts/block-sarvam.mjs` is loaded by Vitest, and `scripts/herotest.mjs` blocks `/api/tts`.
- **Ask SafeDebit** (`POST /api/ask`): Sarvam `saarika:v2.5` speech-to-text (auto language) → Groq `openai/gpt-oss-120b` picks one deterministic tool (`lib/ask/tools.ts`: `canISpend`, `nextDues`, `willDuePass`, `reserveStatus`) → the engine computes → the LLM phrases it. An answer that drops or changes a number is replaced by the exact template answer.
- **Real alerts** (`POST /api/alerts/dispatch`): web push to the installed iPhone app (VAPID, `public/sw.js`) and email via the Gmail account connected in Composio Connect (server-side MCP client, consumer key in `x-consumer-api-key`), each alert sent once (`alert_log`). Off unless the panel's **Send real alerts** is On. Needs `supabase/phase5.sql`.
- **Judge view** (`/judge`): projector page built from `data/results/phase4_ai.json`.
- Server-only env vars: `SARVAM_API_KEY`, `GROQ_API_KEY`, `COMPOSIO_API_KEY`, `ALERT_EMAIL_TO`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Public: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.

### Spending pace alert

A friendly heads-up when someone spends much faster than their own normal pattern. It only informs: it is computed after the money engine has finished (`paceEvents` in `lib/sim`), so it cannot change a transaction, the reserve or an offer.

- `lib/ai/spendingPace.ts` learns cumulative shopping, food and travel spend by day of the income cycle (up to 6 past cycles) and alerts above P75 **and** 1.6x the median, from day 8, when the extra is at least 10% of monthly income. It repeats in a cycle only if the ratio grows another 30%. People paid weekly or daily use the calendar month as their cycle.
- The text is a fixed template in English, Kannada and Hindi (`paceText`); no language model is involved. "Left for everyday spending" uses the same rule as Ask SafeDebit.
- Shown only with SafeDebit ON and Forecaster: AI. Goes out by voice, push and email like the other alerts.
- `npm run eval:pace` compares it with a fixed rule on test users and writes `data/results/phase6_pace.json` (add `-- --train` for the train-user sweep used to pick the 10%).

### Insights, voice payments, savings goals

Run `supabase/phase7.sql` once (table `user_actions`). The language model only turns a sentence into a tool call; every sum, match, safety check and money movement is plain code.

- **User actions** (`lib/actions/types.ts`): payments, splits, goals and category corrections are rows in `user_actions`. Both engines replay them at the end of their day, so the phone, the panel and the server compute the same world. `lib/sim/golden.test.ts` holds 240 fingerprints recorded before Phase 7: with no actions, nothing changed.
- **Categories** (`lib/ai/categorize.ts`): payee name, channel, AutoPay type and the AI's detected rent. The simulator's own label is never used. Corrections apply to that payee and survive Restart story.
- **Insights** (`lib/ai/insights.ts`): this income cycle against the median of the user's own past cycles at the same day.
- **Spending questions** (`lib/ask/spending.ts`): `spendByCategory`, `compareSpending`, `topMerchants`, `transactionsFor`, `showPayments`. `keepSubject` fills in what a follow-up leaves out. An answer with any number the engine did not produce is replaced by the exact template.
- **Payments** (`lib/pay/resolve.ts`, `components/phone/PayFlow.tsx`): only people and companies already in the history can be paid; a near match is always asked about; an amount not in the user's own words is dropped and asked for. Using kept money needs a second confirmation, and the engine refuses more than was agreed (`allowKept`). The PIN is a demo PIN shown on screen; it is never sent or stored.
- **Goals** (`lib/goals/plan.ts`): a wallet bucket. "Safe to save" is at most half of what is safe to spend, once per income cycle, only when the reserve is full.
- **Never stuck on a rate limit** (`lib/ask/understand.ts`): Groq's free tier allows 8,000 tokens a minute, about 5 questions. So common sentences in English, Hindi and Kannada are understood by plain code first (`lib/ask/parse.ts`) and never reach Groq. Only other wording does. Those replies are cached per question and simulated date. `GROQ_API_KEY_2` (optional, same places as the first key) takes over when the first key is busy. If both are busy, the phone shows an example of what to ask, not an error. Patterns must match the whole sentence, so "Don't send…" or "…tomorrow" is never guessed.

### Priya's story (`hero_demo`)

`hero_demo` ("12. Priya: the full story") shows every feature in one month. Script: [DEMO.md](DEMO.md). Only Priya's inputs are set in `scenarios.ts`; the story days and captions in `lib/sim/story.ts` are read from the finished run, so they cannot drift from the engine. `lib/sim/story.test.ts` checks every moment in the current month, the next two and all of 2026-2027.

One input exists because of an engine rule: on the EMI day the engine uses bank money down to ₹2,000 before it uses a bridge, so ₹12,000 rent cannot be paid the next day from what is left. A friend (Sneha R) repays ₹10,400 on the 6th, in all three worlds. With AI the kept-aside ₹2,000 makes up the rest; with Rules it has been spent and the rent fails.

#### Every button

##### Phone, header and navigation
| Element | What it does |
| --- | --- |
| Profile circle / name | Opens the Settings tab |
| Bottom nav: Home, SafeDebit, History, Settings | Switches tab (active tab in blue) |

##### Phone, Home tab
| Element | What it does |
| --- | --- |
| SafeDebit hero card | Opens the SafeDebit tab |
| Offer cards: Accept / Decline, Yes / No, Approve / Cancel | Writes the decision to `sim_decisions`; the panel continues if it was waiting |
| Spending heads-up: Got it | Hides the card on this phone. Nothing is sent or blocked |
| Spending heads-up: Show my spending | Opens History on Debits since the last income; tap the date chip to see all dates |
| Open settings (when SafeDebit is off) | Opens Settings |
| History (balance card) | Opens the History tab |
| Pay by voice | Opens the pay sheet: mic, text box and examples. Always confirms before paying |
| Safe to save: Approve / Skip | Moves the amount to the goal, or hides the card until the next income |
| Turn on voice alerts | Unlocks iPhone audio; spoken alerts start |
| Tiles: SafeDebit, Upcoming dues | Open the SafeDebit tab |
| Tile: Ask SafeDebit | Opens the SafeDebit tab, scrolled to Ask |
| Tile: History | Opens the History tab |
| Tiles: Scan & Pay, To Mobile, Recharge, Pay Bills | Open a "Not part of this prototype" sheet; OK closes it |

##### Phone, SafeDebit tab
| Element | What it does |
| --- | --- |
| Turn on SafeDebit (when off) | Sets `safedebit_on` for the shared demo |
| Suggestion chips | Ask that question |
| Mic | First time: explains, then iPhone asks for permission. Tap to record, tap again to send |
| Text box + send | Asks a typed question |

##### Phone, History tab
| Element | What it does |
| --- | --- |
| Filters: All, Credits, Debits, AutoPay, Failed | Filter the list |
| Show more | Loads older transactions |

##### Phone, Settings tab
| Element | What it does |
| --- | --- |
| SafeDebit switch | Turns SafeDebit on or off for this user (shared with the panel) |
| English / ಕನ್ನಡ / हिन्दी | Voice and Ask language for this scenario (default: the persona's language) |
| Voice alerts switch | On: unlocks audio. Off: stops speaking |
| Test voice alert | Speaks the reserve amount in the chosen language |
| Notifications switch / Enable notifications | Asks iPhone permission, subscribes to web push, saves the subscription; off unsubscribes |
| What SafeDebit reads and moves: Open | Plain-language consent sheet; I understand and agree records consent on this device |

##### Panel (`/panel`)
| Element | What it does |
| --- | --- |
| SafeDebit OFF / ON | Switches both screens' world |
| User decisions: Ask on phone / Auto-accept | Whether offers wait for the phone |
| Forecaster: Rules / AI | Switches the forecaster on both screens |
| Send real alerts: Off / On | Enables real push and email sends |
| Ping phone | Realtime ping toast on the phone |
| 12 scenario cards | Load a scenario at day 1 and clear its decisions |
| Next moment ⏭ (hero scenario) | Jumps to the next numbered story day, then month end. Stops at a phone decision |
| ↺ Restart story (hero scenario) | Back to day 1, clears decisions and the sent-alert log, keeps every switch. The phone speaks its lines again |
| −1 / +1 / +7, Play / Pause | Move the simulated date (and dispatch alerts if real alerts are on) |
| Timeline days, chart click | Jump to that day |
