# SmallCap: running list

## Check in DAS

- [ ] **LimitEntry: does the attached stop cover a partial fill?** (added 2026-12-24). In the simulator, place a limit that fills in pieces and check the stop order's share count after the first fill and after the last. Don't use it live until this is known.

## Fix later

- [ ] **A blocked re-press leaves the setup armed** (found 2026-12-24, confirmed in the simulator). Press Setup Armed (Alt+O) while already armed, and if a rule now blocks, it says "Non-Negotiable." and the button goes back to "Arm Setup", but `$SetupArmed` stays 1 and `DynamicEntry` still buys. `SetupArmedSpike` has the same gap. The Arm button isn't affected (it disarms when armed). Fix: add `$SetupArmed=0;` to the blocked (`else`) part of `SetupArmed` and `SetupArmedSpike`, with a test in `UnitTests/tests/arming.json`. Until then: after hearing "Non-Negotiable." on a re-press, use Setup Disarmed.
- [ ] **R1/S1 lines don't come back after a disarm and re-arm with the same stop** (found 2026-12-24, confirmed in the simulator). `CleanupLines_Risk` deletes the lines, but `TestStop` only redraws one when its price differs from `$R1_Last` / `$S1_Last`. The red stop line stays missing until the stop or symbol changes; the green one comes back when the ask moves. Display only: the entry and its stop order aren't affected. Fix: set `$R1_Last=0;` and `$S1_Last=0;` in `CleanupLines_Risk`.
- [ ] **Catalyst meanings: fix the notes, not the warnings** (confirmed by the user 2026-12-24). Orange (state 2) = poor quality or old news, red (state 3) = no news. The spoken warnings already match: "Poor catalyst." for 2 and "No catalyst to account for move." for 3. What's wrong is the comments in `ButtonClickScripts/Catalyst` and the README (Trading workflow step 3 and the arming warnings list), which call orange "no news" and red "red flag". Also check `GUIDE.md`, and that `CatalystButtonColor` in DAS uses the same colours.
- [ ] **Partials on 1 to 3 shares leave shares with no stop** (noted 2026-12-24). `SellPortion` and `SellPortionAsk` cancel the stop, sell 75%, then place a stop for the rest. With 1 to 3 shares the rest rounds down to 0, so no stop is placed. Fix: use whole numbers (3 shares: sell 2, protect 1; 2: sell 1, protect 1; 1: sell it). The `Sell 1/2` and `Sell 1/4` hotkeys in DAS use the same calculation, so check those too.
