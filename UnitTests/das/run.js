#!/usr/bin/env node
// =========================================================
// DAS SCRIPT TEST RUNNER
// =========================================================
//
// node UnitTests/das/run.js test [tests/file.json ...]
//     Everything, in one go. Exit code 1 if anything fails.
//       1. check: every live script parses and passes the lint
//       2. the hand-written tests in UnitTests/tests/*.json
//       3. snapshots: the standard scenarios on every fixture give
//          the same buttons, speech, orders and variables as last
//          time they were accepted (UnitTests/snapshots/)
//
// node UnitTests/das/run.js snapshot [fixture ...]
//     Run the standard scenarios and save the results as the new
//     snapshot, after checking that a change shown by "test" is
//     the one you meant. Prints what changed. Default: all fixtures.
//
// node UnitTests/das/run.js check
//     Only the lint (see lint() below).
//
// node UnitTests/das/run.js run <fixture> <hotkey> [hotkey ...]
//     Run hotkeys on a fixture and print what they did.
//
// node UnitTests/das/run.js compare <fixture>
//     Run the test dispatchers and compare every variable with the
//     value DAS had in memory at export. Checks the interpreter
//     against DAS.
//
// node UnitTests/das/run.js replay <fixture> [options]
//     Replay the day minute by minute (das/replay.js) and write a
//     chart of where Setup Armed would block or warn, to
//     UnitTests/replays/<fixture>.html. Options:
//       --from=HH:MM --to=HH:MM  only show this part of the day
//       --samples=N   points per minute: 4 (default), 2 or 1
//       --spread=X    assumed bid/ask spread (default 0.02)
//       --out=FILE    where to write the chart
//       --json=FILE   also write the timeline as JSON
//       --param=NAME=VALUE  change a threshold (das/params.js), e.g.
//                     --param=nearHigh=0.05, --param=nearHigh=2%,
//                     --param=nearHigh=0.1and2% or --param=spikeMult=3
//
// node UnitTests/das/run.js publish [folder] [options]
//     Build the replay part of the trade-review site (default folder
//     UnitTests/site). First converts any export in UnitTests/exports
//     that has no fixture yet. Then writes <folder>/replay/:
//     index.html (list of days, and the viewer), engine.js (the
//     interpreter and the text of every live script, as they are
//     now), days.json and days/<fixture>.json for every fixture.
//     Upload with: aws s3 sync <folder>/replay s3://<bucket>/replay
//     Options:
//       --reconvert   convert every export again, replacing fixtures
//       --samples=N, --spread=X  as for replay
//
// <fixture> is a path or a name in UnitTests/fixtures, such as
// JAGX_20261124_1359.
//
// Options for run and compare:
//   --no-preset           don't load the variables DAS had in memory
//   --second=N            GetSecond() (seconds since midnight)
//   --set NAME=VALUE      set a variable first (repeatable)
//   --montage NAME=VALUE  change a montage field, e.g. Pos=20
//   --quote NAME=VALUE    change a quote field, e.g. Halted=1
//
// A tests file (UnitTests/tests/*.json):
//   { "fixture": "JAGX_20261124_1359",           default for its tests
//     "strategy": "LargeCap",                      optional: which scripts (default SmallCap)
//     "tests": [ {
//       "name": "...",
//       "fixture": "...",                             optional, per test
//       "run": ["Test_Retracement", "Test_Dip"],     hotkeys, in order
//       "preset": false,                              optional: start with empty memory
//       "vars": { "SETUPARMED": 1 },                  optional: set first
//       "montage": { "Pos": 20, "AvgCost": 11.5 },    optional overrides
//       "quote": { "Halted": 1 },                     optional overrides
//       "account": { "Realized": -50 },               optional overrides
//       "bar0": { "studies": { "StudyMACD": "MACD:0.000000, Signal:0.000000\n" } },
//                                                     optional: change Chart1's latest bar
//       "until": "08:07",                             optional: drop Chart1's bars after this minute
//       "second": 50346,                              optional GetSecond()
//       "expect": {
//         "vars": { "DIPREASON": "Dip Trade OK" },
//         "buttons": { "LADDER1.btn_dip": { "text": "DIP: OK", "bkcolor": "green" } },
//         "speech": ["exact", "list"],  or  "speechIncludes": ["one line"],
//         "lines": { "PMHJAGX": 9.35 },             Chart1's lines: exactly these
//         "activity": ["CXL ALLSYMB", "SELL 15 LIMIT @ 11.63", ...],
//                     every montage command and order, in the order sent
//         "orders": 2 } } ] }
// =========================================================

"use strict";

const fs = require("fs");
const path = require("path");
const { SimDas, indexScripts, loadSources, REPO_ROOT, SCRIPTS_ROOT, HOTKEY_ALIASES, HOST_FUNCTIONS, UNSIMULATED_FUNCTIONS } = require("./simdas");
const { parse, toNum, toStr, fmtNum, BUILTINS } = require("./interpreter");
const { replay } = require("./replay");
const { parseSetting, checkParams } = require("./params");

const UNIT_DIR = path.join(__dirname, "..");
const FIXTURE_DIR = path.join(UNIT_DIR, "fixtures");
const TESTS_DIR = path.join(UNIT_DIR, "tests");
const SNAPSHOT_DIR = path.join(UNIT_DIR, "snapshots");

// Strategies with scripts. SmallCap is the default (SCRIPTS_ROOT) and the
// only one with snapshots and replays; a tests file picks another one with
// "strategy": "LargeCap".
const STRATEGIES = ["SmallCap", "LargeCap"];
function scriptsRoot(strategy)
{
    if (!strategy) return SCRIPTS_ROOT;
    if (!STRATEGIES.includes(strategy)) throw new Error("No strategy " + strategy);
    return path.join(REPO_ROOT, "Strategies", strategy);
}

// Called with exechotkey but not in this repo (see README.md)
const KNOWN_MISSING_HOTKEYS = ["catalystbuttoncolor"];


// ---------------------------------------------------------
// Files
// ---------------------------------------------------------

function fixturePath(nameOrPath)
{
    if (fs.existsSync(nameOrPath)) return nameOrPath;
    const p = path.join(FIXTURE_DIR, nameOrPath.replace(/\.json$/, "") + ".json");
    if (fs.existsSync(p)) return p;
    throw new Error("No fixture " + nameOrPath);
}

const fixtureCache = new Map();
function loadFixture(nameOrPath)
{
    const file = fixturePath(nameOrPath);
    if (!fixtureCache.has(file))
    {
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        if (data.format !== "das-export-fixture/1") throw new Error(file + " is not a fixture");
        data.file = path.basename(file, ".json");
        fixtureCache.set(file, data);
    }
    return fixtureCache.get(file);
}

function listJson(dir)
{
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort().map(f => path.join(dir, f));
}

function rel(file)
{
    return path.relative(REPO_ROOT, file).replace(/\\/g, "/");
}


// ---------------------------------------------------------
// Values
// ---------------------------------------------------------

const NUMBER_TEXT = /^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/;

function sameValue(actual, expected)
{
    if (typeof expected === "number" || typeof actual === "number")
    {
        if (typeof expected === "string" && !NUMBER_TEXT.test(expected)) return false;
        if (typeof actual === "string" && !NUMBER_TEXT.test(actual)) return false;
        const a = toNum(actual), e = toNum(expected);
        // DAS shows at most 4 decimals
        return Math.abs(a - e) <= 0.00005 + 1e-9 * Math.abs(e);
    }
    return actual === expected;
}

function show(v)
{
    return typeof v === "string" ? JSON.stringify(v) : String(v);
}

function parseValue(text)
{
    return /^-?\d*\.?\d+$/.test(text) ? Number(text) : text;
}

function round2(n)
{
    return Math.round(n * 100) / 100;
}


// ---------------------------------------------------------
// Running a scenario: a fixture plus overrides, then hotkeys
// ---------------------------------------------------------

function runScenario(fixture, sc)
{
    const f = {
        ...fixture,
        montage: { ...(fixture.montage || {}), ...(sc.montage || {}) },
        quote: { ...(fixture.quote || {}), ...(sc.quote || {}) },
        account: { ...(fixture.account || {}), ...(sc.account || {}) },
    };
    // "until": "08:07" drops Chart1's bars after that minute, so the
    // fixture looks as it did then (for per-bar tests on early history).
    // Only the fixture's last day is cut: earlier days' bars all stay.
    if (sc.until)
    {
        const c1 = (f.charts || fixture.charts).Chart1;
        const day = String((c1.bars[0] || {}).Time || "").slice(0, 8);
        const bars = c1.bars.filter(b => {
            const t = String(b.Time);
            return t.slice(0, 8) < day || (t.slice(0, 8) === day && t.slice(9, 14) <= sc.until);
        });
        f.charts = { ...(f.charts || fixture.charts), Chart1: { ...c1, bars } };
    }
    // "bar0": change Chart1's latest bar, e.g. its per-bar study text
    if (sc.bar0)
    {
        const c1 = (f.charts || fixture.charts).Chart1;
        const b0 = c1.bars[0] || {};
        const bar = { ...b0, ...sc.bar0, studies: { ...(b0.studies || {}), ...(sc.bar0.studies || {}) } };
        f.charts = { ...(f.charts || fixture.charts), Chart1: { ...c1, bars: [bar, ...c1.bars.slice(1)] } };
    }
    // "chart5Opens": { "20261223": 2000000, ... } replaces Chart5's bars with whole
    // 5-minute days, 04:00 to 20:00 (the last day up to "second"), with these
    // 09:30 volumes. Every other bar has a volume of 5000.
    if (sc.chart5Opens)
    {
        const days = Object.keys(sc.chart5Opens).sort();
        const bars = [];
        for (const day of days)
        {
            for (let t = 14400; t < 72000; t += 300)
            {
                if (day === days[days.length - 1] && t > sc.second) break;
                const time = [t / 3600, (t / 60) % 60].map(x => String(Math.floor(x)).padStart(2, "0")).join(":") + ":00";
                bars.unshift({ Time: day + " " + time, Open: 200, Hi: 201, Lo: 199, Close: 200, Volume: t === 34200 ? sc.chart5Opens[day] : 5000 });
            }
        }
        const charts = f.charts || fixture.charts;
        f.charts = { ...charts, Chart5: { ...charts.Chart5, bars } };
    }
    const sim = new SimDas(f, {
        repoRoot: scriptsRoot(sc.strategy),
        presetVariables: sc.preset !== false,
        second: sc.second,
        vars: sc.vars || {},
        // "replace": { "DynamicEntry": ["old text", "new text"] } tests a hotkey that is
        // a copy of a script with one line changed. The old text must be there once.
        transform: sc.replace ? (file, source) => {
            const r = sc.replace[path.basename(file)];
            if (!r) return source;
            if (source.split(r[0]).length !== 2) throw new Error("replace: " + r[0] + " isn't in " + file + " exactly once");
            return source.replace(r[0], () => r[1]);
        } : null,
    });
    let error = null;
    try
    {
        // "repeat": 15 runs the list 15 times, a second apart, like the timer
        for (let i = 0; i < (sc.repeat || 1); i++)
        {
            if (i > 0) sim.second++;
            // "chart5After": 10 keeps Chart5 empty for the first 10 runs, like a slow load
            if (sc.chart5After && (i === 0 || i === sc.chart5After))
            {
                const c5 = i === 0 ? { ...f, charts: { ...f.charts, Chart5: { ...f.charts.Chart5, bars: [] } } } : f;
                sim.windows.CHART5 = new SimDas(c5, { repoRoot: scriptsRoot(sc.strategy) }).windows.CHART5;
                sim.interp.presetVar("CHART5", sim.windows.CHART5);
            }
            for (const h of sc.run) sim.run(h);
        }
    }
    catch (e)
    {
        error = e.message;
    }
    return { sim, r: sim.result(), error };
}

function findButtonKey(buttons, key)
{
    const lower = key.toLowerCase();
    return Object.keys(buttons).find(k => k.toLowerCase() === lower);
}

function checkExpect(sim, r, exp)
{
    const failures = [];
    for (const [k, v] of Object.entries(exp.vars || {}))
    {
        const actual = sim.getVar(k);
        if (!sameValue(actual, v)) failures.push("$" + k + " = " + show(actual) + ", expected " + show(v));
    }
    for (const [key, want] of Object.entries(exp.buttons || {}))
    {
        const got = r.buttons[findButtonKey(r.buttons, key)] || {};
        for (const [prop, v] of Object.entries(want))
        {
            if (got[prop] !== String(v))
            {
                failures.push(key + "." + prop + " = " + show(got[prop]) + ", expected " + show(String(v)));
            }
        }
    }
    if (exp.speech !== undefined && JSON.stringify(r.speech) !== JSON.stringify(exp.speech))
    {
        failures.push("speech = " + JSON.stringify(r.speech) + ", expected " + JSON.stringify(exp.speech));
    }
    for (const s of exp.speechIncludes || [])
    {
        if (!r.speech.includes(s)) failures.push("speech doesn't include " + JSON.stringify(s));
    }
    if (exp.activity !== undefined && JSON.stringify(r.activity) !== JSON.stringify(exp.activity))
    {
        failures.push("activity was:\n" + listOrNone(r.activity) + "\n       expected:\n" + listOrNone(exp.activity));
    }
    if (exp.lines !== undefined)
    {
        // Chart1's lines, by name, with their prices: exactly these and no others
        const got = {}, want = {};
        for (const l of sim.windows.CHART1.lines.values()) got[toStr(l.get("Name"))] = toNum(l.get("Price"));
        for (const k of Object.keys(exp.lines).sort()) want[k] = exp.lines[k];
        const names = Object.keys(got).sort();
        if (names.join("|") !== Object.keys(want).join("|") || names.some(k => !sameValue(got[k], want[k])))
        {
            failures.push("lines = " + JSON.stringify(got) + ", expected " + JSON.stringify(want));
        }
    }
    if (typeof exp.orders === "number" && r.orders.length !== exp.orders)
    {
        failures.push(r.orders.length + " orders sent, expected " + exp.orders);
    }
    return failures;
}

function listOrNone(list)
{
    return list.length ? list.map(x => "         " + x).join("\n") : "         (nothing)";
}


// ---------------------------------------------------------
// Lint: problems that would break a script in DAS
// ---------------------------------------------------------

// Statements that aren't expressions but are real DAS commands.
// Anything else the parser couldn't read is reported as an error:
// usually a missing ";" (two statements run together) or a typo.
const RAW_COMMANDS = [
    /^\$\w+\.\w+\s+[^=]+$/,                 // $MONTAGE1.CXL ALLSYMB, $MONTAGE1.LockAllMontage Lock
    /^(\$\w+\.)?(TriggerOrder|TIF)\s*=\S/i, // TriggerOrder=RT:STOP ..., TIF=DAY+
    /^Speak\s+\S/i,                         // Speak text (old syntax)
    /^ConfigTrendLine\s+\S/i,
];

// Each strategy on its own: a script can only call hotkeys in its own folder
function lint()
{
    const all = { count: 0, errors: [], warnings: [] };
    for (const strategy of STRATEGIES)
    {
        const one = lintStrategy(strategy);
        all.count += one.count;
        all.errors.push(...one.errors);
        all.warnings.push(...one.warnings);
    }
    return all;
}

function lintStrategy(strategy)
{
    const scripts = indexScripts(scriptsRoot(strategy));
    const files = [...new Set(scripts.values())].sort();
    const known = new Set([...Object.keys(BUILTINS), ...HOST_FUNCTIONS, ...UNSIMULATED_FUNCTIONS]);
    const errors = [], warnings = [];
    const written = new Set(["CHART1", "CHART5", "CHARTD", "MONTAGE1", "M", "LADDER1"]);
    const reads = [];

    for (const file of files)
    {
        const name = rel(file);
        let ast;
        try
        {
            ast = parse(fs.readFileSync(file, "utf8"), name);
        }
        catch (e)
        {
            errors.push(name + ": " + e.message);
            continue;
        }

        (function visit(n, key)
        {
            if (!n || typeof n !== "object") return;
            if (n.type === "raw")
            {
                const first = n.text.split("\n")[0].slice(0, 70);
                if (n.text.includes("\n"))
                {
                    errors.push(name + ":" + n.line + ": statement runs onto the next line, missing ';'?  " + first);
                }
                else if (!RAW_COMMANDS.some(re => re.test(n.text)))
                {
                    errors.push(name + ":" + n.line + ": can't read this as code, missing ';' or a typo?  " + first);
                }
                for (const m of n.text.matchAll(/\$(\w+)/g)) reads.push([m[1].toUpperCase(), name, n.line]);
            }
            if (n.type === "call")
            {
                const fn = n.name.toLowerCase();
                if (!known.has(fn))
                {
                    errors.push(name + ": unknown function " + n.name + "()  (a typo? if it's a real DAS " +
                        "function, add it to simdas.js)");
                }
                if (fn === "exechotkey" && n.args[0] && n.args[0].type === "lit")
                {
                    const target = String(n.args[0].v);
                    const k = (HOTKEY_ALIASES[target.toLowerCase()] || target).toLowerCase();
                    if (!scripts.has(k))
                    {
                        const msg = name + ": exechotkey(\"" + target + "\") has no script in the repo";
                        (KNOWN_MISSING_HOTKEYS.includes(k) ? warnings : errors).push(msg);
                    }
                }
                if (fn === "setvar" && n.args[0] && n.args[0].type === "lit")
                {
                    written.add(String(n.args[0].v).replace(/^\$/, "").toUpperCase());
                }
            }
            if (n.type === "assign" && n.target.type === "var") written.add(n.target.name);
            if (n.type === "var" && key !== "target") reads.push([n.name, name]);
            for (const k of Object.keys(n)) if (typeof n[k] === "object") visit(n[k], k);
        })(ast);
    }

    // The replay's adjustable thresholds must still match the scripts (SmallCap only)
    if (strategy === "SmallCap") for (const e of checkParams(n =>
    {
        const file = scripts.get(n.toLowerCase());
        return file ? fs.readFileSync(file, "utf8") : null;
    })) errors.push("replay threshold " + e);

    // A variable that is read but never set anywhere is usually a typo
    const seen = new Set();
    for (const [v, file] of reads)
    {
        if (written.has(v) || seen.has(v + file)) continue;
        seen.add(v + file);
        warnings.push(file + ": $" + v + " is read but never set by any script (a typo?)");
    }
    return { count: files.length, errors, warnings };
}

function printLint(result)
{
    for (const e of result.errors) console.log("ERROR " + e);
    for (const w of result.warnings) console.log("warn  " + w);
    console.log("check: " + result.count + " scripts, " + result.errors.length + " errors, " +
        result.warnings.length + " warnings");
}


// ---------------------------------------------------------
// Snapshots: the same scenarios on every fixture
// ---------------------------------------------------------

// Start as if the symbol had just been loaded: empty memory, so
// every test computes its result from the fixture's data.
const FRESH = {
    preset: false,
    vars: { RUNTESTSENABLED: 1 },
};
const ALL_TESTS = ["RunTests_Dispatch", "RunTests_Dispatch", "RunTests_ChartUpdate"];

const SCENARIOS = [
    {
        name: "All tests",
        // 1st dispatch: symbol change + new candle; 2nd: the 1-second tests
        make: () => ({ ...FRESH, run: ALL_TESTS }),
    },
    {
        name: "Arm",
        make: () => ({ ...FRESH, run: [...ALL_TESTS, "Setup Armed"] }),
    },
    {
        name: "Entry, armed, stop 20c below bid",
        make: (f) => ({
            vars: { SETUPARMED: 1 },
            montage: { Pos: 0, Price: round2(f.montage.Bid - 0.20) },
            run: ["DynamicEntry"],
        }),
    },
    {
        name: "SellPortion, 20 shares in profit",
        make: (f) => ({ montage: { Pos: 20, AvgCost: round2(f.montage.Bid - 0.20) }, run: ["SellPortion"] }),
    },
    {
        name: "SellPortionAsk, 20 shares in profit",
        make: (f) => ({ montage: { Pos: 20, AvgCost: round2(f.montage.Bid - 0.20) }, run: ["SellPortionAsk"] }),
    },
    {
        name: "SellPortionAsk, 20 shares at a loss",
        make: (f) => ({ montage: { Pos: 20, AvgCost: round2(f.montage.Bid + 0.20) }, run: ["SellPortionAsk"] }),
    },
];

function takeSnapshot(fixture)
{
    const snap = {};
    for (const s of SCENARIOS)
    {
        const { r, error } = runScenario(fixture, s.make(fixture));
        const buttons = {};
        for (const k of Object.keys(r.buttons).sort()) buttons[k] = r.buttons[k];
        const vars = {};
        for (const k of Object.keys(r.assigned).sort())
        {
            const v = r.assigned[k];
            vars[k] = typeof v === "number" ? Number(fmtNum(v)) : v;
        }
        snap[s.name] = {
            error,
            buttons,
            speech: r.speech,
            activity: r.activity,
            messages: r.messages,
            lines: [...r.lines].sort(),
            warnings: r.warnings,
            vars,
        };
    }
    return snap;
}

function snapshotPath(fixture)
{
    return path.join(SNAPSHOT_DIR, fixture.file + ".json");
}

// Flatten to "scenario | section | key" -> text, for diffs
function flatten(snap)
{
    const out = new Map();
    for (const [sc, data] of Object.entries(snap))
    {
        for (const [section, val] of Object.entries(data))
        {
            if (val === null || val === undefined) continue;
            if (Array.isArray(val))
            {
                if (val.length) out.set(sc + " | " + section, val.join("  /  "));
            }
            else if (typeof val === "object")
            {
                for (const [k, v] of Object.entries(val))
                {
                    if (v && typeof v === "object")
                    {
                        for (const [p, x] of Object.entries(v)) out.set(sc + " | " + k + "." + p, show(x));
                    }
                    else out.set(sc + " | $" + k, show(v));
                }
            }
            else out.set(sc + " | " + section, show(val));
        }
    }
    return out;
}

// Most important first: errors, orders, buttons, speech, then variables
function diffSnapshots(before, after)
{
    const a = flatten(before), b = flatten(after);
    const lines = [];
    for (const k of new Set([...a.keys(), ...b.keys()]))
    {
        if (a.get(k) === b.get(k)) continue;
        const rank = /\| error/.test(k) ? 0 : /\| activity/.test(k) ? 1 : /\| \$/.test(k) ? 4
            : /\| speech|\| messages/.test(k) ? 3 : 2;
        const text = !a.has(k) ? k + ": (new) " + b.get(k)
            : !b.has(k) ? k + ": " + a.get(k) + " -> (gone)"
            : k + ": " + a.get(k) + " -> " + b.get(k);
        lines.push([rank, text]);
    }
    return lines.sort((x, y) => x[0] - y[0]).map(x => x[1]);
}

function printDiff(diff, max)
{
    for (const line of diff.slice(0, max)) console.log("       " + line);
    if (diff.length > max) console.log("       ... and " + (diff.length - max) + " more");
}


// ---------------------------------------------------------
// Options
// ---------------------------------------------------------

function parseOptions(args)
{
    const opts = { vars: {}, montage: {}, quote: {}, rest: [] };
    for (let i = 0; i < args.length; i++)
    {
        const a = args[i];
        const pair = (target) =>
        {
            const [k, ...v] = (args[++i] || "").split("=");
            target[k.replace(/^\$/, "")] = parseValue(v.join("="));
        };
        if (a === "--no-preset") opts.preset = false;
        else if (a.startsWith("--second=")) opts.second = Number(a.slice(9));
        else if (a === "--set") pair(opts.vars);
        else if (a === "--montage") pair(opts.montage);
        else if (a === "--quote") pair(opts.quote);
        else opts.rest.push(a);
    }
    return opts;
}


// ---------------------------------------------------------
// Commands
// ---------------------------------------------------------

function cmdRun(args)
{
    const opts = parseOptions(args);
    const [file, ...hotkeys] = opts.rest;
    if (!file || !hotkeys.length)
    {
        console.error("Usage: run.js run <fixture> <hotkey> [hotkey ...]");
        return 1;
    }
    const { r, error } = runScenario(loadFixture(file), { ...opts, run: hotkeys });

    console.log("Variables set:");
    for (const k of Object.keys(r.assigned).sort()) console.log("  $" + k + " = " + show(r.assigned[k]));
    console.log("Buttons:");
    for (const [k, v] of Object.entries(r.buttons).sort())
    {
        console.log("  " + k + ": " + [v.text !== undefined ? "text=" + JSON.stringify(v.text) : "",
            v.bkcolor !== undefined ? "bkcolor=" + v.bkcolor : ""].filter(Boolean).join(" "));
    }
    if (r.speech.length) console.log("Speech:\n" + r.speech.map(s => "  " + JSON.stringify(s)).join("\n"));
    if (r.activity.length) console.log("Orders and montage commands, in order:\n" + r.activity.map(c => "  " + c).join("\n"));
    if (r.messages.length) console.log("MsgBox:\n" + r.messages.map(m => "  " + JSON.stringify(m)).join("\n"));
    if (r.lines.length) console.log("Chart1 lines: " + r.lines.join(", "));
    if (r.warnings.length) console.log("Warnings:\n" + r.warnings.map(w => "  " + w).join("\n"));
    if (error) { console.log("ERROR: " + error); return 1; }
    return 0;
}

function cmdCompare(args)
{
    const opts = parseOptions(args);
    if (!opts.rest[0])
    {
        console.error("Usage: run.js compare <fixture>");
        return 1;
    }
    const fixture = loadFixture(opts.rest[0]);
    if (!fixture.capture || !fixture.capture.testsRunning)
    {
        console.log("Note: the tests weren't running at export, so DAS's values may be stale.");
    }
    const { r, error } = runScenario(fixture, { ...opts, run: ["RunTests_Dispatch", "RunTests_ChartUpdate"] });
    if (error) { console.log("ERROR: " + error); return 1; }
    const recorded = fixture.variables || {};

    const match = [], differ = [], unrecorded = [];
    for (const k of Object.keys(r.assigned).sort())
    {
        if (!(k in recorded)) unrecorded.push(k);
        else if (sameValue(r.assigned[k], recorded[k])) match.push(k);
        else differ.push(k);
    }

    console.log(fixture.name + ": " + match.length + " match, " + differ.length +
        " differ, " + unrecorded.length + " not in the export");
    if (differ.length)
    {
        console.log("Different from DAS (script result vs DAS memory):");
        for (const k of differ) console.log("  $" + k + ": " + show(r.assigned[k]) + "  vs DAS " + show(recorded[k]));
    }
    if (unrecorded.length) console.log("Not in the export: " + unrecorded.map(k => "$" + k).join(", "));
    if (r.warnings.length) console.log("Warnings:\n" + r.warnings.map(w => "  " + w).join("\n"));
    return 0;
}

// ---------------------------------------------------------
// Replay pages
// ---------------------------------------------------------

const BS = String.fromCharCode(92);

// JSON that can sit inside a <script> tag: "<" is escaped so data can
// never close the tag
function jsonForScript(value)
{
    return JSON.stringify(value).replace(/</g, BS + "u003c");
}

// The replay engine for the browser: the four modules, wrapped for the
// viewer's little require(), and the text of every live script.
// Sets window.REPLAY_MODULES and window.REPLAY_SOURCES.
function replayEngineJs()
{
    const modules = ["interpreter", "simdas", "params", "replay"].map(name =>
    {
        const src = fs.readFileSync(path.join(__dirname, name + ".js"), "utf8")
            .replace(/^#!.*/, "")
            .replace(/<\/script/gi, "<" + BS + "/script");
        return JSON.stringify("./" + name) + ": function (module, exports, require, __dirname) {\n" + src + "\n},";
    }).join("\n");
    return "window.REPLAY_MODULES = {\n" + modules + "\n};\n" +
        "window.REPLAY_SOURCES = " + jsonForScript([...loadSources().entries()]) + ";\n";
}

// The viewer with its engine tag and input (or "null" for the site)
function replayPage(engineTag, inputJson)
{
    const template = fs.readFileSync(path.join(UNIT_DIR, "tools", "replay_viewer.html"), "utf8");
    if (!template.includes("<!--REPLAY_ENGINE-->") || !template.includes("/*REPLAY_INPUT*/null"))
    {
        throw new Error("tools/replay_viewer.html is missing its REPLAY_ENGINE or REPLAY_INPUT marker");
    }
    return template
        .replace("<!--REPLAY_ENGINE-->", () => engineTag)
        .replace("/*REPLAY_INPUT*/null", () => inputJson);
}

// The export version ExportChartData writes now ($X_VERSION=4;)
function currentExportVersion()
{
    try
    {
        const m = fs.readFileSync(path.join(SCRIPTS_ROOT, "ExportChartData"), "utf8").match(/\$X_VERSION\s*=\s*(\d+)/i);
        return m ? Number(m[1]) : 0;
    }
    catch (e) { return 0; }
}

function cmdPublish(args)
{
    const opts = {};
    const rest = [];
    for (const a of args)
    {
        const m = a.match(/^--([a-z]+)(?:=(.*))?$/);
        if (m) opts[m[1]] = m[2] === undefined ? true : m[2];
        else rest.push(a);
    }
    const site = path.resolve(rest[0] || path.join(UNIT_DIR, "site"));
    const outDir = path.join(site, "replay");
    const options = {
        samples: opts.samples ? Number(opts.samples) : 4,
        spread: opts.spread !== undefined ? Number(opts.spread) : 0.02,
        from: "",
        to: "",
    };

    // 1. Convert new exports
    const { parseExport, buildFixture, defaultOutputPath } = require("../tools/convert_das_export");
    const exportDir = path.join(UNIT_DIR, "exports");
    const exportFiles = fs.existsSync(exportDir)
        ? fs.readdirSync(exportDir).filter(f => !f.startsWith(".")).map(f => path.join(exportDir, f)).filter(f => fs.statSync(f).isFile())
        : [];
    let converted = 0;
    for (const file of exportFiles)
    {
        try
        {
            const fx = buildFixture(parseExport(fs.readFileSync(file, "utf8")));
            const out = defaultOutputPath(fx);
            if (fs.existsSync(out) && !opts.reconvert) continue;
            fs.mkdirSync(path.dirname(out), { recursive: true });
            fs.writeFileSync(out, JSON.stringify(fx, null, 2) + "\n");
            console.log("Converted " + rel(file) + " -> " + rel(out));
            converted++;
        }
        catch (e)
        {
            console.log("Skipped " + rel(file) + ": " + e.message);
        }
    }

    // 2. One data file per fixture, and the list of days
    const version = currentExportVersion();
    const days = [];
    const old = [];
    fs.rmSync(path.join(outDir, "days"), { recursive: true, force: true });
    fs.mkdirSync(path.join(outDir, "days"), { recursive: true });
    for (const file of listJson(FIXTURE_DIR))
    {
        let fixture;
        try { fixture = loadFixture(file); }
        catch (e) { console.log("Skipped " + rel(file) + ": " + e.message); continue; }
        const bars = ((fixture.charts || {}).Chart1 || {}).bars || [];
        if (!bars.length) { console.log("Skipped " + rel(file) + ": no Chart1 bars"); continue; }
        const last = String(bars[0].Time), first = String(bars[bars.length - 1].Time);
        const ymd = last.slice(0, 8);
        days.push({
            id: fixture.file,
            t: fixture.symbol,
            d: ymd.slice(0, 4) + "-" + ymd.slice(4, 6) + "-" + ymd.slice(6, 8),
            from: first.slice(0, 8) === ymd ? first.slice(9, 14) : "00:00",
            to: last.slice(9, 14),
        });
        const v = (fixture.capture || {}).exportVersion || 0;
        if (version && v < version) old.push(fixture.file + " (version " + v + ")");
        fs.writeFileSync(path.join(outDir, "days", fixture.file + ".json"),
            JSON.stringify({ fixture: { ...fixture, file: fixture.file }, options, settings: {} }));
    }
    days.sort((a, b) => (b.d + b.to).localeCompare(a.d + a.to));
    fs.writeFileSync(path.join(outDir, "days.json"), JSON.stringify(days, null, 1) + "\n");

    // 3. The viewer and the engine, with the scripts as they are now
    fs.writeFileSync(path.join(outDir, "engine.js"), replayEngineJs());
    fs.writeFileSync(path.join(outDir, "index.html"), replayPage('<script src="engine.js"></script>', "null"));

    console.log("Wrote " + rel(outDir) + ": " + days.length + " day" + (days.length === 1 ? "" : "s") +
        (converted ? ", " + converted + " newly converted" : ""));
    if (old.length)
    {
        console.log("From an older ExportChartData than the current one (version " + version + "). " +
            "Export again if the replay looks wrong:\n" + old.map(o => "  " + o).join("\n"));
    }
    console.log("Upload: aws s3 sync \"" + outDir + "\" s3://<BucketName>/replay --cache-control no-cache");
    return 0;
}

function cmdReplay(args)
{
    const opts = {};
    const rest = [];
    const settings = {};
    try
    {
        for (const a of args)
        {
            const m = a.match(/^--([a-z]+)=(.*)$/);
            if (m && m[1] === "param") { const [k, v] = parseSetting(m[2]); settings[k] = v; }
            else if (m) opts[m[1]] = m[2];
            else rest.push(a);
        }
    }
    catch (e)
    {
        console.error(e.message);
        return 1;
    }
    if (!rest[0])
    {
        console.error("Usage: run.js replay <fixture> [--from=HH:MM] [--to=HH:MM] [--samples=4] [--spread=0.02] " +
            "[--param=NAME=VALUE ...] [--out=FILE] [--json=FILE]");
        return 1;
    }
    const fixture = loadFixture(rest[0]);
    const options = {
        samples: opts.samples ? Number(opts.samples) : 4,
        spread: opts.spread !== undefined ? Number(opts.spread) : 0.02,
        from: opts.from || "",
        to: opts.to || "",
    };
    const timeline = replay(fixture, { ...options, settings });
    if (timeline.problems.length)
    {
        console.log("Thresholds that no longer match their script (fix UnitTests/das/params.js):\n" +
            [...new Set(timeline.problems)].map(p => "  " + p).join("\n"));
    }

    // The page replays the day itself, so the sliders can re-run the
    // real scripts: it gets the engine, the scripts and the fixture.
    const input = { fixture, options, settings };
    const html = replayPage("<script>\n" + replayEngineJs() + "\n</script>", jsonForScript(input));
    const out = opts.out || path.join(UNIT_DIR, "replays", fixture.file + ".html");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, html);
    if (opts.json) fs.writeFileSync(opts.json, JSON.stringify(timeline, null, 1) + "\n");

    const blocked = timeline.steps.filter(s => !s.ok).length;
    const errors = timeline.steps.filter(s => s.error);
    console.log(fixture.file + ": " + timeline.bars.length + " minutes, " + timeline.steps.length +
        " samples, blocked at " + blocked +
        (Object.keys(settings).length ? " (with " + Object.keys(settings).join(", ") + " changed)" : ""));
    if (!timeline.assumptions.historyEnded)
    {
        console.log("Note: the export doesn't reach the start of the chart (first bar " + timeline.assumptions.firstBar +
            "). Today's volume before it (" + timeline.assumptions.preVolume + ") is added to every sample.");
    }
    else if (timeline.assumptions.volumeScale > 1)
    {
        console.log("Note: DAS's daily volume is " + Math.round((timeline.assumptions.volumeScale - 1) * 100) +
            "% higher than the 1-minute bars add up to; the running volume is scaled up to match.");
    }
    const warnings = [...new Set(timeline.steps.flatMap(s => s.warnings))];
    if (warnings.length) console.log("Warnings:\n" + warnings.map(w => "  " + w).join("\n"));
    if (errors.length) console.log("Script errors at " + errors.length + " samples, first: " + errors[0].error);
    console.log("Wrote " + rel(out));
    return errors.length ? 1 : 0;
}

function cmdCheck()
{
    const result = lint();
    printLint(result);
    return result.errors.length ? 1 : 0;
}

function runTestFiles(files)
{
    let pass = 0, fail = 0;
    for (const file of files)
    {
        let suite;
        try { suite = JSON.parse(fs.readFileSync(file, "utf8")); }
        catch (e) { console.log("FAIL " + rel(file) + ": " + e.message); fail++; continue; }

        for (const test of suite.tests || [])
        {
            const label = path.basename(file, ".json") + " | " + test.name;
            try
            {
                const fixture = loadFixture(test.fixture || suite.fixture);
                const { sim, r, error } = runScenario(fixture, { strategy: suite.strategy, ...test });
                const failures = error ? ["ERROR " + error] : checkExpect(sim, r, test.expect || {});
                if (failures.length)
                {
                    fail++;
                    console.log("FAIL " + label);
                    for (const f of failures) console.log("       " + f);
                }
                else
                {
                    pass++;
                    console.log("PASS " + label);
                }
            }
            catch (e)
            {
                fail++;
                console.log("FAIL " + label + ": " + e.message);
            }
        }
    }
    return { pass, fail };
}

function runSnapshots()
{
    let pass = 0, fail = 0;
    for (const file of listJson(FIXTURE_DIR))
    {
        const fixture = loadFixture(file);
        const sp = snapshotPath(fixture);
        if (!fs.existsSync(sp))
        {
            fail++;
            console.log("FAIL snapshot " + fixture.file + ": none saved yet, run: node UnitTests/das/run.js snapshot " + fixture.file);
            continue;
        }
        const diff = diffSnapshots(JSON.parse(fs.readFileSync(sp, "utf8")), takeSnapshot(fixture));
        if (diff.length)
        {
            fail++;
            console.log("FAIL snapshot " + fixture.file + ": " + diff.length + " differences");
            printDiff(diff, 25);
        }
        else
        {
            pass++;
            console.log("PASS snapshot " + fixture.file + " (" + SCENARIOS.length + " scenarios)");
        }
    }
    return { pass, fail };
}

function cmdTest(args)
{
    const opts = parseOptions(args);
    const onlyFiles = opts.rest.length > 0;

    const lintResult = lint();
    for (const e of lintResult.errors) console.log("ERROR " + e);
    console.log((lintResult.errors.length ? "FAIL" : "PASS") + " check: " + lintResult.count + " scripts, " +
        lintResult.errors.length + " errors, " + lintResult.warnings.length +
        " warnings (run.js check to list them)\n");

    const t = runTestFiles(onlyFiles ? opts.rest : listJson(TESTS_DIR));
    const s = onlyFiles ? { pass: 0, fail: 0 } : (console.log(""), runSnapshots());

    const failed = t.fail + s.fail + (lintResult.errors.length ? 1 : 0);
    console.log("\n" + (t.pass + s.pass) + " passed, " + failed + " failed");
    if (s.fail)
    {
        console.log("If a snapshot change is what you intended, accept it with: node UnitTests/das/run.js snapshot");
    }
    return failed ? 1 : 0;
}

function cmdSnapshot(args)
{
    const files = args.length ? args.map(fixturePath) : listJson(FIXTURE_DIR);
    fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    for (const file of files)
    {
        const fixture = loadFixture(file);
        const sp = snapshotPath(fixture);
        const snap = takeSnapshot(fixture);
        if (fs.existsSync(sp))
        {
            const diff = diffSnapshots(JSON.parse(fs.readFileSync(sp, "utf8")), snap);
            console.log(fixture.file + ": " + (diff.length ? diff.length + " changes saved" : "no changes"));
            printDiff(diff, 100);
        }
        else
        {
            console.log(fixture.file + ": new snapshot");
        }
        for (const [name, sc] of Object.entries(snap))
        {
            if (sc.error) console.log("  warning: scenario \"" + name + "\" stopped with an error: " + sc.error);
        }
        fs.writeFileSync(sp, JSON.stringify(snap, null, 2) + "\n");
    }
    return 0;
}


// ---------------------------------------------------------

const [command, ...rest] = process.argv.slice(2);
const commands = { run: cmdRun, compare: cmdCompare, test: cmdTest, check: cmdCheck, snapshot: cmdSnapshot, replay: cmdReplay, publish: cmdPublish };
if (!commands[command])
{
    console.error("Usage: node UnitTests/das/run.js <test|snapshot|check|run|compare|replay|publish> ...  (see the top of run.js)");
    process.exit(1);
}
process.exit(commands[command](rest));
