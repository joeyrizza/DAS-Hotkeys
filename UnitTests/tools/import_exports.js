// =========================================================
// IMPORT DAS EXPORTS AND PUBLISH THE REPLAYS, IN ONE STEP
// =========================================================
//
// Usage:
//   node UnitTests/tools/import_exports.js           everything below, in order
//   node UnitTests/tools/import_exports.js backup    step 2 only
//   node UnitTests/tools/import_exports.js publish   steps 3 and 4 only
//   node UnitTests/tools/import_exports.js restore   rebuild fixtures from S3
//   node UnitTests/tools/import_exports.js restore exports
//                                                    ...and keep the raw exports
//
// Everything goes to one bucket, the trade-review site's
// (versioned, so an overwritten or deleted file can be recovered):
//   das-exports/   raw ExportChartData files: the master copy
//   replay/        the replay site, which holds each fixture once
//
// 1. Import: for each DASExport_<SYM> in the DAS folder, copy it to
//    UnitTests/exports/DASExport_<SYM>_<YYYYMMDD>_<HHMM> (the bar time
//    inside the export, so a later export of the same symbol doesn't
//    overwrite it) and convert it to UnitTests/fixtures/<stem>.json.
//    An export that already has a fixture is skipped. The files in the
//    DAS folder are left alone.
// 2. Back up: aws s3 sync UnitTests/exports/ to das-exports/, then
//    delete each local raw export that S3 holds at the same size.
//    exports/ is only a staging folder. Fixtures stay local: the tests
//    read them.
// 3. Publish: node UnitTests/das/run.js publish (writes UnitTests/site/replay).
// 4. Upload the site: aws s3 sync UnitTests/site/replay to replay/.
//
// restore: download das-exports/ and convert any export that has no
// fixture yet (a new PC, or a lost fixture). The raw exports are then
// removed again, unless "restore exports" (to rebuild fixtures after a
// converter change: run.js publish --reconvert, then this tool's backup).
//
// Settings are in UnitTests/backup.json (gitignored, because the repo
// is public):
//   { "bucket": "<trade-review bucket>", "dasFolder": "C:/DAS Trader STG Markets_x64" }
//
// Needs the AWS CLI, signed in (aws login) with the admin profile.
// =========================================================

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { parseExport, buildFixture, defaultOutputPath } = require("./convert_das_export");

const UNIT_TESTS = path.join(__dirname, "..");
const EXPORTS = path.join(UNIT_TESTS, "exports");
const FIXTURES = path.join(UNIT_TESTS, "fixtures");
const SITE = path.join(UNIT_TESTS, "site", "replay");
const RUN_JS = path.join(UNIT_TESTS, "das", "run.js");
const CONFIG = path.join(UNIT_TESTS, "backup.json");
const EXPORTS_PREFIX = "das-exports";


function loadConfig()
{
    if (!fs.existsSync(CONFIG))
    {
        console.error("Missing " + CONFIG + ". See the top of this file.");
        process.exit(1);
    }
    const config = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
    if (!config.bucket) { console.error("backup.json has no bucket"); process.exit(1); }
    config.dasFolder = config.dasFolder || "C:/DAS Trader STG Markets_x64";
    return config;
}

function fail(step, retry)
{
    console.error(step + " FAILED. If the AWS session expired, run 'aws login' and then:");
    console.error("  node UnitTests/tools/import_exports.js " + retry);
    return 1;
}

function aws(args, options)
{
    const r = spawnSync("aws", args, options || { stdio: "inherit" });
    if (r.error) { console.error("  could not run aws: " + r.error.message); return null; }
    return r;
}

function sync(from, to, extra)
{
    console.log("aws s3 sync " + from + " " + to);
    const r = aws(["s3", "sync", from, to, "--only-show-errors"].concat(extra || []));
    return !!r && r.status === 0;
}

function localFiles(dir)
{
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(n => fs.statSync(path.join(dir, n)).isFile());
}


// ---------------------------------------------------------
// 1. Import from the DAS folder
// ---------------------------------------------------------
function importExports(config)
{
    if (!fs.existsSync(config.dasFolder))
    {
        console.error("DAS folder not found: " + config.dasFolder);
        return 1;
    }
    fs.mkdirSync(EXPORTS, { recursive: true });
    fs.mkdirSync(FIXTURES, { recursive: true });

    const names = fs.readdirSync(config.dasFolder)
        .filter(n => /^DASExport_[A-Za-z0-9.]+$/.test(n));
    let imported = 0, failed = 0;
    for (const name of names)
    {
        const source = path.join(config.dasFolder, name);
        try
        {
            const fixture = buildFixture(parseExport(fs.readFileSync(source, "utf8")));
            const fixturePath = defaultOutputPath(fixture);
            const stem = path.basename(fixturePath, ".json");

            if (fs.existsSync(fixturePath))
            {
                console.log("  already imported  " + stem);
                continue;
            }

            fs.copyFileSync(source, path.join(EXPORTS, "DASExport_" + stem));
            fs.writeFileSync(fixturePath, JSON.stringify(fixture, null, 2) + "\n");

            const c = fixture.charts;
            console.log(
                "  imported          " + stem + "  (Chart1 " + c.Chart1.bars.length +
                ", Chart5 " + c.Chart5.bars.length +
                ", Daily " + c.ChartDaily.bars.length + " bars" +
                (fixture.capture.testsRunning ? "" : "; tests were not running") + ")");
            imported++;
        }
        catch (e)
        {
            console.error("  FAILED            " + name + ": " + e.message);
            failed++;
        }
    }
    console.log((names.length ? imported + " imported" : "No DASExport_* files in " + config.dasFolder) +
        (failed ? ", " + failed + " failed" : ""));
    return failed ? 1 : 0;
}


// ---------------------------------------------------------
// 2. Back up the raw exports, then remove the local copies
// ---------------------------------------------------------
function listS3Exports(config)
{
    const r = aws(["s3api", "list-objects-v2", "--bucket", config.bucket,
        "--prefix", EXPORTS_PREFIX + "/", "--query", "Contents[].[Key,Size]", "--output", "json"],
        { encoding: "utf8" });
    if (!r || r.status !== 0) return null;
    const sizes = {};
    for (const [key, size] of JSON.parse(r.stdout || "null") || []) sizes[key] = size;
    return sizes;
}

// Delete the local raw exports that S3 holds at the same size.
// Returns how many are left, or -1 if S3 couldn't be listed.
function removeBackedUpExports(config)
{
    const inS3 = listS3Exports(config);
    if (!inS3) return -1;
    let left = 0;
    for (const name of localFiles(EXPORTS))
    {
        const file = path.join(EXPORTS, name);
        if (inS3[EXPORTS_PREFIX + "/" + name] === fs.statSync(file).size) fs.unlinkSync(file);
        else { console.error("  not in S3, kept   " + name); left++; }
    }
    return left;
}

function backup(config)
{
    fs.mkdirSync(EXPORTS, { recursive: true });
    const ok = sync(EXPORTS, "s3://" + config.bucket + "/" + EXPORTS_PREFIX);
    if (!ok || removeBackedUpExports(config) !== 0)
    {
        console.error("Raw exports that aren't in S3 stay in UnitTests/exports.");
        return fail("BACKUP", "backup");
    }
    console.log("Raw exports backed up (local copies removed)");
    return 0;
}


// ---------------------------------------------------------
// 3 and 4. Build the replay site and upload it
// ---------------------------------------------------------
function publish(config)
{
    // An empty fixtures folder (a new PC before restore) would publish
    // an empty list of days over the site's.
    if (!localFiles(FIXTURES).some(n => n.endsWith(".json")))
    {
        console.error("No fixtures in UnitTests/fixtures, so nothing was published. Run restore first.");
        return 1;
    }
    const r = spawnSync(process.execPath, [RUN_JS, "publish"], { stdio: "inherit" });
    if (r.status !== 0) { console.error("run.js publish FAILED"); return 1; }

    if (!sync(SITE, "s3://" + config.bucket + "/replay", ["--cache-control", "no-cache"]))
    {
        return fail("SITE UPLOAD", "publish");
    }
    console.log("Replays published");
    return 0;
}


// ---------------------------------------------------------
// Restore fixtures from the raw exports in S3
// ---------------------------------------------------------
function restore(config, keepExports)
{
    fs.mkdirSync(FIXTURES, { recursive: true });
    if (!sync("s3://" + config.bucket + "/" + EXPORTS_PREFIX, EXPORTS)) return fail("RESTORE", "restore");

    let made = 0, failed = 0;
    for (const name of localFiles(EXPORTS))
    {
        try
        {
            const fixture = buildFixture(parseExport(fs.readFileSync(path.join(EXPORTS, name), "utf8")));
            const out = defaultOutputPath(fixture);
            if (fs.existsSync(out)) continue;
            fs.writeFileSync(out, JSON.stringify(fixture, null, 2) + "\n");
            console.log("  restored          " + path.basename(out, ".json"));
            made++;
        }
        catch (e)
        {
            console.error("  FAILED            " + name + ": " + e.message);
            failed++;
        }
    }
    console.log(made + " fixtures restored" + (failed ? ", " + failed + " failed" : ""));

    if (keepExports)
    {
        console.log("Raw exports kept in UnitTests/exports. The next backup removes them again.");
    }
    else if (removeBackedUpExports(config) !== 0)
    {
        return fail("CLEANUP", "backup");
    }
    return failed ? 1 : 0;
}


// ---------------------------------------------------------
// Main
// ---------------------------------------------------------
function main()
{
    const command = process.argv[2] || "all";
    const config = loadConfig();
    let status;

    if (command === "all")
    {
        const importFailed = importExports(config);
        status = backup(config) || publish(config) || importFailed;
    }
    else if (command === "backup") status = backup(config);
    else if (command === "publish") status = publish(config);
    else if (command === "restore") status = restore(config, process.argv[3] === "exports");
    else
    {
        console.error("Usage: node import_exports.js [backup | publish | restore [exports]]");
        status = 1;
    }
    process.exit(status);
}

main();
