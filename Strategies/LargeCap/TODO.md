# LargeCap: running list

Started 2026-12-24. Being built; **don't trade with `Hotkey-largecap.htk` yet**: it has no exits and no loss lockout.

## Check in DAS (training account)

- [ ] **Is `Pos` negative for a short, or always positive?** One position at a time. Run this holding 1 share long, close it, then run it holding 1 share short:

  ```
  MsgBox("Pos " + $MONTAGE1.Pos + "  Avg " + $MONTAGE1.AvgCost);
  ```

  This decides how the exits tell a short from a long. If they can't, `Sell @ Bid` would add to a short instead of closing it.
- [ ] **Does `$MONTAGE1.SELL=Send;` while flat open a short?** Send 1 share. Note any message about borrowing or SSR.
- [ ] **Does a short entry get its stop attached?** With `DynamicEntry` pasted, short a small size and check that a buy stop-limit appears above the entry, for the right number of shares. It uses `ACT:BUY` and `QTY:Pos`, which has only been used for longs so far. Do this before any live short.
- [ ] **How far back does the `Chart5` window go?** The opening volume rule needs today plus the last 4 trading days.
- [ ] **Opening range buttons:** paste `DrawOpeningRange` and `CleanupLines_OpeningRange` as hotkeys and `DrawOR5` / `DrawOR15` / `DrawOR30` / `DrawOR60` into four Chart1 buttons. Check:
  - the prices against the chart, on a stock with overnight trades;
  - that the labels and colours are readable;
  - that a line far from the current price doesn't squash the chart;
  - that the lines stay on their own symbol after a symbol change.
- [ ] **A second tab:** can the same montage and chart show on both tabs? Do the timer and chart scripts keep running for a tab that isn't showing? What happens when a script writes to a button that doesn't exist?
- [ ] **Are `RunTests_Symb`, `CleanupLines` and `CleanupLines_Risk` in `Hotkey.htk`?** They weren't found in the file on 2026-12-24, but scripts and buttons call them.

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
| Float, borrow/SSR, patterns, near the high, candle size limits | Not used |

- **Setups:** opening range breaks, and pullbacks to the 9 EMA or VWAP.
- **Direction:** the same `DynamicEntry` key buys or shorts. A stop above the price means short. The side is fixed when arming ("Armed. Long." / "Armed. Short."), and the entry refuses if the stop has moved to the other side.
- **Risk:** as SmallCap: $3.75, 25 shares, $2,000. The stop-limit offset is 0.1% of the price, at least $0.05. Half size until the first win and the two-loss lockout are shared by both strategies. A stop too wide for 1 share gives 0 shares, which DAS rejects; that's fine.
- **Exits:** as SmallCap (75% partial, breakeven stop on the rest), in whole shares, and working for shorts too.

## Not built yet

- [ ] Leave the candle-size auto-disarm ("Candle size too large.") and the spike code out of LargeCap's `TestExtended`.
- [ ] Opening volume test (`$OPENRVOL`), once the `Chart5` history is known.
- [x] Arming: `SetupArmed` and `SpeakTestResults` (added 2026-12-24, tested in the simulator only).
- [x] `DynamicEntry` for longs and shorts (added 2026-12-24, tested in the simulator only). Sets `$PosSide` / `$PosSideSymbol` for the exits.
- [ ] `TestStop`, `SetupDisarmed` (it must also clear `$ArmedSide`) and the exits. To be proposed before they're added.
- [ ] Bring over the shared tests and dispatchers from SmallCap. Arming reads their results, so it blocks on volume until they run.
- [ ] Show which strategy is loaded on `btn_armed`, and refuse to enter on an arm from the other strategy.
- [ ] The Max Loss Failsafe alert runs `Sell @ Bid`, so that hotkey must cover shorts before any short is traded.
