# How to use the hotkeys

A plain-language guide to setting up and trading with these DAS Trader Pro scripts. For the exact rules, numbers and internals, see the [README](README.md).

> **These scripts place real orders.** Install and practise on a training (paper) account first, and check every order the first few times you use a hotkey.

---

## The idea in one minute

The scripts act as a checklist that talks to you while you trade small-cap momentum stocks:

1. **The chart grades the stock all the time.** Coloured buttons on the chart show whether each rule passes: green is good, orange is a caution, red is a problem.
2. **You "arm" before you can buy.** When you see an entry forming, press the arm hotkey. DAS reads out anything wrong with the trade. If a must-have rule fails (float too high, volume too low, candle too big...), it says so and **won't let you buy**. That protects you from a rushed entry under stress.
3. **The buy hotkey sizes the trade for you.** You set your stop. The hotkey works out how many shares to buy so that being stopped out costs about the same fixed amount every time, then sends the buy with the stop attached. See [How the share count is worked out](#how-the-share-count-is-worked-out).
4. **Exit hotkeys take profits and protect the rest.**
5. **After two losing trades in a row, the montage locks** so you take a break.

---

## One-time setup in DAS

The scripts are in `Strategies/SmallCap/`; file and folder names below are inside that folder. They have no file extension. Each file is pasted into DAS by hand; editing a file in this repo changes nothing until you paste it in again.

### 1. Name your windows and studies

The scripts find windows and indicators by name, so your layout must use these names exactly:

- Windows: `Chart1` (1-minute chart), `Chart5` (5-minute), `ChartDaily` (daily), `MONTAGE1` (order entry), `LADDER1`.
- Studies on Chart1: `StudyBar`, `Study9EMA`, `Study20EMA`, `Study200EMA`, `StudyVWAP`, `StudyMACD`.

The full list, including the Chart5 and daily studies and every custom button name, is in [Required DAS layout](README.md#required-das-layout).

### 2. Add the event scripts

Under DAS's script settings, paste:

| DAS event | File |
|---|---|
| Desktop load | `DesktopLoadScript` |
| Timer (every 1 second) | `TimerEventScript` |
| Chart update | `ChartUpdateScript` |

### 3. Add every script as a hotkey

Most scripts call each other by hotkey name, so **every script needs to exist as a DAS hotkey**, including the tests in `Tests/`, even if you never press it. Use the filename as the hotkey name, except for these:

| DAS hotkey name | File |
|---|---|
| `Setup Armed` | `SetupArmed` |
| `Setup Disarmed` | `SetupDisarmed` |
| `Setup Armed Spike` | `SetupArmedSpike` |
| `Sell @ Ask` | `Sell Ask` |
| `Sell @ Bid` | `Sell Bid` |
| `Test_PriceChange` | `Tests/TestPriceChange` |
| `TestEmaTrendState` | `Tests/TestEMATrendState` |

Don't install anything from `Strategies/DynamicSizingBeta/`: it's an old version, and its desktop-load script would replace the real one.

### 4. Give the trading hotkeys a key

Only a few hotkeys are pressed by you. Assign them whatever keys suit you; the table under [The hotkeys you press](#the-hotkeys-you-press) lists them.

### 5. Add the buttons

Create the custom buttons on Chart1 and LADDER1 with the names in the README, and paste the scripts from `ButtonClickScripts/` into the clickable ones (Arm, Catalyst, Float, Mute, Pause Tests, and so on). See [Button scripts](README.md#button-scripts).

---

## Starting each day

1. Start DAS and load your layout. The desktop-load script resets the day: nothing is armed, and you start at **half size** until your first win.
2. **Click Pause Tests to turn the tests on.** They're off after every restart. Until you click it, the buttons don't update and arming uses stale values.
3. Load a stock. Within a second or two the buttons fill in.

---

## The hotkeys you press

| Hotkey | When | What it does |
|---|---|---|
| **Setup Armed** (or the Arm button) | You see an entry forming | Checks the rules out loud. If none of the must-haves fails, it arms one entry. Pressing the Arm button again disarms. |
| **Setup Armed Spike** | A stock is spiking on news and the normal arm is blocked | A special arm for the first 3 minutes after a spike: fewer rules, needs 1M volume, and the buy uses **half risk** with the stop set for you. While it's armed, the chart's armed bar reads "Spike Setup Armed." in hot pink instead of the red "Setup Armed.". See [Spike arm](README.md#spike-arm-setup-armed-spike). |
| **Setup Disarmed** | You changed your mind | Cancels the arm and removes the target and stop lines. |
| **DynamicEntry** | Armed, and it's time to buy | Buys at the ask with a size based on your stop, and attaches the stop order. Uses up the arm. |
| **LimitEntry** | Armed, and you want to buy a dip at your own price | Double-click the price on the chart first. Places a limit buy there with a stop half an average candle under it (at least 10¢), and buys fewer shares when the stop is wider. It says the limit and the stop. Uses up the arm. The order stays open until it fills or you cancel it. |
| **SellPortionAsk** | In a trade, taking profit | In profit: sells 75% at the ask and moves the stop on the rest to breakeven. Not in profit: sells everything. |
| **SellPortion** | Taking profit fast | Sells 75% right away (a little under the bid) and moves the stop on the rest to breakeven. |
| **Sell @ Ask** | Getting out in profit | Sells everything at the ask (watch it fill: the stop is cancelled first). |
| **Sell @ Bid** | Getting out now | Sells everything right away, a little under the bid. |

The README also documents `StaticEntry` (an old fixed-size buy) and `TriggerStop` (an experiment), which aren't part of the normal workflow.

---

## A trade, step by step

1. **Pick a stock and read the board.** Mostly green is what you want. Red buttons are rules the stock fails right now.
2. **Mark the catalyst.** Click the news button to cycle: has news (green), no news (orange), red flag (red).
3. **Set your stop.** Click the chart at your stop price so the montage price is set to it, usually just under a support level. The Shares, Stop and Risk buttons show the planned trade, e.g. `Shares: 9` or `Shares: 4 (half)`.
4. **Arm.** Press Setup Armed and listen.
   - A must-have rule failed: you hear the reason, then **"Non-Negotiable."** You can't buy. Don't fight it: wait for the setup to fix itself or move on.
   - Otherwise you hear any warnings, then **"Setup armed."** The Arm button turns orange, and a green target line (1R) and red stop line appear on the chart.
5. **Buy.** Press DynamicEntry when your entry triggers. It refuses if you aren't armed, if the stop is above the price, or if you already hold the stock.
6. **Manage.** While you're in the trade, DAS reads out volume and candle closes. Take partials with SellPortionAsk or SellPortion; both move your stop to breakeven.
7. **Next trade.** Every buy uses up the arm, so each new trade needs a fresh arm and a fresh check.

The arm also cancels itself if you switch stocks, or if a candle becomes too large while you wait.

---

## How the share count is worked out

You decide where the trade is wrong (the stop). The hotkey decides the size:

```
shares = risk budget ÷ (distance from buy price to stop + 5¢ cushion)
```

The risk budget is **$3.75** a trade (**$1.80** until your first win of the day), and the share count is rounded down and capped at 25 shares and $2,000.

| Stop distance | Shares (full size) | Loss if stopped |
|---|---|---|
| 15¢ | 18 | about $3.60 |
| 50¢ | 6 | about $3.30 |

A tight stop buys more shares and a wide stop fewer, but a loss costs about the same either way.

---

## What you'll hear

The voice is the point: under stress it's easy to miss an obvious problem, so DAS says every one.

The scripts spell some words phonetically so DAS's voice pronounces them properly: "veewap" for VWAP and "Macdee" for MACD. The table shows them as they sound.

| You hear | Meaning |
|---|---|
| "...Non-Negotiable." | A must-have rule failed (the reason is said first). You can't buy. |
| "Setup armed." | Passed. One entry allowed. |
| "Half size until your first win." | Normal at the start of the day. |
| A warning, e.g. "Price is below VWAP", "High float." | A caution, not a block. Decide whether it matters. |
| "Candle size too large." | The arm was cancelled because a candle got too big. |
| "Spike armed. Half risk, half dollar stop." | Spike arm passed. |
| "Spike over." | 3 minutes without a new spike: the spike arm is cancelled. |
| "No spike. Use Setup Armed." | You pressed the spike arm without a recent spike. |
| "You'd rather take a break!" | Two losses in a row: the montage is locked. |

The full lists are under [Arming rules](README.md#arming-rules-speaktestresults). The Mute button silences the price-action talk; the arming checks still speak.

---

## Built-in safety

- **No arm, no buy.** Every entry needs a fresh arm that passed the must-have rules.
- **Fixed risk.** Size comes from your stop, so a loss is always about the same.
- **Half size until the first win** of the day.
- **Loss lockout.** Two full-size losers in a row (or four half-size ones before the first win) lock the montage. Unlock it by hand in DAS when you're ready.
- **Caps** of 25 shares and $2,000 a position.

---

## When something goes wrong

| Problem | Fix |
|---|---|
| Buttons aren't updating | The tests are paused (always after a restart). Click Pause Tests. |
| "Scripts running too long" and the tests stop | DAS disabled the timer script. Re-enable it; the `ShowDispatchTiming` hotkey shows what ran long. |
| "Invalid Shares!" on a buy | The stop is so wide the size rounds to 0 shares (the Risk button shows "No Shares"). Use a closer stop or skip the trade. |
| Float says too high on a stock that just reverse-split | DAS sometimes has the wrong float. Click the Float button to mark it as wrong for that stock. |
| DAS says `missing ;` when saving DynamicEntry or LimitEntry | Expected. It still saves and the stop is still attached; don't "fix" the line. |
| A single share left after a partial | DAS rounds share counts down. Sell it by hand. |

---

## Changing a script

1. Edit the file here.
2. In DAS, open the hotkey, button or event script with the matching name and paste in the new contents.
3. Paste scripts that depend on each other together.
4. Test on a training account before trading live.

The `UnitTests/` folder runs the scripts outside DAS to catch mistakes before you paste them; see [UnitTests/README.md](UnitTests/README.md).
