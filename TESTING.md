# SafeDebit: hands-on test guide

Laptop: **https://safedebit.vercel.app/panel** (the control panel). Open **/judge** from the panel.
iPhone: the **SafeDebit** app on your Home Screen (installed from Safari at https://safedebit.vercel.app/app).

All scenarios run in the current month (December 2026). "Day 5" means 5 December.

---

## Part 1. What works right now

**Phone app (/app)**
1. Installs on iPhone from Safari as a full-screen app with its own icon.
2. Stays in sync with the laptop panel within about a second (Supabase Realtime).
3. Has four tabs: Home, SafeDebit, History and Settings.
4. Home shows the bank balance, the amount kept safe, the next due, quick action tiles and offer cards.
5. Offer cards: bridge offer with a Key Fact Statement, pause-a-SIP suggestion, move-a-date suggestion, "Is this your rent?" and Safe EMI check. Each has two buttons.
6. A green toast "Paid from your SafeDebit reserve" pops up when an AutoPay is paid from the reserve.
7. The SafeDebit tab shows the reserve, upcoming dues for the next 30 days, regular payments found by the AI, bridge history and Ask SafeDebit.
8. The History tab has the transaction list with All, Credits, Debits, AutoPay and Failed filters, plus Show more.
9. The Settings tab has the SafeDebit switch, language (English, Kannada, Hindi), voice alerts switch, Test voice alert, notifications switch and the consent sheet.
10. The Scan & Pay, To Mobile, Recharge and Pay Bills tiles open a "Not part of this prototype" sheet.

**Control panel (/panel)**
11. SafeDebit OFF/ON switch changes the world on both screens.
12. User decisions switch: Ask on phone (offers wait for your tap) or Auto-accept.
13. Forecaster switch: Rules or AI.
14. Send real alerts switch: Off or On (real push and Gmail).
15. 12 scenario cards: each loads its person at day 1 and clears old decisions. Card 12, Priya, is the full story (Group M), with Next moment and Restart story buttons.
16. −1, +1, +7 and Play/Pause move the date; you can also click a day in the timeline or in the chart.
17. OFF → ON comparison tiles: AutoPays failed, EMI/insurance failed, bounce charges, bridges used, spending held back.
18. Timeline with coloured dots per event and a failure risk % under each due date (ON only).
19. Balance chart for the month (bank balance, plus reserve when ON).
20. Selected-day box: balance, reserve, failures in red, SafeDebit events and that day's transactions.
21. Detected commitments: hand-paid payments the AI found, with a confidence score and status.
22. "⏸ Waiting for the phone…" pauses the timeline until you answer on the iPhone.
23. "Real alerts sent" log, Ping phone button and the Realtime connected badge.

**Judge view (/judge)**
24. Projector page with the cohort results: failure rate, bounce charges, Rules vs AI, risk model and rent detector.

**Voice**
25. Spoken alerts in English, Kannada or Hindi (Sarvam voice), with the engine's exact numbers.

**Ask SafeDebit**
26. You can type a question or tap a suggestion chip. The AI picks a tool, the engine does the maths and the AI phrases the answer.
27. You can ask by voice (mic button, any of the three languages). The answer is shown and spoken.

**Real alerts**
28. Push notifications reach the iPhone, even with the app closed, in the phone's language.
29. Gmail alerts reach the alert email address for "AutoPay may fall short" and for the bridge offer with its Key Fact Statement.

**Spending heads-up**
30. A friendly card, voice line, push and email when spending runs far ahead of the user's own usual pace. It only informs and never blocks anything.

**Insights, voice payments and goals (Group N)**
31. Insights on the SafeDebit tab: this income cycle by category, next to the user's own usual, and safe to spend until payday.
32. Ask about past spending, with follow-up questions. Correct a category from History.
33. Pay a person, pay a bill or split a bill by voice: confirmation, a warning before kept money is used, and a demo PIN.
34. Savings goals in the wallet, filled only after dues are covered and only when you approve.

**AI badges (Group O)**
35. A purple **AI** chip wherever an AI model did the work, with a "Why?" sheet, and a grey **Rule** chip where plain rules did.
36. An AI activity strip on the panel, and a switch to hide all labels.

---

## How to read each test

- **Start:** the device, page, scenario and switches to set before you begin.
- **Do:** one action per line.
- **Pass:** what you should see or hear.
- **If not:** what it probably means, and what to send me.

**The four switches** are at the top of the panel: **SafeDebit OFF/ON**, **User decisions**, **Forecaster** and **Send real alerts**.

**Standard clean state.** Most groups start from this:
1. On the panel, set **SafeDebit ON**, **Ask on phone**, **AI** and **Send real alerts: Off**.
2. Click the scenario card you need. It goes to day 1 and forgets old Accept/Decline answers.
3. On the iPhone, swipe the SafeDebit app away and open it again. This resets what it has already spoken.

---

## Group A. Install and connection

**Reset:** use the standard clean state with **3. Meena**.

### A1. App opens full screen
- **Start:** iPhone home screen.
- **Do:**
  - Tap the SafeDebit icon.
- **Pass:** it opens with no Safari bar. There is a navy header with "Prototype for Paytm Build for India", Meena's name, and four tabs at the bottom.
- **If not:** if you see the Safari address bar, it was opened in Safari rather than from the icon. Reinstall it: Safari → Share → Add to Home Screen. If the screen stays blank or spins, send me a screenshot.

### A2. Panel is live
- **Start:** laptop, /panel.
- **Do:**
  - Look at the top right of the header.
- **Pass:** a green badge says **● Realtime connected**.
- **If not:** "Connecting…" or "Realtime error". Refresh the page. If it stays that way, tell me the badge text.

### A3. Ping reaches the phone
- **Start:** both screens open.
- **Do:**
  - On the laptop, click **Ping phone**.
- **Pass:** within about a second the phone shows a toast saying "Hello from the control panel 👋".
- **If not:** the sync is broken. Tell me "ping didn't arrive" and what A2 showed.

### A4. Date sync
- **Do:**
  - On the laptop, click **+1** twice.
- **Pass:** the panel date reads Thu 3 December. The phone's balance and cards update at the same moment.
- **If not:** tell me which screen was on which date.

---

## Group B. The 11 scenarios, OFF vs ON

**Reset before each scenario:**
1. Click the scenario card.
2. Set **SafeDebit OFF**.
3. Make sure Ask on phone, AI and Send real alerts Off are still set.

Each test has two parts: first the OFF world (what happens without SafeDebit), then the ON world.

**The same steps every time:**
- **OFF:**
  - Click **SafeDebit OFF**.
  - Click the scenario card (day 1).
  - Click the failure day in the timeline row.
  - Read the red box in the selected-day panel.
- **ON:**
  - Click **SafeDebit ON**.
  - Click the scenario card again (day 1, decisions cleared).
  - Click **▶ Play** (one day per second).
  - When the panel shows **⏸ Waiting for the phone…**, answer the card on the phone as listed.
  - Play continues by itself after you answer.
  - Let it run to the end of the month.

**Pass in every scenario:**
- The OFF → ON tiles show the numbers listed below.
- On the phone, the card appears on the listed day.
- After you tap, the card shows ✓ Accepted or ✓ Yes, and the panel stops waiting.

**If not, in every scenario:** tell me the scenario number, the day, and what the tile or card showed instead.

### B1. Asha: A normal month
- **OFF:** nothing fails. AutoPays failed is 0, bounce charges ₹0.
- **ON:**
  - Day 1, phone card: "We found a regular payment: ₹12,000 to Lakshmamma K … Is this your rent?" Tap **Yes**.
  - End of month: still 0 failed. EMI ₹6,500 on the 10th and SIP ₹3,000 on the 15th are paid from the reserve, with a green "Paid from your SafeDebit reserve" toast each time.

### B2. Ravi: Runs out early
- **OFF:**
  - Day 20: red box "✕ AutoPay failed: EMI … Needed ₹7,200".
  - Insurance also fails on the 28th.
  - Tiles: 2 failed, ₹1,000 bounce charges.
- **ON:**
  - No phone cards.
  - The reserve fills on payday (day 1), and the EMI on day 20 is paid from it.
  - Tiles: 0 failed, ₹0 bounce charges. Spending held back is about ₹8,128.

### B3. Meena: Salary is late
- **OFF:**
  - Day 5: EMI ₹8,000 fails, because the balance is about ₹2,100.
  - The retry on day 8 succeeds after the salary arrives on day 7.
  - Tiles: 1 failed, ₹500 bounce charges.
- **ON:**
  - Day 2, phone card **Bridge offer**: ₹7,000 paid directly to Sahyog Finance, fee ₹49, total repayable ₹7,049, with a Key Fact Statement. Tap **Accept**.
  - Day 5: the EMI is paid (reserve plus bridge).
  - Day 7: "Bridge of ₹7,049 repaid".
  - Tiles: 0 failed, ₹0 bounce charges, 1 bridge used.

### B4. Arjun: Dues cluster together
- **OFF:**
  - Day 23: insurance ₹2,400 fails.
  - Day 24: SIP ₹5,000 fails.
  - Tiles: 2 failed, ₹2,000 bounce charges.
- **ON:**
  - Day 1, phone card: rent ₹14,000 to Prakash Hegde, "Is this your rent?" Tap **Yes**.
  - Days 22–24: all three dues are paid.
  - Tiles: 0 failed.

### B5. Kavya: A big yearly bill
- **OFF:**
  - Day 12: the yearly premium ₹14,500 fails.
  - Tiles: 1 failed, ₹1,000 bounce charges.
- **ON:**
  - Day 1, phone card: ₹2,500 to Shanthamma, "Is this your house help?" Tap **Yes**.
  - Day 15, phone card **Suggestion: pause SIP**: "Pause your ₹199 subscription (Netflix) for this month…" Tap **Accept**.
  - Tiles: 0 failed.

### B6. Suresh: Rent paid by hand
- **OFF:**
  - Day 8: EMI ₹6,000 fails, because the ₹15,000 rent went out by hand on the 4th.
  - Tiles: 1 failed, ₹1,000 bounce charges.
- **ON:**
  - Day 1, two phone cards:
    - Rent ₹15,000 to Venkatesh Rao. Tap **Yes**.
    - House help ₹4,000 to Savitha M. Tap **Yes**.
  - Day 4: rent goes through. Day 8: EMI goes through.
  - Tiles: 0 failed.

### B7. Neha: Refund stuck in transit
- **OFF:**
  - Day 20: EMI ₹7,500 fails.
  - Tiles: 1 failed, ₹1,000 bounce charges.
- **ON:**
  - Day 1, phone card: rent ₹10,000 to Sunita Kulkarni. Tap **Yes**.
  - Day 20: the EMI is paid without waiting for the ₹3,000 refund (it lands on day 26).
  - Tiles: 0 failed.

### B8. Imran: Irregular gig income
- **OFF:**
  - Day 6: the rent transfer to Shabana Begum fails.
  - Day 15: the two-wheeler EMI ₹5,500 fails.
  - Tiles: 1 AutoPay failed, ₹1,000 bounce charges.
- **ON:** four phone cards, answered in order.
  - Day 1: rent ₹6,000 to Shabana Begum. Tap **Yes**.
  - Day 2, **Suggestion: move date**: "…you'll have only about ₹2,270 until your income on 7 Dec. Pay on 7 Dec instead?" Tap **Accept**.
  - Day 12, **Bridge offer** of ₹3,100 to Sunrise Auto Loans, fee ₹49. Tap **Accept**.
  - Day 17, **Suggestion: pause SIP**, ₹1,000 Arka Mutual Fund. Tap **Accept**.
  - End of month: tiles show 0 failed and 1 bridge. On day 21 the bridge is repaid.

### B9. Rahul: New AutoPay request
- **OFF:** nothing fails. Day 9 is just a "new AutoPay requested" event.
- **ON:**
  - Day 1: rent ₹8,000 to Girish Kumar. Tap **Yes**.
  - Day 9, **Safe EMI check** card: ₹6,800/month to PhoneKart is **not safe**, and a safe EMI is up to ₹3,100. It explains the income floor of ₹32,000 and ₹14,000 already committed. Tap **Cancel**.
  - The card shows ✕ Cancelled.

### B10. Divya: Short at month end
- **OFF:**
  - Day 28: EMI ₹8,500 fails.
  - Tiles: 1 failed, ₹1,000 bounce charges.
- **ON:**
  - SafeDebit only switches on on day 27. The panel header says "SafeDebit on from 27 Dec", so days 1–26 look the same as OFF.
  - Tip: click day 26 in the timeline, then press Play.
  - Day 27, two cards:
    - Rent ₹11,000 to Mohan Das. Tap **Yes**.
    - **Bridge offer** ₹2,200 to Griha Finance, fee ₹49. Tap **Accept**.
  - Day 28: the EMI is paid.
  - The timeline runs into January (marked with ′). On 1 January the bridge is repaid from salary.
  - Tiles: 0 failed, 1 bridge.

### B11. Karthik: Too risky to bridge
- **OFF:**
  - Day 18: EMI fails.
  - Tiles: 1 failed, ₹1,000 bounce charges.
- **ON:**
  - SafeDebit switches on on day 15. Click day 14, then Play.
  - Day 15: rent ₹5,000 to Nagaraj Shetty. Tap **Yes**.
  - The day-15 panel box says "bridge not eligible: 2 failed debits in the last 60 days".
  - Day 18: the EMI goes through.
  - Day 23, **Suggestion: move date**: move the ₹700 insurance from 25 Dec to 29 Dec, no bridge. Tap **Accept**.
  - Tiles: 0 failed, 0 bridges.

### B12. Decline and Auto-accept (short)
- **Decline:**
  - In B3 (Meena) ON, on day 2 tap **Decline** instead of Accept.
  - **Pass:** the card shows ✕ Declined, the panel continues, and the EMI on day 5 fails (no bridge).
- **Auto-accept:**
  - Set **Auto-accept**, click Meena, then Play.
  - **Pass:** the panel never waits, and the bridge is accepted automatically.
  - Set **Ask on phone** again when done.

---

## Group C. AI features

**Reset:** use the standard clean state.

### C1. Rent detection (AI finds hand-paid rent)
- **Start:** scenario **6. Suresh**, SafeDebit ON, **AI**, day 1.
- **Do:**
  - Look at the **Detected commitments · Suresh** box at the bottom of the panel.
  - On the phone, open the **SafeDebit** tab and scroll to **Regular payments we found**.
- **Pass:**
  - The panel lists Venkatesh Rao (rent) and Savitha M (house help), each with a % score, a reason line, and the status "Waiting for the phone".
  - The phone shows the same two.
  - After you tap **Yes** on Home, the status becomes "Confirmed · kept aside".
- **If not:** if "None found" shows, tell me the forecaster setting and the scenario.

### C2. Tap No on a rent card
- **Do:**
  - Click Suresh again (day 1).
  - Tap **No** on the Venkatesh Rao card.
- **Pass:** the panel status says "User said no · ignored".

### C3. Rules vs AI: rules can't see rent
- **Start:** scenario **8. Imran**, SafeDebit ON, **Auto-accept**.
- **Do:**
  - Set **Forecaster: Rules**.
  - Click Imran.
  - Click day 6 in the timeline.
- **Pass (Rules):**
  - The Detected commitments box says "The rule forecaster cannot see hand-paid commitments".
  - On day 6 the transfer to Shabana Begum ₹6,000 is marked FAILED.
  - On the phone, SafeDebit tab: "Switch the forecaster to AI to find hand-paid payments like rent."
- **Then:**
  - Set **Forecaster: AI**.
  - Click day 6 again.
- **Pass (AI):** the rent is no longer failed. Shabana Begum is listed as found, and the rent is moved to the 7th.
- **If not:** tell me what day 6 showed in each mode.

Set **Ask on phone** again when done.

### C4. Failure risk %
- **Start:** **3. Meena**, ON, AI, day 1.
- **Do:**
  - Look under day 5 in the timeline.
- **Pass:** a red or amber % badge appears (the chance the EMI fails if nothing is done). Hover over it to see the text.

---

## Group D. Safe EMI check

**Reset:** use the standard clean state with **9. Rahul**.

### D1. Unsafe new AutoPay
- **Do:**
  - Tap **Yes** on the day-1 rent card.
  - On the laptop, click day 9 (or press Play).
- **Pass:**
  - The phone shows the **Safe EMI check** card for ₹6,800/month to PhoneKart, marked "not safe", with "a safe EMI is up to ₹3,100".
  - The panel's day-9 box shows "autopay check result".
- **Then:**
  - Tap **Approve** in one run.
  - Click Rahul again, go to day 9, and tap **Cancel** in another run.
- **Pass:** the card shows ✓ Approved or ✕ Cancelled.

---

## Group E. Voice alerts in English, Kannada and Hindi

**Reset:** use the standard clean state with **3. Meena**. Turn the iPhone's silent switch **off** and set the volume up.

### E1. Unlock voice
- **Do:**
  - On the phone, Home tab, tap **Turn on voice alerts**.
- **Pass:** the button disappears or turns into "on". Nothing should play yet.
- **If not:** you see "Couldn't turn on sound". Check the silent switch and tap again.

### E2. Test voice in each language
- **Do:**
  - Settings tab → tap **English**.
  - Tap **Test voice alert (English)**.
  - Repeat with **ಕನ್ನಡ** and with **हिन्दी**.
- **Pass:** each time you hear a spoken line about the reserve amount, in that language.
- **If not:** a "Voice unavailable" toast appears. Tell me the language and the toast text.

### E3. Spoken alert on a real event, in Kannada
- **Do:**
  - Settings → **ಕನ್ನಡ**.
  - Laptop: click Meena (day 1), then **+1**.
- **Pass:** on day 2 the phone speaks the shortfall alert and then the bridge offer in Kannada. The bridge line includes 7,000, 49 and 7,049.
- **Note:** each line is spoken only once per app session. To hear it again, swipe the app away, reopen it and tap Turn on voice alerts.

### E4. English and Hindi on events
- **Do:**
  - Set **English** in Settings.
  - Swipe the app away and reopen it. Tap Turn on voice alerts.
  - Click Meena, then +1.
- **Pass:** the same alerts, in English.
- Repeat with **हिन्दी**.

### E5. Voice off
- **Do:**
  - Settings → turn the **Voice alerts** switch off.
  - Click Meena, then +1.
- **Pass:** nothing is spoken. You may hear only a chime when an AutoPay is paid.

At the end of the group, set the language back to the persona default: for Meena, Kannada.

---

## Group F. Ask SafeDebit

**Reset:** use the standard clean state with **2. Ravi**. Click day 12 on the laptop. Settings language: **English**.

### F1. Suggestion chip
- **Do:**
  - Phone → **SafeDebit** tab, scroll to **Ask SafeDebit**.
  - Tap "Can I spend ₹3,000 on shopping this weekend?"
- **Pass:**
  - "SafeDebit is checking your numbers…" shows, then a yes or no answer that names ₹3,000 and the amount you can safely spend.
  - It is spoken if voice is on.

### F2. Other chips
- **Do:**
  - Tap "Will my EMI go through this month?"
  - Tap "How much is kept safe for my dues?"
- **Pass:**
  - The EMI answer says yes and mentions ₹7,200.
  - The reserve answer gives a ₹ amount matching "Kept safe for your dues" on the same tab.

### F3. Typed question
- **Do:**
  - Tap the text box ("Or type a question"), type `what are my next dues`, and tap send.
- **Pass:** it lists the upcoming dues with amounts and dates, including the EMI ₹7,200 on 20 Dec.

### F4. Voice question, first time
- **Do:**
  - Tap the mic ("Ask by voice").
  - A sheet "Use your microphone?" explains. Continue, then tap **Allow** on the iPhone prompt.
- **Pass:** the button changes to "Listening… tap to send".

### F5. Voice question in English, Kannada and Hindi
- **Do:**
  - Tap the mic and say "Can I spend two thousand rupees today?"
  - Tap again to send.
  - Then try one question in Kannada and one in Hindi. The same tab works; the speech language is detected automatically.
- **Pass:** your words appear as a question, followed by a correct answer with ₹ amounts. The answer is in the language set in Settings.
- **If not:** "Something went wrong" appears. Tell me what you said and whether the question text appeared at all.

### F6. Ask with SafeDebit OFF
- **Do:**
  - Laptop: **SafeDebit OFF**.
  - Phone SafeDebit tab.
- **Pass:** the tab says "Turn it on to keep money aside…" and shows a **Turn on SafeDebit** button. Tap it.
- **Pass:** the panel flips to ON on its own.

---

## Group G. Push notifications (iPhone)

**Reset:**
1. Use the standard clean state with **3. Meena**.
2. Then set **Send real alerts: On** on the panel (the switch turns red).
3. Close the SafeDebit app fully, so you can test that alerts arrive while it's closed.

Each alert is sent **once only**. If you want to repeat a push or Gmail test, tell me "clear the alert log for scenario N" and I'll reset it.

### G1. Notifications switch
- **Do:**
  - Open the app → Settings → **Notifications**.
  - If it says "Notifications off", tap the switch or "Enable notifications" and allow.
- **Pass:** it says "On: alerts arrive even when the app is closed".
- **Then:** close the app.

### G2. Shortfall and bridge push
- **Do:**
  - Laptop: click **+1** (Meena goes to day 2).
- **Pass:**
  - Within about 10 seconds the iPhone lock screen shows two **SafeDebit** notifications, in Kannada (your phone's language setting): "an AutoPay may fall short" and the bridge offer.
  - The panel shows a **Real alerts sent** box with ✓ push: shortfall predicted, bridge offered.
- **If not:**
  - If the panel shows ✕ with a message, tell me that message.
  - If the panel shows ✓ but nothing arrived on the phone, check Settings → Notifications → SafeDebit on the iPhone and tell me.

### G3. Tap a notification
- **Do:**
  - Tap one of the notifications.
- **Pass:** the SafeDebit app opens.

### G4. Paid-from-reserve push
- **Do:**
  - Open the app and tap **Accept** on the bridge.
  - Close the app.
  - Laptop: click day 5.
- **Pass:** a push says the EMI ₹8,000 was paid (including the ₹7,000 bridge part).

### G5. "Regular payment found" push
- **Do:**
  - Click scenario **6. Suresh** (day 1).
  - Click the **day 1** cell in the timeline. This sends the alerts for the selected day.
- **Pass:** a push about rent ₹15,000 to Venkatesh Rao.

---

## Group H. Gmail alerts

**Reset:**
1. Use the standard clean state with **3. Meena**.
2. Set **Send real alerts: On**.
3. If you already did G2, tell me "clear the alert log for scenario 3" first. Otherwise the alerts count as already sent.

### H1. Shortfall and Key Fact Statement emails
- **Do:**
  - Laptop: click **+1** (day 2).
  - Open Gmail for the alert email address on the phone or laptop.
- **Pass:** within about 30 seconds, two emails arrive:
  - **"SafeDebit: an AutoPay may fall short"**: EMI 8,000 to Sahyog Finance due 5 December, reserve short by 7,000.
  - **"SafeDebit: bridge offer and Key Fact Statement"**: 7,000 paid directly to Sahyog Finance, fee 49, total 7,049, repaid around 7 December, plus the lender. Both end with the simulated-data note.
- The panel's Real alerts sent box shows ✓ email: shortfall predicted and ✓ email: bridge offered.
- **If not:**
  - If the panel shows ✕ email with a message, tell me that message. It is usually a Composio connection problem.
  - If the panel shows ✓ but nothing arrived, check Spam and tell me.

**After this group:** set **Send real alerts: Off**.

---

## Group I. Every tab and button on the phone

**Reset:** use the standard clean state with **6. Suresh**, then click day 10 on the laptop.

### I1. Header and navigation
- **Do:**
  - Tap the profile circle or the name in the header.
- **Pass:** the Settings tab opens.
- **Do:**
  - Tap each bottom tab: Home, SafeDebit, History, Settings.
- **Pass:** the active tab turns blue each time.

### I2. Home tiles
- **Do:** on Home, tap each of these in turn:
  - The SafeDebit hero card
  - **Upcoming dues**
  - **Ask SafeDebit**
  - **History**
  - **Scan & Pay**, then tap OK
  - **To Mobile**, **Recharge** and **Pay Bills**
- **Pass:**
  - The hero card and Upcoming dues open the SafeDebit tab.
  - Ask SafeDebit opens the SafeDebit tab scrolled to Ask.
  - History opens the History tab.
  - Scan & Pay, To Mobile, Recharge and Pay Bills each show a "Not part of this prototype" sheet. OK closes it.

### I3. History filters
- **Do:**
  - History tab → tap **All**, **Credits**, **Debits**, **AutoPay** and **Failed** in turn.
  - Scroll down and tap **Show more (N older)**.
- **Pass:**
  - Credits shows only + amounts.
  - AutoPay shows EMIs and SIPs.
  - Failed shows no December rows (SafeDebit is ON).
  - Show more loads older rows.
- **Then:**
  - Laptop: **SafeDebit OFF**.
  - Phone: tap **Failed**.
- **Pass:** the failed EMI on 8 December appears. A "Bounce charge" row shows under **All** or **Debits**. Set **SafeDebit ON** again.

### I4. Settings: SafeDebit switch
- **Do:**
  - Settings → turn the **SafeDebit** switch off.
- **Pass:**
  - The phone says "SafeDebit is off" and "Off: AutoPays debit your bank directly".
  - The panel flips to **SafeDebit OFF**.
- **Then:** turn it back on.

### I5. Settings: language
- **Do:**
  - Tap English, then ಕನ್ನಡ, then हिन्दी.
- **Pass:**
  - The selected button is highlighted.
  - The Test voice alert button label changes to that language's name.

### I6. Settings: consent sheet
- **Do:**
  - Under "What SafeDebit reads and moves", tap **Open**.
  - Read the sheet.
  - Tap **I understand and agree**.
- **Pass:**
  - The sheet shows five sections: reads, works out, moves, never does without you, you stay in control.
  - After agreeing, the row says "You agreed on this device".

### I7. Notifications off and on
- **Do:**
  - Turn the Notifications switch off.
- **Pass:** it says "Notifications off".
- **Then:** turn it back on (needed for Group G).

---

## Group J. Panel buttons

**Reset:** use the standard clean state with **3. Meena**.

### J1. Date buttons
- **Do:**
  - Click **+7**, then **−1**, then **+1**.
- **Pass:** the date reads 8 Dec, then 7 Dec, then 8 Dec. The phone follows each time.
- **Note:** in Ask mode with the bridge unanswered, days after the 2nd are greyed out ("Waiting for a phone decision"). That is correct behaviour; tap Accept on the phone first.

### J2. Chart click
- **Do:**
  - Click anywhere on the balance chart.
- **Pass:** the panel jumps to that day.

### J3. Play and Pause
- **Do:**
  - Click **▶ Play**, wait 3 seconds, then click **❚❚ Pause**.
- **Pass:** the date moves forward one day per second, then stops.

### J4. Judge view address
- **Do:**
  - Open https://safedebit.vercel.app/judge in a new tab (the panel has no button for it).
- **Pass:** /judge opens in a new tab.

---

## Group K. Judge view

### K1. Read the page
- **Start:** laptop, **https://safedebit.vercel.app/judge**.
- **Pass:** you see these six sections.
  1. Header "SafeDebit: never let an AutoPay bounce" with "Prototype for Paytm Build for India".
  2. **AutoPays that fail on the first attempt:** 9% → 0.3%. **Bounce charges paid:** ₹3,50,000 → ₹9,000, across 200 simulated users.
  3. **Why AI, not just rules:** failed rent and hand-paid transfers are 357 without SafeDebit, 334 with Rules and 192 with AI. It also shows new failures caused by SafeDebit and the average reserve held.
  4. **Rent detector:** precision and recall on clean and messy data.
  5. **Spotting a failure before it happens:** three cards (7, 3 and 1 days before). The 3-day card is highlighted with "enough time to act".
  6. **Spending heads-up: personal pattern vs fixed rule** (see L9).
- The yellow footer reads "All results on simulated users…".
- **Do:**
  - Click **← Control panel**.
- **Pass:** it goes back to /panel.
- **If not:** if any number shows blank or NaN, tell me which section.

---

## Group L. Spending pace alert

**Reset:** use the standard clean state with **2. Ravi**. On the phone, Settings → language **English**.

This alert is only a friendly message. It never blocks a spend and never changes the reserve.

### L1. Heads-up appears for Ravi
- **Do:**
  - On the laptop, click day 7 in the timeline. No heads-up yet.
  - Click **+1** (day 8).
- **Pass:**
  - The phone Home tab shows a **Spending heads-up** card: "you've spent ₹16,385 on shopping, food and travel in 8 days, about 4.2 times your usual pace."
  - It says about ₹9,301 is left for everyday spending, and that EMI, SIP and insurance premium money is already kept safe. It ends with "Totally your call."
  - The card has two buttons only: **Got it** and **Show my spending**.
- **If not:** check that SafeDebit is ON and the forecaster is AI. Tell me the date and what the card said.

### L2. Panel shows it
- **Do:**
  - Stay on day 8 and look at the laptop.
- **Pass:**
  - Day 8 in the timeline has a yellow dot. The legend calls it **Spending heads-up**.
  - The selected-day box has a yellow line starting "spending heads-up".
  - The panel does not say "Waiting for the phone".
- **If not:** send me a screenshot of the timeline.

### L3. Show my spending
- **Do:**
  - On the phone card, tap **Show my spending**.
- **Pass:**
  - History opens on **Debits**, with a chip "Since your last income, 1 Dec ✕". Myntra ₹8,400 and Amazon ₹6,200 are in the list.
  - Tap the chip. Older months appear too.
- **If not:** tell me which filter was selected and the oldest date in the list.

### L4. Got it
- **Do:**
  - Go back to **Home** and tap **Got it**.
- **Pass:** the card disappears. The reserve and bank balance do not change.
- **Then:** click the Ravi card on the laptop, then day 8. The card is back.
- **If not:** tell me whether the card stayed, or any balance changed.

### L5. Hear it in three languages
- **Do:**
  - Home → **Turn on voice alerts**.
  - Click Ravi (day 1), then day 8. Listen.
  - Settings → **हिन्दी**. Listen. Then **ಕನ್ನಡ**. Listen.
- **Pass:** you hear the heads-up in each language, with the same amounts: 16,385 and 9,301.
- **If not:** tell me the language and any "Voice unavailable" text.

### L6. Quiet when the month is normal
- **Do:**
  - Click scenario **1. Asha** and tap **Yes** on the rent card.
  - Click **▶ Play** and let the month finish.
- **Pass:** no Spending heads-up card and no yellow dot all month.
- **If not:** tell me the day it appeared.

### L7. Off with Rules or with SafeDebit OFF
- **Do:**
  - Click Ravi, go to day 8, then set **Forecaster: Rules**.
  - Set **AI** again, then set **SafeDebit OFF**.
- **Pass:** the card and the yellow dot disappear both times.
- **Then:** set **SafeDebit ON** and **AI** again.
- **If not:** tell me which switch did not hide it.

### L8. Push and Gmail
- **Do:**
  - Click Ravi (day 1). Set **Send real alerts: On**. Close the app on the iPhone.
  - Click day 8 in the timeline.
- **Pass:**
  - The iPhone shows a SafeDebit notification with the heads-up.
  - Gmail gets **"SafeDebit: a friendly spending heads-up"**.
  - The panel's Real alerts sent box shows ✓ push and ✓ email: spending pace.
- **If not:** send me the red text in that box. Each alert is sent once, so to repeat it, tell me "clear the alert log for scenario 2".
- **Then:** set **Send real alerts: Off**.

### L9. Judge view
- **Do:**
  - Open **/judge** and scroll down.
- **Pass:** a box "Spending heads-up: personal pattern vs fixed rule" shows 25 of 84 against 5 of 84 warned in time, and 6 of 96 against 0 of 96 warned in a month that was fine.
- **If not:** tell me what the box shows.

The heads-up also appears for Arjun (day 10), Kavya (day 8), Neha (day 8) and Divya (day 27). That is expected: each is spending well above their own usual pace.

---

## Group M. Hero demo

**Start:** laptop on /panel, phone on Home. Set **SafeDebit ON**, **Ask on phone**, **AI**, **Send real alerts: Off**. Amounts below are for December 2026. Some change a little in other months.

### M1. The card and Restart
1. Click the last card, **12. Priya: the full story**.
2. **Pass:** the date is 1 December. The timeline has badges 1 to 10 on days 1, 2, 5, 6, 7, 9, 14, 15, 20, 21 and 22 (badge 8 is on both 15 and 20). 9 and 10 are optional. Pointing at a badge shows its label.
3. **Pass:** the panel says "Waiting for the phone…" and **Next moment ⏭** is greyed out.

### M2. Rent found (day 1)
1. On the phone, read the card "We found a regular payment: Paid ₹12,000 to Lakshmamma K… Is this your rent?". Tap **Yes**.
2. **Pass:** **Next moment ⏭** becomes clickable.

### M3. Bridge (day 2)
1. Click **Next moment ⏭**.
2. **Pass:** the phone offers a ₹8,500 bridge with a Key Fact Statement (₹49 fee, repay from the next income).
3. Tap **Accept**.

### M4. EMI and rent (days 5 and 6)
1. Click **Next moment ⏭**. **Pass:** green toast: ₹4,000 from the reserve and ₹4,500 by the bridge.
2. Click **Next moment ⏭**. **Pass:** the strip above the timeline says the ₹12,000 rent went through.
3. Set **Forecaster: Rules**. **Pass:** the strip turns red: the rent transfer FAILED.
4. Set **AI** again. **Pass:** the rent went through.

### M5. Salary (day 7)
1. Click **Next moment ⏭**.
2. **Pass:** "Bridge of ₹4,549 repaid from your income", and the reserve is ₹16,435.

### M0. What the AI learned from (any day)
1. On the panel, scroll below the balance chart. **Pass:** the table shows September, October and November next to December, with a pattern for salary, rent and spending.
2. On day 1, December says "Not yet" in every row. On day 14, the spending row for December is far above "Her normal is about ₹2,160".
3. Switch Forecaster to **Rules**. **Pass:** the patterns say "Not seen without the AI". Switch back to **AI**.

### M6. Afford Check (day 9)
Run it once for each way of asking. Click **↺ Restart story** and come back to day 9 to repeat it.
1. Click **Next moment ⏭**. **Pass:** the panel says "Waiting for Priya's question". The phone opens Ask SafeDebit: "Thinking of buying something big? Ask me if you can afford it."
2. **By voice** (uses a little Sarvam credit): tap the mic, say "Can I buy a new phone on EMI of ₹8,900 a month?", tap again. **Pass:** "Not safe", 20% of income, safe EMI up to ₹2,300, chips **AI understood your question** and **Rule: Afford Check maths**, and the answer is spoken.
3. **By chip:** tap **Can I buy a new phone on EMI?** **Pass:** it asks "How much is the phone, or what's the EMI?" Tap **₹8,900 a month**. **Pass:** the same answer. The question chip says **Rule: known sentence**, because no AI was needed.
4. **Typed, one-time price:** tap **Ask something else** and type "Can I spend ₹30,000 on a new phone?" **Pass:** "Not safe", what it would use, and the most that is safe to spend now.
5. **Go ahead anyway:** ask the EMI question, tap **Go ahead anyway**. **Pass:** it asks "Are you sure?" **Go back** returns to the answer. **Yes, go ahead** approves the ₹8,900 EMI, which then shows under Upcoming dues from day 10. Restart the story afterwards.
6. **Cancel:** **Pass:** "Cancelled. Your dues stay safe." The balance and reserve don't change, and **Next moment** works again.
7. Optional: Settings → ಕನ್ನಡ or हिन्दी, and ask in that language. **Pass:** the answer is spoken in the Settings language (live Sarvam voice, or the phone's own voice).

### M7. Spending heads-up (day 14)
1. Click **Next moment ⏭**.
2. **Pass:** the heads-up says ₹12,566 in 8 days, about 5.8 times the usual pace, counted from the 7th.

### M8. SIP, insurance, month end
1. Click **Next moment ⏭** twice. **Pass:** green toasts for the ₹3,000 SIP (day 15) and the ₹2,400 insurance premium (day 20).
2. Click day **31** on the timeline. **Pass:** a green strip with 0 AutoPays failed, and the button is greyed out.
3. Set **SafeDebit OFF**. **Pass:** red strip: 3 AutoPays failed, 1 rent transfer failed, ₹2,000 in bounce charges.
4. Set **SafeDebit ON** again.

### M9. Restart story
1. Set **Auto-accept**, then click **↺ Restart story**.
2. **Pass:** day 1, and the switch is still on **Auto-accept**. The phone goes to Home and, with voice alerts on, speaks the day 1 lines again.
3. Set **Ask on phone** and click **↺ Restart story** once more. **Pass:** the rent card is waiting again.

**If any step is different:** tell me the step number, the date on the panel and what you saw.

---

## Group N. Insights, voice payments and goals

**Start:** card **12. Priya: the full story**, **SafeDebit ON**, **AI**, **Send real alerts: Off**. Set **Auto-accept** for this group, then click day **21** on the timeline. Amounts are for December 2026. The questions below are understood without the online AI, so you can ask them as fast as you like.

### N1. Insights
1. Phone → **SafeDebit** tab, look at **Insights**.
2. **Pass:** "Safe to spend until payday" says ₹3,313. Shopping is ₹7,800, about 8.8 times the usual. Food and dining is ₹5,084, about 2.8 times the usual.
3. **Pass:** each category has a blue bar (this cycle) and a dark line (the usual by this day).

### N2. Ask, then a follow-up
1. In **Ask SafeDebit**, type `How much did I spend on Swiggy last month?`
2. **Pass:** ₹1,494 in 5 payments.
3. Type `What about this month?` **Pass:** the answer is still about Swiggy: nothing so far in December.
4. Type `And Zomato?` **Pass:** ₹503 for this month.
5. Change the language to ಕನ್ನಡ, tap the mic and ask about Swiggy last month, then say only "ಈ ತಿಂಗಳು?" (this month). **Pass:** the second answer is still about Swiggy.

### N3. Correct a category
1. **History** tab, tap **Toit Brewpub**, then **Entertainment**.
2. **Pass:** every Toit Brewpub row now says Entertainment, and Entertainment goes up in Insights.
3. Tap it again and set **Food and dining**. (Corrections stay after Restart story, on purpose.)

### N4. A safe payment by voice
1. **Home** → **Pay by voice**. Tap the mic, say "Send ₹800 to Vikram for dinner", tap again to send.
2. **Pass:** Vikram N, his UPI ID, ₹800, Dinner, Bank ₹800, and a green "This is safe".
3. Tap **Pay ₹800**. **Pass:** the screen says "Demo PIN, not your real UPI PIN". Enter **1234**.
4. **Pass:** "Done. ₹800 paid to Vikram N". The panel balance drops by ₹800, the reserve does not move, and day 21 shows a pink-purple dot.

### N5. A payment that would use kept money
1. **Pay by voice**, type `Send ₹6,500 to Vikram`.
2. **Pass:** a yellow warning: it would use money kept for your EMI on 5 January. It offers the safe amount instead.
3. Tap **Pay ₹6,500 anyway**. **Pass:** a second, red question. Nothing is paid yet.
4. Tap **Go back**, then close the sheet. **Pass:** the reserve is unchanged.

### N6. Not sure who, or how much
1. Type `Send money to Pooja`. **Pass:** it asks how much.
2. Type `Send ₹200 to Rohit`. **Pass:** it says it isn't sure who Rohit is and lists people you have paid before.

### N7. Pay a bill and split a bill
1. Click day **8** on the panel. On the phone: `Pay my electricity bill`. **Pass:** BESCOM Electricity with its due date, the 11th. Pay it. Click day **12**. **Pass:** AutoPay did not take it again.
2. Type `Split ₹2,400 dinner between me, Ananya and Rohit`. For Rohit tap **Someone new: keep "Rohit"**. **Pass:** your share ₹800, and ₹800 each. Tap **Ask 2 people**.
3. **Pass:** History shows both requests as **Pending**.

### N8. A savings goal
1. Click **↺ Restart story**, then day **22**.
2. **Pay by voice**: "I want to save ₹30,000 for a Goa trip by June". **Pass:** ₹5,000 a month. Tap **Set this goal**.
3. **Pass:** a **Safe to save** card on Home. Tap **Approve**.
4. **Pass:** SafeDebit tab → **Goals** shows the amount saved, 30 Jun 2027 and the new monthly amount. The reserve did not change.
5. Tap **Withdraw**, keep the amount, confirm. **Pass:** saved is ₹0 and the bank balance is back up.

### N9. The plan changes after a bad month
1. Click **↺ Restart story**, then day **9**. Make the same goal and approve the top-up.
2. Click day **15**. **Pass:** the goal says "Spending ran ahead this month, so the plan was worked out again", with a new monthly amount.

### N11. No rate limit
1. In **Ask SafeDebit**, tap the suggestion buttons and type 10 questions from N2, one after another, as fast as you can.
2. **Pass:** every one is answered within a second or two. No error appears.
3. Type something unusual, like `is my money situation looking okay`. **Pass:** you get an answer, or a hint with examples. Never an error.

### N10. Replay
1. Click day **1**, then day **22** again. **Pass:** the same goal, the same amounts.
2. Click **↺ Restart story**, then day **22**. **Pass:** payments, requests and goals are gone.
3. Set **Ask on phone** again and click **↺ Restart story**.

**If any step is different:** tell me the step number, what you said or typed, and what the screen showed.

---

## Group O. AI badges

**Reset:** use the standard clean state with **12. Priya: the full story**, in December 2026, then **↺ Restart story**.

### O1. The badge and the glow (day 1)
- **Start:** phone on Home, panel beside it.
- **Do:**
  - Look at the rent card and the yellow alert as they appear.
- **Pass:** both show a blue-to-violet **✦ AI** chip ("detected rent", "predicted a shortfall") and glow once for about a second. If your iPhone has Reduce Motion on, there is no glow.
- **If not:** check that **Show AI labels** is On in the panel header.

### O2. The "Why?" sheet
- **Do:**
  - Tap **AI detected rent**.
- **Pass:** it names the regular payment detector, says "over 99% sure", and lists: paid ₹12,000 between the 3rd and 6th for 6 months, same amount every month, almost the same day.

### O3. AI and rules on one card (day 2)
- **Do:**
  - Tap **Yes** on the rent card. Click **Next moment ⏭**.
- **Pass:** the bridge card shows **AI predicted the shortfall** and a grey **Rule: bridge eligibility**.

### O4. Panel strip
- **Pass on day 2:** the AI icon is lit and glows as the day opens. The feed has "Day 2 · AI risk model · 53% chance the ₹8,500 EMI on 5 Dec fails if nothing is done". The counter shows AI actions so far this month. Timeline days with AI finds have a small sparkle.
- **Do:**
  - Go to day 6.
- **Pass:** the icon dims, because no AI alert belongs to that day.

### O5. AI off
- **Do:**
  - Set **Forecaster: Rules**, then back to **AI**.
- **Pass:** with Rules the icon is grey, the strip says "AI off: rules only", and no AI chip is left on the panel or on the phone's cards. With AI they come back.

### O6. Rules are never called AI (day 9)
- **Do:**
  - On day 9, ask with the chip and look at the Afford Check.
- **Pass:** the answer shows only **Rule: Afford Check maths**.

### O7. Spending heads-up (day 14)
- **Pass:** the card shows **AI noticed faster spending** and glows. "Why?" says this model doesn't give a percentage, and shows ₹12,566 against the usual ₹2,160.

### O8. Voice and requests (uses a little Sarvam credit)
- **Do:**
  - On day 21, tap **Pay by voice** and speak the request. Then try it again by typing it.
- **Pass:** spoken: **AI heard your voice**. Typed: **Rule: known sentence**, because plain code understood it. An unusual sentence shows **AI understood your request**.
- **Pass:** while an alert is spoken in Sarvam's voice, a small **AI voice** chip shows at the bottom. If the phone's built-in voice speaks, it says **Rule: the phone's own voice**.

### O9. Clean view
- **Do:**
  - Click **Show AI labels: Off** on the panel, then **On**.
- **Pass:** every AI and Rule label disappears on both screens, then returns. The phone also has this switch in Settings.

---

## Reset everything at the end

1. On the panel, set **Send real alerts: Off**. Check that the switch is not red.
2. Set **SafeDebit ON**, **Ask on phone** and **AI**.
3. Click the last card, **12. Priya: the full story**, then **↺ Restart story**. The date shows day 1, and its sent alerts are cleared.
4. On the phone, Settings → language **English** (the live demo language).
5. Swipe the SafeDebit app away and reopen it.
6. To send push and Gmail alerts again for another scenario, tell me "reset done" and I'll clear its alert log.
