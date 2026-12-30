# DAS-Hotkeys

Scripts for **DAS Trader Pro** that run a rules-based, long-only, small-cap momentum strategy. They:

- grade the current symbol against a checklist and show the results as coloured buttons on the chart and ladder;
- read out price action, candle patterns and warnings by voice;
- make you **arm** a setup, which only works if the setup passes the non-negotiable rules, before an entry hotkey will trade;
- size each entry from a fixed dollar risk and send it with a stop-limit order attached;
- lock the montage after two losing trades in a row.

**New here? Start with [GUIDE.md](GUIDE.md)**, a plain-language walkthrough of setting up and trading with the hotkeys. This README is the full reference.

These are plain DAS script files with no file extension. They don't run from this repo: each one is copied by hand into a DAS hotkey or button script, or into one of the event hooks under Setup. Changing a file here does nothing until you paste it into DAS.

**Folders.** Each strategy has its own folder in `Strategies/`, holding every script in that strategy's DAS hotkey file, plus its button and event scripts:

| Folder | DAS hotkey file | Status |
|---|---|---|
| `Strategies/SmallCap/` | `Hotkey.htk` | Live. Everything in this README except [LargeCap](#largecap) and the legacy section describes these scripts, and script paths below are relative to this folder. |
| `Strategies/DynamicSizingBeta/` | None | Not in use. See [Legacy: DynamicSizingBeta/](#legacy-dynamicsizingbeta). |
| `Strategies/LargeCap/` | `Hotkey-largecap.htk` | Written. `LimitEntry` (long and short) and the exits on a short work in DAS; most of the rest has only been tested in the simulator. See [LargeCap](#largecap). Training account only for now. |

---

## Contents

- [Required DAS layout](#required-das-layout)
- [How the scripts are triggered](#how-the-scripts-are-triggered)
- [Trading workflow](#trading-workflow)
- [Arming rules (SpeakTestResults)](#arming-rules-speaktestresults)
- [Entry hotkeys](#entry-hotkeys)
- [Exit hotkeys](#exit-hotkeys)
- [Risk controls](#risk-controls)
- [Chart levels](#chart-levels)
- [Test scripts](#test-scripts)
- [Button scripts](#button-scripts)
- [Shared global variables](#shared-global-variables)
- [Hotkey names vs. filenames](#hotkey-names-vs-filenames)
- [LargeCap](#largecap)
- [Legacy: DynamicSizingBeta/](#legacy-dynamicsizingbeta)
- [DAS behaviour to know](#das-behaviour-to-know)
- [Deploying changes](#deploying-changes)

---

## Required DAS layout

The scripts find windows and studies by name, so your DAS layout must use these exact names.

### Windows

| Window name | Global variable | Used for |
|---|---|---|
| `Chart1` | `$CHART1` | Main 1-minute chart: bars, studies, most custom buttons, drawn lines |
| `Chart5` | `$CHART5` | 5-minute chart: 9 EMA copied onto Chart1 |
| `ChartDaily` | `$CHARTD` | Daily chart: 200 SMA/EMA, 9/20 EMA, 10-day volume |
| `MONTAGE1` | `$MONTAGE1` (also `$M`) | Orders, position, bid/ask, high/low of day, account |
| `LADDER1` | `$LADDER1` | Dip, curl and pattern buttons |

### Studies

| Window | Study name | Read by |
|---|---|---|
| Chart1 | `StudyBar` | `RunTests_Dispatch` sets `$MPRICE`, the current price used everywhere |
| Chart1 | `Study9EMA`, `Study20EMA`, `Study200EMA` | EMA alignment, trend, extension, dip, curl |
| Chart1 | `StudyVWAP` | VWAP test, dip |
| Chart1 | `StudyMACD` | MACD test |
| Chart5 | `Study9EMA` | `Draw5MinEMA` |
| ChartDaily | `StudyD200SMA`, `StudyD200EMA`, `StudyD9EMA`, `StudyD20EMA` | Daily test, key resistance lines |

### Custom buttons

**Chart1:** `btn_arm`, `btn_armed`, `btn_pausetests`, `btn_mute`, `btn_news`, `btn_price`, `btn_float`, `btn_gap`, `btn_rvol`, `btn_vol`, `btn_spread`, `btn_vwap`, `btn_macd`, `btn_emas`, `btn_ematrend`, `btn_dailyavgs`, `btn_etb`, `btn_extended`, `btn_range`, `btn_risk`, `btn_stop`, `btn_riskpershare`, `btn_shares`, `btn_plannedrisk`, `btn_candle_type`, `btn_candle_confirmation`, `btn_st_interpret`

**LADDER1:** `btn_dip`, `btn_curl`, `btn_pattern`, `btn_speakdipaction`, `btn_speakcurlaction`

### Button colours

The buttons use the same colours throughout:

| Colour | Meaning |
|---|---|
| Green | Good / passes |
| Orange | Caution / warning |
| Red | Bad / blocker |
| Light gray `color(211,211,211)` | Neutral / no signal |

---

## How the scripts are triggered

Three DAS event hooks drive everything:

| Hook (DAS setting) | Script | Runs |
|---|---|---|
| Desktop load | `DesktopLoadScript` | Once, when the layout loads. Saves the windows as global variables and initialises `$SpeakCandleAction=1`, `$SetupArmed=0`, `$SpikeArmed=0` and `$SpikeMode=0`. |
| Timer event (1 second) | `TimerEventScript` → `RunTests_Dispatch` | Every second |
| Chart update | `ChartUpdateScript` → `RunTests_ChartUpdate` | On every chart tick |

`RunTests_Dispatch` decides which group of tests to run:

```mermaid
flowchart TD
    T[TimerEventScript<br/>every 1s] --> D[RunTests_Dispatch<br/>sets $MPRICE]
    D -->|same symbol as last second| S1[RunTests_1sec]
    D -->|same symbol as last second| L[CheckForMultipleLosses]
    D -->|same symbol as last second| AB[update btn_armed]
    D -->|symbol changed| SY[Setup Disarmed<br/>record $selectedsymbol]
    D -->|new 1-minute bar| M1[RunTests_1min]
    C[ChartUpdateScript<br/>every tick] --> CU[RunTests_ChartUpdate]
```

| Group | Scripts, in run order |
|---|---|
| **RunTests_1sec** | CatalystButtonColor, TestFloat, TestETB, TestDaily, TestMACD, TestEmaTrendState, TestEMAAlignment (the symbol tests, moved here for now), TestExtended, TestVolume, TestStop, Test_ST_RVOL10, Test_Candle_Color, Test_Candle_Type, Test_ST_PriceContext, Test_ST_InterpretVol, Test_Retracement, Test_Pattern, Test_Dip, Test_Curl, Speak_Price_Action, Draw5MinEMA |
| **RunTests_ChartUpdate** | TestPrice, TestVWAP, TestGap, TestRVOL, TestSpread, Test_PriceChange |
| **RunTests_1min** (new candle) | Test_MarketHours, TestDaily, TestMACD, TestEMAAlignment, TestEmaTrendState |
| **RunTests_Symb** (only from the Pause Tests button, when unpausing) | Setup Disarmed, CatalystButtonColor, TestFloat, TestETB, TestDaily, TestMACD, TestEmaTrendState, TestEMAAlignment |

Things to know:

- **Order matters within a group.** Later scripts read globals that earlier ones set. For example, `Test_Retracement` sets `$SESSIONLOW`, `$SESSIONHIGH` and `$RETRACE50` for `Test_Dip`, and `Test_ST_PriceContext` sets `$PricePosition` for `Test_ST_InterpretVol` and `Speak_Price_Action`. Values set in another group (such as `$PriceChange` from ChartUpdate) are at most one tick old.
- **Each group has a guard that stops it running twice at once.** `$RunningTests1s`, `$RunningTestsChart`, `$RunningTests1` and `$RunningTestsSymb` are set to 1 while their group runs.
- **A symbol change is detected on `$MONTAGE1.Symbol`.** On the tick that sees it, the dispatcher runs `Setup Disarmed` (only while the tests are running) and records the symbol in `$selectedsymbol`. Nothing else runs on that tick, and the next tick runs the 1-second group on the new symbol. The symbol-change tests (float, ETB, daily averages, MACD, EMA trend, EMA alignment, catalyst button) were moved into `RunTests_1sec` for now. When they ran once per symbol change, they sometimes didn't run on a switch, and a float that loaded late stayed "N/A". The tests themselves still read Chart1, so if Chart1 lags behind the montage, they catch up on the following second.
- **The Pause Tests button turns the test groups on and off** through `$RunTestsEnabled`. `DesktopLoadScript` doesn't set it, so after a restart the tests stay off until you click the button. `CheckForMultipleLosses` runs from the dispatcher directly, so it keeps running while the tests are paused.
- **Timing check (diagnostic).** DAS sometimes disables the dispatcher with "scripts running too long", at random times. To find out why, the dispatcher records its longest run in `$DISPATCH_MAXDUR` (whole seconds from `GetSecond()`, so 0 means every run took under a second) and when it was in `$DISPATCH_MAXAT` (chart symbol and 1-minute bar). `$DISPATCH_RUNNING` is 1 while a run is going; if a run starts and finds it still at 1, the previous run never finished (DAS stopped it, or two runs overlapped). That's counted in `$DISPATCH_UNFINISHED`, with `$DISPATCH_UNFINISHEDAT` saying when. A run of 2s or more counts as slow (`$DISPATCH_SLOW`). The last two slow runs are kept in `$DISPATCH_SLOWLAST` and `$DISPATCH_SLOWPREV`, with the second of the minute the run started at and the seconds spent in each part: the 1-second group, `CheckForMultipleLosses`, the `btn_armed` update and the 1-minute group. `RunTests_1sec` lists each test that took 1s or more in `$SLOW1S` (1s can just be a quick test crossing a second), and that list is saved with the slow run. `RunTests_ChartUpdate` keeps its own longest run in `$CHARTUPD_MAXDUR` / `$CHARTUPD_MAXAT`. The `ShowDispatchTiming` hotkey shows all of these in a message box. `Speak()` was tested and returns at once (the speech plays on its own), so speech doesn't count towards a run's time.

---

## Trading workflow

1. **Load a symbol.** The dispatcher disarms any armed setup. Within a second, `RunTests_1sec` fills in the buttons that only change with the symbol: float, ETB/SSR, daily averages, MACD and EMA trend.
2. **Read the buttons.** The 1-second, chart-update and 1-minute tests keep the rest of the board current.
3. **Set the catalyst.** Click the news button (`Catalyst`) to cycle the symbol through: not set → has news (green) → no news (orange) → red flag (red) → not set.
4. **Place your stop price.** Set the montage price to your stop, usually by clicking the chart. `TestStop` shows the planned shares, risk per share and risk in R. Before the day's first win the shares read "(half)", e.g. `Shares: 4 (half)`.
5. **Arm the setup.** The Arm button (`ArmSetup`) runs `Setup Armed`, which runs `SpeakTestResults`:
   - If a non-negotiable rule fails, it speaks the reason, then "Non-Negotiable.", and stays disarmed.
   - Otherwise it reads out any warnings and arms: `$SetupArmed=1`, the button turns orange and you hear "Setup armed."
   - While armed, `TestStop` draws a green 1R target line (`R1`) and a red stop line (`S1`) on Chart1.
6. **Enter.** `DynamicEntry`, `LimitEntry` or `StaticEntry` refuses to trade unless the setup is armed. Entering uses up the arm (`$SetupArmed=0`), so every trade needs a new arm. Until the day's first win, `DynamicEntry` uses half size (see [DynamicEntry](#dynamicentry-risk-based-size)).
7. **Manage the trade.** While armed or in a position, `Speak_Price_Action` reads out volume events and candle closes. Use `SellPortionAsk` or `SellPortion` to take partials and move the stop to breakeven.
8. **Discipline.** `CheckForMultipleLosses` locks the montage after two losing trades in a row. A half-size loser counts as half, so it takes four half-size losers before the first win.

The setup also disarms automatically when the symbol changes (if the tests are running), or when `TestExtended` finds the candle range too large (except a spike arm, below).

### Spike arm (Setup Armed Spike)

For the front side of a news spike, which the spike rule otherwise blocks. Added 2026-12-18 after JUNS, whose first news candle (1.44 to 3.43, 120× its earlier candles) blocked arming from 08:35:30 to 08:36:59 while it ran from 3.35 to 4.20. Being tested live at half risk.

- **When:** `TestExtended` records the last second it saw the spike condition on each symbol (`spike_<SYM>`). `Setup Armed Spike` arms only within 3 minutes (180 s) of that; otherwise it says "No spike. Use Setup Armed." For those 3 minutes you choose: the spike arm, or a normal Setup Armed once nothing blocks it. No catalyst mark is needed, because there's no time to click it.
- **Rules:** runs `SpeakTestResults` with `$SpikeMode=1`. Spike mode lifts the candle range (25%), spike, near-the-high and MACD blocks, needs **1M** volume instead of 750k, and skips the warnings a spike always sets off (half size, MACD curling, large range, extended, no reversal). The other non-negotiables and warnings are unchanged. On success: `$SetupArmed=1`, `$SpikeArmed=1`, the button reads "Disarm Spike" in orange, `btn_armed` reads "Spike Setup Armed." in hot pink (`color(255,105,180)`) instead of the red "Setup Armed.", and you hear "Spike armed. Half risk, half dollar stop."
- **Entry:** `DynamicEntry` buys at ask + $0.05, ignores the stop field and places the stop itself (see [DynamicEntry](#dynamicentry-risk-based-size)). `TestStop` shows that stop and share count ("(spike)") and draws R1/S1 from them.
- **End:** `TestExtended` doesn't disarm a spike arm on the spike, but says "Spike over." and runs `Setup Disarmed` once 3 minutes pass with no spike. An entry, `Setup Disarmed`, a symbol change and a normal Setup Armed all clear `$SpikeArmed`.

---

## Arming rules (SpeakTestResults)

### Non-negotiables (any one blocks arming)

| Rule | Fails when | Source |
|---|---|---|
| Price | `$MPRICE > 20` | RunTests_Dispatch |
| Float | `$Float >= 50` (millions), unless the float is marked as wrong for this symbol with the Float button (see below) | TestFloat |
| Gap | `$GAP <= 10` (%) | TestGap |
| Relative volume | `0 < $RVOL <= 5` | TestRVOL |
| Candle range ("Candle range too large.") | 4-candle average range > 25% of price (`$Rng4Pct`) | TestExtended |
| Spike ("Candle is too large for this stock.") | The bigger of the last two candles (the forming one and the one before) is ≥ 3× the average range of the 8 candles before them (`$SpikeMultiple`) **and** ≥ 8% of price (`$SpikePct`) | TestExtended |
| Volume | `$VOL < 750,000` | TestVolume |
| Near the high | Price within $0.10 of the montage high | MONTAGE1 |
| MACD fading ("Macdee is fading.") | Histogram (MACD minus signal) above 0 and down 3 finished bars in a row (`$MACDState` 2) | TestMACD |
| MACD closed ("Macdee is closed.") | Histogram at or below 0 and not yet rising 2 bars in a row (`$MACDState` 3). The forming bar can count as the second rising bar (`$MACDLiveCurl` 1), which arms with a warning instead | TestMACD |
| 9 EMA under the 20 EMA ("Nine is below the twenty.") | `$EMA9 < $EMA20` on the 1-minute chart, live values including the forming candle. Not checked when either reads 0 (no data). Added 2026-12-17: in the backtest and in the Sep–Dec 2026 live trades, these entries lost about 4× as much per trade (−0.41R against −0.11R) | TestEMAAlignment |
| Below VWAP with no confirmation | Below VWAP and the curl check is blocked or cautious | TestVWAP, Test_Curl |

A symbol with no previous close (usually an IPO) shows a gap of 0, so it fails the gap rule. An RVOL of exactly 0 (no data) is **not** blocked. Nor is a float of 0 or below (no float data), but that is spoken as a warning.

**Float override.** DAS sometimes reports the wrong float after a recent reverse split. Clicking `btn_float` (the `FloatOverride` button script) marks the float as wrong for the current symbol with `setvar("floatok_"+symbol, 1)`; clicking again clears it. While marked, the button shows `Float: 112.6M (OK'd)` in orange, Setup Armed doesn't block on float, and it says "Float override." in place of "Float too high." or "High float.". The mark belongs to that symbol only, survives symbol changes, and lasts until it's clicked off or DAS restarts. With no float data (0) the mark does nothing: "No float data." is still spoken.

**Spike arm.** `Setup Armed Spike` lifts the candle range, spike, near-the-high and MACD rules and needs 1M volume instead; see [Spike arm](#spike-arm-setup-armed-spike).

**MACD.** The two MACD rules read the last 4 **finished** bars. A closed MACD stays blocked while the histogram is still falling, and arms with a warning once it has risen 2 bars in a row. The second of those can be the forming bar: when the last finished bar rose and the forming bar is above it, `TestMACD` sets `$MACDLiveCurl` to 1 (at any second of the minute), the button shows orange "MACD Curling", and Setup Armed arms with "Macdee is closed but curling up. Candle not finished." This can come and go as price moves, and a first uptick alone stays blocked. Added 2026-12-24: waiting for the close could cost up to a minute, and in the 2019-2025 backtest these entries did about as well as the ones that already armed (−0.15R and −0.14R in the two periods, against −0.17R and −0.13R with MACD open). From second 40 of the minute, `TestMACD` also works out the same state with the forming bar as the newest bar (`$MACDLiveState`). That can **add** a block (the forming bar is about to close fading or closed) but never lift one: when the finished bars still block (fading, or closed without `$MACDLiveCurl`) and the forming bar wouldn't, Setup Armed blocks and adds "Macdee may turn at the close.", so you know to press again after the close. Nothing is said while MACD has no data (`$MACDState` 0). The rules came from 32 trades between 2026-11-25 and 2026-12-01: the backside losers were entered while MACD was still open but fading, and on several the MACD crossed down during the entry bar. Setup Armed is only checked when pressed, so a MACD that turns after you arm doesn't disarm you.

### Warnings (spoken, don't block)

- Half size until the day's first win (`$WonToday` not 1): "Half size until your first win." Spoken first.
- Price above $10
- No float data (`$Float <= 0`): "No float data."
- Float of 20M up to 50M (`20 <= $Float < 50`): "High float."
- Float marked as wrong with the Float button (`floatok_<SYM>` 1, float above 0): "Float override." in place of "High float."
- Below VWAP
- MACD closed but curling up (histogram rising 2 finished bars in a row, `$MACDState` 4): "Macdee is closed but curling up." When the second rising bar is still forming (`$MACDLiveCurl` 1): "Macdee is closed but curling up. Candle not finished."
- Within 5% under the daily 200 EMA or SMA
- Easy to borrow
- 4-candle average range above 10% of price
- Extended from the 9 EMA
- EMA trend sideways or down (nothing is said while the chart is too short to tell, `$EMA_TREND_STATE` 0)
- Wide spread (> $0.10) or moderate spread (> $0.05)
- Catalyst marked "no news" or red
- No reversal confirmed yet
- Price below the highest-volume candle's low

---

## Entry hotkeys

Both entry hotkeys:

- refuse to trade unless the setup is armed;
- reject a stop at or above the bid, or less than $0.05 below the entry;
- route to `ARCA1L` on every account (`ARCAL` is no longer available on either the training or the margin account);
- send a limit buy at the ask with `TIF=DAY+`, and attach a stop-limit sell for the whole position;
- leave the montage price set to the stop afterwards.

### DynamicEntry (risk-based size)

| Setting | Value |
|---|---|
| `$MaxShares` | 25 (12 until the day's first win) |
| `$MaximumRiskPerTrade` | `$MaxShares * .15` = **$3.75** ($1.80 at half size) |
| `$StopLimitPriceOffset` | $0.05 (stop-limit price = stop − $0.05) |
| `$MaxLongVal` | $2,000 position value cap |

```
risk per share = (ask − stop) + 0.05
shares         = Round(3.75 / risk per share), capped at 25 and at $2,000 of position value
```

**Half size until the first win of the day.** While `$WonToday` isn't 1, `DynamicEntry` uses `$MaxShares=12`, so the risk is $1.80 and the cap 12 shares. Because the share count rounds down, a half-size entry is often a little under half (10 shares at full size can be 4 at half). `CheckForMultipleLosses` sets `$WonToday=1` on the first rise in realized P&L, which includes a partial sold at a profit, even if the day is still red. DAS is restarted every morning, so `$WonToday` starts each day unset (0); restarting DAS during the day starts half size again until the next win. Each entry stores `$LastEntryHalf` (1 for half size) so the loss lockout can count a half-size loss as half. A stop wider than $1.75 gives 0 shares at half size, which DAS rejects ("Invalid Shares!"); `TestStop` shows "Risk: No Shares" first.

**Spike entry.** When the setup was armed with `Setup Armed Spike` (`$SpikeArmed=1`), `DynamicEntry`:

- buys at **ask + $0.05**, so the order fills on a fast move;
- ignores the stop field: it takes the half dollar at or under the buy price (`Round(buy*2)/2`), or the half dollar under that when the first is less than $0.15 away, and places the stop trigger **$0.02 under** it, so a flush that just tags the round number doesn't stop you out;
- uses a **$0.15** stop-limit offset instead of $0.05, so the stop still fills on a fast drop;
- always uses half risk (12 shares, $1.80), even after the day's first win, and stores `$LastEntryHalf=1` so a loss counts as half;
- says the stop, e.g. "Stop 2.98".

| Ask | Buy | Stop | Risk/share incl. offset | Shares |
|---|---|---|---|---|
| 11.85 | 11.90 | 11.48 | 0.57 | 3 |
| 11.55 | 11.60 | 10.98 (11.50 too close) | 0.77 | 2 |
| 3.51 (JUNS break of 3.50) | 3.56 | 2.98 (3.50 too close) | 0.73 | 2 |

A spike entry is 2 to 6 shares. Exactly $0.15 away can go either way by a hair of floating point.

It also cancels all open orders for the symbol first, and refuses to trade if you already hold a long position. (The `$Debug` option that showed the calculation in a `MsgBox` was removed.)

Known limitation: DAS's script editor reports `missing ;` on the `TriggerOrder` line when you commit the hotkey. It still saves, and the stop is attached. Keep the line unquoted, as it is: a quoted version commits without the warning, but the order fails with "Create trigger order failed: No QTY defined!".

### LimitEntry (limit buy at a clicked price)

A resting limit buy with a stop sized to the stock's candles, for buying a dip to a price you pick. Arm, double-click the price on the chart (this fills in the montage price), then press the hotkey.

- **Order:** up to 25 shares at the clicked price, rounded to the cent (`ARCA1L`, `DAY+`). It says the limit and the stop, e.g. "Limit buy 7.37, stop 7.21".
- **Stop:** **half the 10-candle average range** (`$AverageRange10`, from `TestExtended`) under the limit, and never less than **$0.10**. The stop-limit price is $0.05 under that. The stop is set when you press the hotkey and doesn't move if the candles change while the order rests.
- **Risk:** at most $3.75 including the offset. With the $0.10 stop that's 25 shares; a wider stop buys fewer (rounded down): a $0.32 average candle gives a $0.16 stop and 17 shares. Until the day's first win the limit is 12 shares and $1.80 (8 shares in that example), and it stores `$LastEntryHalf=1`. If you change either distance, change the share counts and the `.15` in the script too.
- **Refuses** when you hold a position, aren't armed, are spike-armed, have no price set, the price is above the ask (it would fill right away), or the stop would be at or above the bid.
- It uses up the arm, cancels all open orders for the symbol first, and leaves the stop price in the montage price field, like `DynamicEntry`. To move the order, arm again, double-click the new price and press again.

Known limitations:

- The arming rules are checked when you arm, not when the order fills. Nothing cancels a resting order when conditions change, and `Setup Disarmed` doesn't cancel it.
- Before you press the hotkey, `TestStop` treats the clicked price as a stop, so the stop and risk buttons and the R1/S1 lines don't show this order.
- Not checked in DAS yet: whether the attached stop covers every share when the limit fills in pieces.
- The editor reports `missing ;` on the `TriggerOrder` line, as for `DynamicEntry`.

### StaticEntry (fixed size)

Buys a fixed 25 shares, with the stop-limit price $0.10 below the stop.

### TriggerStop (experimental)

Buys 25 shares and creates a DAS alert named `StopTrigger` that runs the `Sell @ Bid` hotkey when the last sale is at or below bid − $0.15. It also draws the `S1` line. The alert deletes itself once it fires. If you exit the trade any other way, the alert is left behind, so delete it by hand.

---

## Exit hotkeys

| Script | What it does |
|---|---|
| `SellPortionAsk` | **In profit (bid > average cost):** sells 75% with a limit at the ask, and places a breakeven stop-limit for the rest. **Otherwise:** sells the whole position with a limit at bid − $0.10. |
| `SellPortion` | Sells 75% with a limit at bid − $0.10 (fills immediately), and places a breakeven stop-limit for the rest. |
| `Sell Ask` (hotkey `Sell @ Ask`) | **In profit:** sells the whole position with a limit at the ask. **Otherwise:** sells the whole position with a limit at bid − $0.10. |
| `Sell Bid` (hotkey `Sell @ Bid`) | Sells the whole position with a limit at bid − $0.10. Also run by the `TriggerStop` alert. |
| `RebuildStop` (hotkey `Rebuild Stop`) | Replaces the stop: cancels all open orders and places a stop-limit for the whole position at the montage price (rounded to the cent), with the limit $0.10 lower. |
| `RebuildStopAtBreakeven` (hotkey `Rebuild Stop at Breakeven`) | The same at average cost, with the limit $0.05 lower. Only in profit (bid above average cost). |

`Sell @ Ask` and `Sell @ Bid` cancel all open orders for the symbol and route to `ARCA1L`. They have no flat check: pressed while flat they still cancel all orders, and DAS rejects the 0-share sell ("Invalid Shares!"). Known limitation: `Sell @ Ask` in profit cancels your stop and places no new one, so the position is unprotected until the limit at the ask fills. Watch it, and use `Sell @ Bid` if it doesn't fill.

The two rebuild keys check before they cancel, so a refused press keeps your old stop and other orders. Both say "No position." when flat. `RebuildStop` says "Stop must be below the bid. Old stop kept." when no price is set or it's at or above the bid. `RebuildStopAtBreakeven` says "Not in profit. Old stop kept." at a loss. Both leave the stop price in the montage price field. They always sell, so they're for longs only.

`SellPortion` and `SellPortionAsk` read the position once at the start (so a fast fill on the partial can't shrink the stop's share count) and do nothing when flat. They then cancel all open orders for the symbol. The limit sells use the same route as the entry hotkeys, `ARCA1L`. They used to use DAS's `LIMIT` route, the smart router, which sends the order to whatever route the broker has set up. The breakeven stops still use the `STOP` route. The breakeven stop-limit triggers at average cost with its limit $0.05 lower, so a fast drop can't skip past it; it can fill up to $0.05/share below cost. DAS rounds fractional share counts down, which sometimes leaves one share to sell by hand.

---

## Risk controls

| Control | Where | Behaviour |
|---|---|---|
| Arming required | `SetupArmed`, entry hotkeys | No entry without passing the non-negotiables. Each arm allows one entry. |
| Fixed dollar risk | `DynamicEntry`, `LimitEntry` | $3.75 planned risk, including the stop-limit offset |
| Half size until the first win | `DynamicEntry`, `LimitEntry`, `CheckForMultipleLosses` | $1.80 risk and 12 shares until the day's first rise in realized P&L (`$WonToday`). Setup Armed says "Half size until your first win." |
| Position caps | Entry hotkeys | 25 shares and $2,000 |
| Loss lockout | `CheckForMultipleLosses` | Each second, compares the account's realized P&L with the last value. A drop while flat counts as a loss (half a loss when the last entry was half size, `$LastEntryHalf`); any rise resets the count and sets `$WonToday`. At 2 losses it locks the montage and says "You'd rather take a break!": 2 full-size losers in a row, or 4 half-size losers before the first win. |
| Spike arm at half risk | `SetupArmedSpike`, `DynamicEntry` | Only within 3 minutes of a spike and with 1M volume. Always $1.80 risk (12-share cap), the stop placed by the script 2c under a half dollar, 15c limit offset. |
| Candle-size auto-disarm | `TestExtended` | Disarms and says "Candle size too large." when either candle-range blocker (25% of price, or the spike) is hit, except a spike arm. A spike arm is disarmed with "Spike over." 3 minutes after the last spike. |

Known limitation: `CheckForMultipleLosses` works from changes in realized P&L, not per trade. A partial exit at a profit followed by a breakeven stop that fills slightly lower can count as a loss.

---

## Chart levels

| Script | Draws | Line names |
|---|---|---|
| `FindIntradayLevels_1` | Open/high/low/close of the highest-volume 1-minute candle since 4:00 AM, limited to −20%/+50% of the current price | `1O`, `1H`, `1L`, `1C` + symbol |
| `FindIntradayLevels_2` | The same for the top **two** volume candles (the second in darker gray) | adds `2O`, `2H`, `2L`, `2C` + symbol |
| `DrawKeyResistance` | Level 1 lines, plus the session high (PM High / HOD / AH High, depending on `$MH`), plus the daily 200 SMA (purple) and 200 EMA (violet) | `PM High`, `HOD`, `AH High`, `200 SMA`, `200 EMA` + symbol |
| `Draw5MinEMA` | The 5-minute 9 EMA as a dashed line on Chart1. Updated only when the EMA moves a full cent or the symbol changes. On the same symbol the existing line is moved (its `Price` is set) rather than deleted and redrawn. After a symbol change the line `GetTrendLine` finds may still be on the old symbol, so it is deleted and a new one drawn. | `5Min9EMA` |
| `TestStop` (while armed) | 1R target (green) and stop (red), at most every 2 seconds. On the same symbol an existing line is moved rather than deleted and redrawn; after a symbol change it is deleted and redrawn (`$R1_SYMBOL`/`$S1_SYMBOL`). | `R1`, `S1` |

All level lines are solid (`LineStyle=0`). `R1`/`S1` and `5Min9EMA` use `LineStyle=2` (dashed).

Cleanup: `CleanupLines` (200s, intraday levels, session high), `CleanupLines_Intraday` (1x/2x lines) and `CleanupLines_Risk` (R1/S1, run by `SetupDisarmed`). The draw buttons run the matching cleanup before drawing.

Notes:

- The level scans count back `(seconds since 4 AM) / 60` bars from now, so they assume `GetSecond()` returns Eastern time. On thinly traded premarket symbols with missing minutes, the scan can reach the previous day's bars.
- Entering a trade doesn't run `SetupDisarmed`, so R1/S1 stay on the chart during the trade.

---

## Test scripts

All of these are in `Tests/`, except `Speak_Price_Action` and `Draw5MinEMA`, which are directly in `Strategies/SmallCap/`.

| Script | Runs | Sets | Button |
|---|---|---|---|
| `TestPrice` | chart update | — | `btn_price` (green $2–10, orange $1–2 / $10–20 / halted, red ≥ $20) |
| `TestVWAP` | chart update | `$VWAP`, `$ABOVEVWAP` | `btn_vwap` |
| `TestGap` | chart update | `$Gap`, `$GAPPER`, `$YCLOSE` | `btn_gap` (green ≥ 10%, red below, orange "N/A" with no previous close) |
| `TestRVOL` | chart update | `$RVOL` = higher of (today's volume ÷ 10-day average daily volume) and DAS's RVOL. The daily average is cached per symbol; DAS's RVOL is read every run. | `btn_rvol` (green > 5) |
| `TestSpread` | chart update | `$Spread` | `btn_spread` (green < $0.05, orange to $0.10, red above) |
| `TestPriceChange` | chart update | `$PriceChange`: % move since the previous 1-minute close | — |
| `TestExtended` | 1s | `$AverageRange4`, `$AverageRange10`, `$Rng4Pct`, `$SpikeMultiple`, `$SpikePct`, `$SpikeNow` (1 while the spike condition holds), `spike_<SYM>` (the last second the spike was seen, for `Setup Armed Spike`), `$EXTENDED`, distance from the 9 EMA. Disarms on a candle-size blocker (not a spike arm), and ends a spike arm 3 minutes after the last spike | `btn_extended`, `btn_range` (`Rng4: $0.50 (17.3%) Spike: 1.1x`; orange when the 4-candle average is above 10% of price, red past either arming limit), `btn_risk` (`Risk per candle: 1.33R`: the 10-candle average range in R at the full share count, `$AverageRange10 / .15`; the same at full and half size) |
| `TestVolume` | 1s | `$VOL` (today's volume) | `btn_vol` (green ≥ 1M, orange ≥ 750K) |
| `TestStop` | 1s | Preview of the DynamicEntry calculation, including half size before the day's first win and the spike entry's buy price, stop and half risk while spike-armed | `btn_stop`, `btn_riskpershare`, `btn_shares` ("(half)" added at half size, "(spike)" while spike-armed), `btn_plannedrisk` (R of this trade's allowed risk; "N/A" with no stop price or under 1 share, e.g. a stop at or above the ask); draws R1/S1 while armed |
| `Test_ST_RVOL10` | 1s (average refreshed each new bar and on symbol change) | `$ST_RVOL10`: the current bar's volume projected to a full minute (`volume × 60 ÷ (seconds into bar + 1)`) ÷ average of the last 10 bars. For the first 15 seconds of a bar it uses the last finished bar's ratio instead (`$ST_RVOL10_LAST`). 0 when there is no average. | — |
| `Test_Candle_Color` | 1s | `$CANDLE_COLOR_0..4`, `$CANDLE_COLOR_0_VAL` | — |
| `Test_Candle_Type` | 1s | `$CANDLE_TYPE`, `$CANDLE_BIAS`, `$SHORT_TERM_TREND`, `$CANDLE_CONFIRMATION`, `$SECONDS_IN_MINUTE` | `btn_candle_type`, `btn_candle_confirmation` (coloured only in the last 30 seconds of the bar) |
| `Test_ST_PriceContext` | 1s | `$PricePosition`: 0–100 position within the last 5 bars' range (50 if the range is flat) | — |
| `Test_ST_InterpretVol` | 1s | `$ST_Interpretation`: Strong Buying/Selling, Consolidating High/Low, Pullback From High, Bounce From Low, Quiet Pullback, Weak Bounce, Neutral | `btn_st_interpret` |
| `Test_Retracement` | 1s | `$SESSIONLOW`, `$SESSIONHIGH`, `$RETRACE50` | — |
| `Test_Pattern` | 1s | `$CANDLE_PATTERN`, `$BULLISH_IMPULSE`, `$REVERSAL` | `btn_pattern` (ladder); speaks "Possible Reversal" once per bar (the impulse patterns aren't spoken) |
| `Test_Dip` | 1s | `$DIPREASON`, `$DIPSPEECH` | `btn_dip` (ladder) |
| `Test_Curl` | 1s | `$CURLBLOCKED`, `$CURLCAUTION` | `btn_curl` (ladder) |
| `Speak_Price_Action` | 1s | — | Speech only |
| `Test_MarketHours` | 1 min | `$MH` = `PM` (before 9:30), `MH`, `AH` (from 16:00) | — |
| `TestDaily` | 1s, 1 min | `$D200SMA`, `$D200EMA`, `$D9EMA`, `$D20EMA` (cached per symbol) | `btn_dailyavgs` (red within 20% under the 200, orange below it, green ≥ 50% below it; above both 200s, green "Above Daily Avgs" when above the daily 9 or 20 EMA, red "Above 200, Below 9/20" when above neither) |
| `TestMACD` | 1s, 1 min | `$MACDHist0`-`$MACDHist4` (histogram, MACD minus signal, for bars 0 to -4); `$MACD`, `$Signal` (last finished bar); `$MACDReady` (0 while any of the 4 finished bars reads exactly 0.000000 or is before the chart's first bar); `$MACDState` from the finished bars: 0 no data, 1 open, 2 fading (above 0 and down 3 bars in a row), 3 closed and not rising 2 bars, 4 closed and rising 2 bars; `$MACDLiveState`, the same with the forming bar as the newest, worked out only from second 40 of the minute (0 before that); `$MACDLiveCurl`, 1 when `$MACDState` is 3 but the last finished bar rose and the forming bar is rising too (all minute) | `btn_macd` shows the finished-bar state, orange "MACD Curling" when `$MACDLiveCurl` is 1, or the forming bar's when that blocks and the finished bars don't: green "MACD Open", red "MACD Fading", red "MACD Closed", orange "MACD Curling", gray "MACD: No Data" |
| `TestEMAAlignment` | 1s, 1 min | `$MOVINGAVGSALIGNED`, `$ABOVE9EMA`, `$EMA9`, `$EMA20` (Setup Armed blocks when the 9 is under the 20) | `btn_emas` (green when 9 > 20 > 200) |
| `TestEMATrendState` | 1s, 1 min | `$EMA_TREND_STATE`: 1 up, 2 sideways, 3 down, 0 no data. Uptrend needs the 9 EMA up > 0.05% over 5 bars and the 20 EMA up > 0.10% over 10 bars. When the chart doesn't have that many bars yet (bars before its first bar read `"0"`), it compares with a shorter lookback: 9 EMA 5 -> 3 bars, 20 EMA 10 -> 5 -> 3 bars. With fewer than 3 bars it's 0 (no data). `$EMA_TREND_TEXT` is the button text; the button is written only when it differs from `$EMA_TREND_SHOWN`, so it doesn't flash every second. | `btn_ematrend` (green UPTREND, orange SIDEWAYS, red DOWNTREND, gray NO DATA) |
| `TestFloat` | 1s | `$FLOAT` (millions) | `btn_float` (green under 20M, orange 20M to under 50M, red at 50M or more, orange "N/A" with no float data, orange "(OK'd)" when marked with the Float button). A float of 0 still passes the arming rule, with the spoken warning "No float data." |
| `TestETB` | 1s, symbol change | `$ETB`, `$HTB`, `$SSR`. `$ETB_TEXT` is the button text; the button is written only when it differs from `$ETB_SHOWN`, so it doesn't flash every second. | `btn_etb` (SSR green, HTB orange, ETB red, otherwise gray "Shortable: No") |

### Candle and pattern detection

**`Test_Candle_Type`** classifies the current bar. The checks run in order and the last match wins:

1. Doji
2. Topping Tail, Bottoming Tail
3. Mostly Full Bodied
4. Hammer / Hanging Man
5. Inverted Hammer / Shooting Star
6. Spinning Top
7. Dragonfly / Gravestone Doji
8. Bullish / Bearish Engulfing

The short-term trend (UPTREND, DOWNTREND or SIDEWAYS, from 3 bars of higher or lower highs and lows) decides between pairs such as Hammer and Hanging Man. Each type maps to a bias: BULLISH, BEARISH or Indecision. On the next bar, the previous bias is **Confirmed** if price closes beyond the prior bar in the same direction, or **Rejected** if it closes beyond it the other way. "Doji" is spelled "Doh-gee" in the speech text so it's pronounced correctly.

**`Test_Pattern`** looks for patterns across several bars:

- **Bullish Impulse, single candle:** the last finished bar is green, its high is ≥ 3% above its open, and its volume is ≥ 250K.
- **Bullish Impulse, multi-candle:** the last 4 bars range ≥ 3% from low to high, have higher highs and higher lows, and total ≥ 250K volume. If the volume is too low, it shows "Low Volume Impulse".
- **Possible Reversal:** the last bar made a lower low than the one before, and the current bar holds that low and breaks its high. This sets `$REVERSAL=1`.

### Dip and curl checks

**`Test_Dip`** runs the caution checks first and the blockers after them. The last condition that matches sets the label, so a blocker always wins:

| Type | Condition | Label |
|---|---|---|
| Caution (orange) | Price below the 9 EMA while the 9 EMA is above the 20 EMA | Bullish EMA |
| Caution | 3 bars of lower highs and lower lows | Lower Lows |
| Blocker (red) | Below VWAP | Below VWAP |
| Blocker | Within $0.01 of the low of day | Near LOD |
| Blocker | Below the 50% retracement of the day's range | 50% Retrace |
| Blocker | 9 EMA below 20 EMA | Bearish EMA |

**`Test_Curl`** is blocked (red) unless the 9 EMA is above the 20 EMA **and** `$EMA_TREND_STATE` is 1 (uptrend). It shows caution (orange) when `$ST_RVOL10 < 1.0`. Because `$ST_RVOL10` is the projected pace, this no longer turns on just because a new minute has started.

Both speak their result only when it changes, and only if the ladder speaker toggle is on.

### Speech (Speak_Price_Action)

These run only while the setup is armed or you hold a position:

- **Live events:** spoken at most once per bar when `$ST_RVOL10 ≥ 1.5` (projected pace, so a surge can be announced from second 15):
  - "Strong Buying": price up more than 0.25% this bar.
  - "High Volume Pullback": price down more than 0.25%, in the upper half of the recent range.
  - "Strong Selling": price down more than 0.25%, in the lower half of the recent range.
- **Volume interpretation:** after second 53 of each minute, speaks `$ST_Interpretation` unless it's "Neutral".
- **Candle close:** after second 55, speaks the candle's colour, bias and type, unless it's a normal candle.

Nothing is spoken while the symbol is halted. The Mute button (`$SpeakCandleAction`) silences the candle and volume speech.

---

## Button scripts

In `Strategies/SmallCap/ButtonClickScripts/`:

| Script | Button | Action |
|---|---|---|
| `ArmSetup` | `btn_arm` | Arms the setup, or disarms it if it's already armed |
| `Catalyst` | `btn_news` | Cycles the catalyst state stored per symbol with `setvar("news_"+symbol)` |
| `FloatOverride` | `btn_float` | Marks the DAS float as wrong for this symbol (`setvar("floatok_"+symbol)`), or clears the mark, then reruns `TestFloat`. See Float override under the arming rules. |
| `Mute` | `btn_mute` | Turns `$SpeakCandleAction` on and off (🔊/🔇) and stops current speech |
| `PauseTests` | `btn_pausetests` | Turns `$RunTestsEnabled` on and off. Unpausing also reruns the symbol tests. |
| `SpeakDipAction` | `btn_speakdipaction` | Turns dip speech on and off. Turning it on speaks the current result. |
| `SpeakCurlAction` | `btn_speakcurlaction` | Turns curl speech on and off. Turning it on speaks the current result. |
| `DrawIntraday1` / `DrawIntraday2` | — | Clears the intraday lines, then draws the top 1 or top 2 volume candle levels |
| `DrawKeyResistance` | — | Runs `CleanupLines`, then `DrawKeyResistance` |
| `ColorButton` | — | Asks for a price and draws a yellow horizontal line there |
| `RiskPerCandle` | — | Asks for a share count into `$rpcval`. Not used: `TestExtended` shows the risk per candle in R, which doesn't depend on a share count. |
| `ExportChartData` | — | Runs the `ExportChartData` hotkey, which is too big to be a button click script. The hotkey captures the current symbol's 1-minute bars since 4 AM (at most 960, i.e. to 8 PM, stopping early where the chart's history starts), 12 five-minute and 12 daily bars with their study values, the current study values, and montage and quote fields into `$X_*` variables. It then saves every variable in memory with `SaveVarToFile("DASExport_<SYM>")`. Unpause the tests first so the file also holds their results. |

---

## Shared global variables

DAS variables are global and not case-sensitive (`$SetupArmed` and `$SETUPARMED` are the same variable). The most important ones:

| Variable | Set by | Meaning |
|---|---|---|
| `$MPRICE` | RunTests_Dispatch | Current price, from `StudyBar` |
| `$SetupArmed` | SetupArmed / SetupArmedSpike / SetupDisarmed / entries | 1 while a setup is armed |
| `$OKtoArm` | SpeakTestResults | 1 if no non-negotiable failed |
| `$RunTestsEnabled` | PauseTests | Turns the test groups on |
| `$SpeakCandleAction`, `$SpeakDipAction`, `$SpeakCurlAction` | Button toggles | Speech switches |
| `$MH` | Test_MarketHours | `PM` / `MH` / `AH` |
| `$CURRENT_BAR_TIME` | RunTests_Dispatch | Time of the current 1-minute bar |
| `$Losses`, `$TEMPTOTAL` | CheckForMultipleLosses | Loss counter (a half-size loss adds 0.5) and last realized P&L |
| `$WonToday` | CheckForMultipleLosses | 1 after the day's first rise in realized P&L; until then DynamicEntry, LimitEntry and TestStop use half size |
| `$LastEntryHalf` | DynamicEntry, LimitEntry | 1 if the last entry sent was half size |
| `$SpikeArmed` | SetupArmedSpike (cleared by SetupArmed, SetupDisarmed, DynamicEntry) | 1 while armed with `Setup Armed Spike`; DynamicEntry and TestStop then use the spike entry |
| `$SpikeMode` | SetupArmedSpike | 1 only while `Setup Armed Spike` runs `SpeakTestResults` |
| `$selectedsymbol` | RunTests_Dispatch (also RunTests_Symb, on unpause) | The montage symbol last seen, used to detect a symbol change |
| `$DISPATCH_MAXDUR`, `$DISPATCH_MAXAT`, `$DISPATCH_UNFINISHED`, `$DISPATCH_UNFINISHEDAT`, `$DISPATCH_SLOW`, `$DISPATCH_SLOWLAST`, `$DISPATCH_SLOWPREV` (and `$CHARTUPD_MAXDUR`, `$CHARTUPD_MAXAT` from RunTests_ChartUpdate) | RunTests_Dispatch | Timing check: longest run, runs that never finished and where slow runs spent their time (see [How the scripts are triggered](#how-the-scripts-are-triggered)). Shown by `ShowDispatchTiming`. |

Values that have to survive a symbol change use `setvar`/`getvar` with the symbol in the key: `news_<SYM>`, `floatok_<SYM>`, `pattern_<SYM>`, `spike_<SYM>`, `CANDLE_*_<SYM>`.

---

## Hotkey names vs. filenames

Most filenames match the DAS hotkey name that `exechotkey()` calls. These don't:

| `exechotkey(...)` name | File |
|---|---|
| `Setup Armed` | `SetupArmed` |
| `Setup Disarmed` | `SetupDisarmed` |
| `Setup Armed Spike` (its own key, not called by other scripts) | `SetupArmedSpike` |
| `Test_PriceChange` | `Tests/TestPriceChange` |
| `TestEmaTrendState` | `Tests/TestEMATrendState` |
| `Sell @ Bid` | `Sell Bid` |
| `Sell @ Ask` | `Sell Ask` |

These hotkeys are called but aren't in this repo: `CatalystButtonColor` (from RunTests_1sec and RunTests_Symb; `Strategies/LargeCap/` has a copy).

---

## LargeCap

In `Strategies/LargeCap/`. Every planned script is written, but few have been checked in DAS yet: use a training account until the checks in the to-do list pass. The agreed rules and the open checks are in [Strategies/LargeCap/TODO.md](Strategies/LargeCap/TODO.md).

### Arming, long and short

`SetupArmed` (hotkey `Setup Armed`) reads the stop in the montage price field to decide the side, so **set the stop before arming**:

| Stop | Result |
|---|---|
| Below the bid | Long: `$TradeSide=1` |
| Above the ask | Short: `$TradeSide=-1` |
| Not set, or from the bid to the ask | "Set your stop first." or "Stop is inside the spread."; not armed |

It then runs `SpeakTestResults`. If nothing blocks: `$SetupArmed=1`, `$ArmedSide` holds the side, `$ArmedStrategy="LargeCap"`, the button reads "Disarm Long" or "Disarm Short", and you hear "Armed. Long." or "Armed. Short." Every press starts by disarming, so a blocked press never leaves an old arm on.

**Non-negotiables,** in order. The first one that fails is spoken, then "Non-Negotiable."

| Rule | Blocks when |
|---|---|
| Time | Before 9:31 |
| Price | $20 or under |
| Volume | Under 1M today |
| Opening volume | From 9:35: `$OPENRVOL` under 1 (9:30 to 9:35 against the last 4 days). No data (0) doesn't block. |
| MACD | Long: closed (below its signal line), "Macdee is closed.", or fading, "Macdee is fading." Short: open (above it), "Macdee is open.", or the gap below it shrinking 3 bars in a row, "Macdee is closed but curling up." The words describe the chart, not the side. SmallCap's finished-bar and forming-bar rules, except that the forming bar never lifts a block (no `$MACDLiveCurl`) |
| 9 and 20 EMA | 9 under the 20 for a long, over it for a short |
| VWAP | Wrong side of VWAP, unless the 9 is past the 20, the EMA trend goes the trade's way and `$ST_RVOL10` is at least 1 |

**Warnings,** in order: half size until the first win; after 10:30; opening volume missing, under 1x (before 9:35) or under 2x; gap under 2% either way; wrong side of VWAP; MACD closed but curling up (long) or open but fading (short); a daily 200 within 5% in the way; extended (4 average candles or more from the 9 EMA, the trade's way); trend sideways or against the trade; spread over 0.1% ("moderate") or 0.2% ("wide") of price; catalyst orange (poor or old news) or red (no news).

Not used: float, borrow/SSR, patterns and reversal, near the high, and candle size limits.

### DynamicEntry, long and short

The file `DynamicEntry` is two DAS hotkeys that differ only in the line `$EntryPrice=$MONTAGE1.Ask;` (`.Ask` or `.Bid`). Both work for longs and shorts. The side is the one stored when arming (`$ArmedSide`), never worked out from this press.

| Hotkey | Long | Short |
|---|---|---|
| `Dynamic Entry @ Ask` (Alt+1) | Limit buy at the ask: fills now | Limit sell at the ask: waits |
| `Dynamic Entry @ Bid` (Ctrl+1) | Limit buy at the bid: waits | Limit sell at the bid: fills now |

An entry that waits uses up the arm even if it never fills. While flat, `Sell @ Bid` cancels it.

| | Long | Short |
|---|---|---|
| Stop must be | Below the bid | Above the ask |
| Attached stop | Sell stop-limit, limit under the stop | Buy stop-limit, limit over the stop |

- **Limit offset:** 0.1% of the entry price, at least $0.05 (SmallCap uses a flat $0.05).
- **Size:** risk per share is the stop distance plus the offset. Same limits as SmallCap: $3.75, 25 shares, $2,000, and half size (12 shares, $1.80) until the first win. Shares round down; a stop too wide for one share sends 0 shares, which DAS rejects.
- **Refuses,** with a spoken reason and without using up the arm: any position in the symbol, not armed, armed by SmallCap, stop missing or on the wrong side, or 5 cents or less from the entry.
- **After an entry:** the arm is used up, `$PosSide` (1 or -1), `$PosSideSymbol` and `$PosSideTime` record what was entered and when, for the exits, and `$LastEntryHalf` is set for the loss lockout. DAS forgets these on a restart.
- **Confirmed in DAS (2026-12-30, with `LimitEntry`):** a sell while flat opens a short, and its attached buy stop works (`ACT:BUY` with `QTY:Pos`).

### LimitEntry, long and short

SmallCap's [LimitEntry](#limitentry-limit-buy-at-a-clicked-price) for both sides: a resting limit order at a price you pick. Set the stop and arm first (that picks the side), then double-click the entry price and press the hotkey. If you forget the double-click, the price field still holds the stop you armed with, and the order goes there.

- **Order:** a long buys at the clicked price, a short sells at it (`ARCA1L`, `DAY+`). It says the limit and the stop, e.g. "Limit short 200, stop 200.4".
- **Stop:** half the 10-candle average range (`$AverageRange10`, from `TestExtended`) past the limit, at least $0.10. It replaces the stop you armed with, and doesn't move while the order rests. The limit offset is `DynamicEntry`'s.
- **Size:** `DynamicEntry`'s limits: $3.75, 25 shares, $2,000, and half size (12 shares, $1.80) until the first win. At $200 with a $0.80 average candle: $0.40 stop, $0.20 offset, 6 shares.
- **Refuses,** without using up the arm: any position in the symbol, not armed, armed by SmallCap, no price set, a limit that would fill right away (a long above the ask, a short below the bid), or a stop already reached (a long's at or above the bid, a short's at or below the ask).
- **After an entry:** sets the same variables as `DynamicEntry`, for the exits and the loss lockout.
- **Known limitations:** just after the open the average still includes quiet premarket candles, so the stop can be too tight. As in SmallCap, nothing cancels a resting order when conditions change, and `TestStop` doesn't preview it. The half-candle stop was only tested on small caps.

### Exits, long and short

| Hotkey | What it does |
|---|---|
| `Sell @ Bid` | Closes everything now. The Max Loss Failsafe alert calls it by this exact name. |
| `Sell @ Ask` | In profit: waits at the better price (the ask for a long, the bid for a short). Otherwise says "Trade is not profitable, closing now" and closes everything now. |
| `Sell 1/4 @ Bid`, `Sell 1/2 @ Bid`, `Sell 3/4 @ Bid` (file `SellPortion`) | Closes that part now, with a breakeven stop on the rest |
| `Sell 1/4 @ Ask`, `Sell 1/2 @ Ask`, `Sell 3/4 @ Ask` (file `SellPortionAsk`) | In profit: that part at the better price, with a breakeven stop on the rest. Otherwise closes everything now. |
| `Rebuild Stop` (file `RebuildStop`) | Replaces the stop with one for the whole position at the montage price. A long's sells below the bid, a short's buys above the ask. |
| `Rebuild Stop at Breakeven` (file `RebuildStopAtBreakeven`) | The same at average cost, only in profit |

- **Confirmed in DAS on a short (2026-12-30):** `Sell @ Bid`, `Sell @ Ask` and the 1/2 partials, including the breakeven buy stop. The 1/4 and 3/4 keys differ only in `$XPART`.
- **Side:** each one first runs `ExitPrepare`, which sends nothing. `$MONTAGE1.Pos` is always positive, so it reads the account position's `Share`, which is negative for a short. That fills in a moment after an entry, so for 10 seconds after `DynamicEntry`, or while DAS shows 0, it uses `$PosSide` if it's for this symbol. A short is bought back.
- **Side not known:** says "Side unknown. Close it by hand.", sends nothing and leaves the open orders alone. This also applies to the Failsafe.
- **`ExitPrepare` missing from the hotkey file:** the exits do nothing, and the stop stays.
- **Close now price:** $0.10 or 0.1% of the price past the bid or ask, whichever is more. The breakeven stop's limit offset is the same as `DynamicEntry`'s.
- **Partials:** each file is three DAS hotkeys that differ only in `$XPART=.75;` (`.25`, `.5` or `.75`). `ExitPrepare` turns it into whole shares, rounded down but at least 1, so there's always a share left to protect (3 shares at 3/4: 2 and 1). One share is closed completely.
- **Flat:** `Sell @ Bid` and `Sell @ Ask` cancel the open orders; the partials do nothing.
- **Rebuild keys:** they check before they cancel, so a refused press keeps the old stop and other orders. They say "No position." when flat, "Long. Stop must be below the bid. Old stop kept." or "Short. Stop must be above the ask. Old stop kept." for a wrong or missing price, and "Not in profit. Old stop kept." for breakeven at a loss. The limit offset is `DynamicEntry`'s, and the stop price stays in the montage price field. Both work on a long in DAS (2026-12-30); on a short they are only tested in the simulator.
- SmallCap's versions of the sell and rebuild keys always sell, so don't copy them into the LargeCap file: on a short they would add to the position.

### TestOpeningVolume

Runs every second, after `TestVolume`. Sets `$OPENRVOL`: the volume of today's 9:30 bar on `Chart5` divided by the average of the same bar on the last 4 trading days (0 = no data). It looks back 100 bars a second, so a new symbol takes about 10 seconds, longer if `Chart5` is slow to load. If a day is missing it looks again after 5 seconds, and after 6 looks once a minute. The button says "Open Vol: loading" meanwhile, and the opening volume rule can't block yet. Like the other tests, it only runs while the tests are unpaused. From 9:30 to 9:40 it follows today's bar live.

It needs a Chart1 button named `btn_openvol`, which shows the days found: "Open Vol: 1.5x (4d)". Green from 2x, orange from 1x (or any lower value before 9:35), red under 1x, gray with no data.

### TestStop and SetupDisarmed

`TestStop` (1 sec) previews the `DynamicEntry` calculation for either side, so the two must be changed together. It shows the key that fills now; the key that waits enters closer to the stop, so it can send slightly more shares at the same risk. The stop button shows the side before arming ("Long Stop: 199 (1.00)"). With no preview the risk button says why: "Price not Set", "Stop in Spread", "Wrong Side" (armed the other way) or "No Shares" (too wide for one share). While armed it draws `R1` (1R target) and `S1` (stop), and looks for the lines on each update, so they come back after a re-arm.

`SetupDisarmed` works as in SmallCap and also clears `$ArmedSide` and `$ArmedStrategy`.

### Shared tests and dispatchers

The dispatchers run the same scripts in the same order as SmallCap, without `TestFloat`, `TestETB`, `Test_Pattern`, `Test_Dip`, `Test_Curl` and `Test_Retracement` (which only feeds `Test_Dip`), and with `TestOpeningVolume` added. These differ from SmallCap; the rest are copies:

| Script | LargeCap |
|---|---|
| TestPrice | Red at $20 or under, green above |
| TestGap | Green from 2% up or down, orange under that; one decimal |
| TestVolume | Red under 1M, green from 1M |
| TestSpread | % of price: green to 0.1%, orange to 0.2%, red above |
| TestRVOL | Green from 2x, orange from 1x or with no data, red under 1x. Display only. |
| TestExtended | Measures both ways from the 9 EMA: orange from 2 average candles, red from 4. Candle size is shown but never blocks or disarms; no spike code. Risk per candle uses the planned shares, "N/A" without a plan. |
| Speak_Price_Action | Speaks while in any position, long or short |
| RunTests_Dispatch | `btn_armed` shows "LargeCap" with the company, "LargeCap: Long Armed." / "Short Armed.", or a warning in orange if another strategy armed |

LargeCap doesn't use patterns, dips or curls, so nothing updates `btn_dip`, `btn_curl` and `btn_pattern` on the ladder. Delete them and the two speech buttons from the LargeCap layout (`Default-LargeCap.dsk`), or they keep showing old SmallCap results. The other button and event scripts are part of the DAS layout and call hotkeys by name, so SmallCap's are used for both.

### Opening range buttons

Four Chart1 buttons draw horizontal lines. Clicking one replaces the lines of the last one.

| Button script (`ButtonClickScripts/`) | Range |
|---|---|
| `DrawOR5` | 9:30 to 9:35 |
| `DrawOR15` | 9:30 to 9:45 |
| `DrawOR30` | 9:30 to 10:00 |
| `DrawOR60` | 9:30 to 10:30 |

Each sets `$OR_MINUTES` and runs the `DrawOpeningRange` hotkey, which runs `CleanupLines_OpeningRange` and then draws:

| Line | Level | Colour |
|---|---|---|
| `PMH`, `PML` | Premarket high and low, 4:00 to 9:30 (overnight trades before 4:00 don't count) | Blue |
| `PDH`, `PDL` | Prior day's high and low, regular session, from the daily chart | Gold |
| `5m High`, `5m Low` (or `15m`, `30m`, `60m`) | High and low of the range | Teal |

- The lines don't move by themselves. A premarket click draws the premarket levels so far; click again for new ones.
- Clicked before the range has finished, it draws the range's high and low so far and says "15 minute range is not finished." Those lines don't move, so click again once it has finished. Before 9:30 there is no range yet, so only the other four are drawn.
- Lines are drawn however far they are from the price (no −20%/+50% limit as in SmallCap).
- Line names end with the symbol, like the SmallCap level lines. A level with no data is skipped.

---

## Legacy: DynamicSizingBeta/

In `Strategies/DynamicSizingBeta/`. An earlier version of the scripts, **no longer in use**, kept for reference. It uses the older bare-montage syntax (`Price=`, `Pos`) and has ideas not yet carried over:

- position size that grows with the day's realized P&L;
- a peak-profit drawdown lockout;
- risk state saved to a file (`SaveVarToFile("TradingRiskState")`) and restored on startup.

Its `DesktopLoadScript` would replace the main one, so don't paste it into DAS.

---

## DAS behaviour to know

- **Divide by zero doesn't error; it returns 0** (`MsgBox(14/0)` shows `0`). Some scripts still guard against it where 0 would be misleading, such as `$PricePosition`.
- **Fractional share counts are rounded down.**
- `GetBar(0)` is the bar still forming; `GetBar(-1)` is the most recent finished bar.
- `GetStudyVal("Study", ByBarNum, n)` returns a string such as `AVG:3.751`, which `TestEMATrendState` and `TestMACD` parse with `SubString`, then turn into a number with `Round(text, 3)` (`TestMACD` uses `Round(text, 6)`, since histogram values are often only 0.001 apart).
- `Round(x, n)` keeps the decimals asked for in the number itself, but DAS **shows** a number as text with at most 4 decimals, rounded: `MsgBox(Round("0.012345",6))` shows `0.0123`, while `(Round("0.012345",6)-0.0123)*10000` shows `0.45`.
- `Round(x,103)` returns a 2-decimal **string** for display (`"123.45"`), not a number.
- `Round(x)` with no decimals **drops the fraction** instead of rounding (`Round(92.9694)` gave 92 in `TestGap`), so `DynamicEntry`'s share count always rounds down. `Round(x,1)` and `Round(x,2)` do round (`Round(10.088965,1)` gave 10.1).
- `SaveVarToFile(name)` writes every variable in memory to a file as `$var=value;` lines, in no particular order. Strings are in double quotes, numbers are written with at most 4 decimals, and variables created with `setvar` are included. Window and bar objects aren't saved. `LoadVarFromFile(name)` reads them back.
- Per-bar study text has a newline at the end, and some kinds start with a space: `" AVG:0.893\n"`, `" VWAP:0.780\n"`, `"MACD:0.005628, Signal:0.007296\n"`. That's why `TestEMATrendState` uses `SubString(x, 5, StrLen(x)-1)`. Per-bar values have 3 decimals.
- Bar `.Time` looks like `"20261124 13:37:00"`. Minutes with no trades have no bar, so `GetBar(-n)` is n bars back, not n minutes. On a thin stock, `GetBar(0)` can be a bar that has already closed.
- `GetBar(-n)` before the first bar on the chart returns an empty bar: `Time` is `""`, prices and volume are 0, and `GetStudyVal(..., ByBarNum, -n)` returns `"0"`.
- `GetSecond()` is seconds since midnight in the same time zone as the bar times (49927 = 13:52:07 during the 13:52 bar).
- `GetStudyVal("Study9EMA")` with no window in front reads **Chart1**, even though Chart5 also has a `Study9EMA`.
- Lines are created as global and then made specific to the symbol with `GlobalTrendLineToLocal`. `GetTrendLine` only finds lines on the chart's **current** symbol.
- `LineStyle=0` is a solid line. `1` is not solid.
- `$MONTAGE1.Hi`/`.Lo` (and the daily bar) cover the **regular session only**, from 9:30. After the open, "Price is too close to the highs" ignores the premarket high: NRSN's premarket high was 4.68, its montage high 2.82 (seen in four exports). What the montage shows before 9:30 isn't known yet.
- `StudyMACD` reads exactly `MACD:0.000000, Signal:0.000000` until the chart has about 26 bars, and the signal line stays `0.000000` until about 34. The count starts at the chart's first bar, so a stock whose chart starts at 08:02 has no usable MACD until about 08:36 (seen on NRSN). `TestMACD` shows "MACD: No Data" until then (it needs 4 finished bars with values), and Setup Armed neither blocks nor warns on MACD. The same short history affects `TestEMATrendState`'s lookbacks, which is why it falls back to shorter ones.

---

## Deploying changes

1. Edit the file here and commit it.
2. In DAS, open the hotkey, button or event script with the matching name (see [Hotkey names vs. filenames](#hotkey-names-vs-filenames)) and paste in the new contents.
3. Copy dependent scripts together. For example, `Test_Dip` relies on `Test_Retracement`, and the dispatchers must call any new test.
4. Test in a training account (`TR…`) before trading live.
