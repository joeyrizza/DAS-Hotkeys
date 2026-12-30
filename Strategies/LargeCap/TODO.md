# LargeCap: running list

Started 2026-12-24. All planned scripts are written and pass in the simulator. **Training account only** until the checks below pass.

## Check in DAS (training account)

- [x] **`Pos` is always positive,** also for a short (user, 2026-12-24). It can't tell the exits which side is held.
- [x] **The account's position shows the side** (user, 2026-12-24): `GetAccountObj($MONTAGE1.Account).GetPosition($MONTAGE1.Symbol).Share` is -1 for a 1-share short, while `Pos` is 1. It takes a moment to fill in after an entry, so the exits use `$PosSide` for the first 10 seconds.
- [x] **`Sell @ Bid` closes a short** (user, 2026-12-30): it bought back a 2-share short made with `LimitEntry`.
- [x] **The other exits on a short** (user, 2026-12-30): `Sell @ Ask`, `Sell 1/2 @ Bid` and `Sell 1/2 @ Ask` work as expected, including the breakeven buy stop on the rest.
- [x] **`$MONTAGE1.SELL=Send;` while flat opens a short** (user, 2026-12-30, with `LimitEntry`).
- [x] **A short entry gets its buy stop attached** (user, 2026-12-30, with `LimitEntry`): `ACT:BUY` with `QTY:Pos` works. `DynamicEntry` uses the same order lines.
- [x] **`Chart5` goes back to the morning of 12/18** on 2026-12-24 (seen on ANT): the 4 trading days the opening volume rule needs, with none to spare.
- [x] **`LimitEntry` works for longs and shorts** (user, 2026-12-30), with the right shares and stop.
- [ ] **`LimitEntry` in the first 10 minutes:** is the stop too tight? The average candle still includes premarket. The user is watching for this.
- [x] **Rebuild keys on a long** (user, 2026-12-30): `Rebuild Stop` and `Rebuild Stop at Breakeven` work.
- [ ] **Rebuild keys on a short:** check that each leaves one buy stop above the price for the whole position. On either side, check that a wrong press (wrong side of the price, or breakeven at a loss) keeps the old stop.
- [ ] **Opening range buttons:** paste `DrawOpeningRange` and `CleanupLines_OpeningRange` as hotkeys and `DrawOR5` / `DrawOR15` / `DrawOR30` / `DrawOR60` into four Chart1 buttons. Check:
  - the prices against the chart, on a stock with overnight trades;
  - that the labels and colours are readable;
  - that a line far from the current price doesn't squash the chart;
  - that the lines stay on their own symbol after a symbol change.
- [ ] **A second tab:** can the same montage and chart show on both tabs? Do the timer and chart scripts keep running for a tab that isn't showing? What happens when a script writes to a button that doesn't exist?
- [ ] **Opening volume:** make the Chart1 button `btn_openvol`, then compare the number with Chart5's 9:30 bars. It should say "(4d)" about 10 seconds after a symbol change.
- [x] **`RunTests_Symb`, `CleanupLines` and `CleanupLines_Risk` are in `Hotkey.htk`** (read from the file, 2026-12-24; an earlier search missed them).

## Rules agreed (2026-12-24)

| Rule | LargeCap |
|---|---|
| Price | Block at $20 or under |
| Time | Block before 9:31, warn after 10:30 |
| Opening volume, 9:30 to 9:35 against the average of the last 4 trading days | Block under 1x, warn under 2x (starting values, to be tested). Before 9:35 only warn. |
| Day's volume | Block under 1M |
| Gap | Warn under 2% either way |
| Spread | Warn over 0.1% of price, "wide" over 0.2% |
| News | Same as SmallCap: orange = poor quality or old news, red = no news. Warnings only. |
| VWAP, 9/20 EMA, MACD, daily 200 | Same as SmallCap, mirrored for shorts |
| Float, borrow/SSR, patterns, dips and curls, near the high, candle size limits | Not used |

- **Setups:** opening range breaks, and pullbacks to the 9 EMA or VWAP.
- **Direction:** the same entry keys buy or short: `Dynamic Entry @ Ask` and `Dynamic Entry @ Bid`, copies of `DynamicEntry` with one line changed. For a long the @ Ask key fills now, for a short the @ Bid key. A stop above the price means short. The side is fixed when arming ("Armed. Long." / "Armed. Short."), and the entry refuses if the stop has moved to the other side.
- **Risk:** as SmallCap: $3.75, 25 shares, $2,000. The stop-limit offset is 0.1% of the price, at least $0.05. Half size until the first win and the two-loss lockout are shared by both strategies. A stop too wide for 1 share gives 0 shares, which DAS rejects; that's fine.
- **Exits:** as SmallCap (1/4, 1/2 and 3/4 partials, breakeven stop on the rest), in whole shares, and working for shorts too.

## Not built yet

- [x] Opening volume test (`$OPENRVOL`, added 2026-12-24, tested in the simulator only).
- [x] Arming: `SetupArmed` and `SpeakTestResults` (added 2026-12-24, tested in the simulator only).
- [x] `DynamicEntry` for longs and shorts (added 2026-12-24, tested in the simulator only). Sets `$PosSide` / `$PosSideSymbol` for the exits.
- [x] `LimitEntry` for longs and shorts (added 2026-12-30, tested in the simulator only). Its stop, half the 10-candle average range, was only compared on small-cap charts.
- [x] `TestStop`, `SetupDisarmed`, and the shared tests and dispatchers (added 2026-12-24, tested in the simulator only). `btn_armed` shows the strategy.
- [x] The exits (added 2026-12-24, tested in the simulator only). `ExitPrepare` finds the side and is called by `Sell @ Bid`, `Sell @ Ask`, `SellPortion` and `SellPortionAsk`; `DynamicEntry` also sets `$PosSideTime`.
- [ ] SmallCap's `DynamicEntry` doesn't check which strategy armed, so it would accept a LargeCap arm. Disarm before switching hotkey files.
- [ ] Decide on the other hotkeys the shared buttons call: `ExportChartData`, `DrawKeyResistance`, `CleanupLines` and the intraday levels. They aren't in LargeCap, so those buttons do nothing while it's loaded.
- [x] `CatalystButtonColor`: copied from `Hotkey.htk`, with its comments corrected.
- [x] `RebuildStop` and `RebuildStopAtBreakeven` for longs and shorts (added 2026-12-30; works on a long in DAS, shorts tested in the simulator only). They use `ExitPrepare` for the side.
- [x] `Test_Dip`, `Test_Curl` and `Test_Retracement` removed (user, 2026-12-28): LargeCap doesn't use patterns.
- [x] The Max Loss Failsafe alert runs `Sell @ Bid` by name, which now covers shorts. If the side is unknown it only speaks.
