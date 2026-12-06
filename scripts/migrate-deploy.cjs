const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { loadEnvConfig } = require("@next/env");
const { additiveRepairSql } = require("./additive-schema.cjs");

function migrationDatabaseUrl(env) {
  const runtimeUrl = env.DATABASE_URL?.trim();
  if (!runtimeUrl || !/^postgres(?:ql)?:\/\//.test(runtimeUrl)) {
    throw new Error("Set DATABASE_URL to your PostgreSQL connection in this deployment environment. SQLite file URLs are no longer supported.");
  }
  const url = env.DIRECT_URL?.trim() || env.DATABASE_URL_UNPOOLED?.trim() ||
    env.POSTGRES_URL_NON_POOLING?.trim() || runtimeUrl;
  if (!/^postgres(?:ql)?:\/\//.test(url)) {
    throw new Error("The migration connection must be a PostgreSQL URL.");
  }
  return url;
}

function deployDatabase(env = process.env) {
  const runtimeUrl = env.DATABASE_URL?.trim();
  const migrationUrl = migrationDatabaseUrl(env);
  const schema = path.resolve("prisma/schema.prisma");
  const redact = text => (text || "").replace(/postgres(?:ql)?:\/\/[^\s<>"']+/g, "[private database connection]");
  const run = (args, url, input) => {
    const result = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), ...args], {
      env: { ...env, DATABASE_URL: url }, encoding: "utf8", input,
    });
    if (result.error) throw new Error("Could not run the database migration command.");
    return { status: result.status, stdout: result.stdout, output: redact(result.stdout + result.stderr) };
  };
  const diff = (url, targetSchema = schema) => run(["migrate", "diff", "--from-schema-datasource", schema,
    "--to-schema-datamodel", targetSchema, "--exit-code"], url);

  let migration = run(["migrate", "deploy"], migrationUrl);
  // Finish only missing additive structures from the initial migration, then
  // baseline only after verifying the complete schema. Never reset existing data.
  const initial = "20261202000000_initial_postgresql";
  const initialSchema = path.resolve("prisma/migrations", initial, "schema.prisma");
  const migrationDirs = fs.readdirSync(path.resolve("prisma/migrations"), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  if (migration.status !== 0 && /\bP3005\b/.test(migration.output) &&
      migrationDirs.includes(initial) && fs.existsSync(initialSchema)) {
    let existing = diff(migrationUrl, initialSchema);
    if (existing.status === 2) {
      const script = run(["migrate", "diff", "--from-schema-datasource", schema,
        "--to-schema-datamodel", initialSchema, "--script"], migrationUrl);
      const initialSql = fs.readFileSync(path.resolve("prisma/migrations", initial, "migration.sql"), "utf8");
      const repair = script.status === 0 ? additiveRepairSql(script.stdout, initialSql) : null;
      if (repair) {
        console.log("Completing missing tables, indexes and foreign keys in a transaction; existing records are preserved.");
        const completed = run(["db", "execute", "--schema", schema, "--stdin"], migrationUrl, repair);
        if (completed.status !== 0) {
          console.error(completed.output);
          throw new Error("Could not complete missing database structures. The repair was rolled back; existing records were not deleted. Review duplicate values or missing referenced records in the database.");
        }
        existing = diff(migrationUrl, initialSchema);
      } else {
        console.error("The existing schema needs changes beyond missing tables, indexes or foreign keys. Automatic repair was refused; manual review is required.");
      }
    }
    if (existing.status === 0) {
      console.log("Existing tables match the full initial migration; recording migration history.");
      const baseline = run(["migrate", "resolve", "--applied", initial], migrationUrl);
      console.log(baseline.output);
      if (baseline.status !== 0) throw new Error("Could not record the verified initial migration.");
      migration = run(["migrate", "deploy"], migrationUrl);
    } else {
      console.error(existing.output);
    }
  }
  console.log(migration.output);
  if (migration.status !== 0) throw new Error("Database migrations failed. The website has not been deployed.");

  // Check the connection used by the actual application, not just an optional
  // direct migration connection. This catches mismatched databases or schemas.
  const runtime = diff(runtimeUrl);
  if (runtime.status !== 0) {
    console.error(runtime.output);
    throw new Error("The application database does not match the required schema. Check that DATABASE_URL and the direct migration connection point to the same database and schema.");
  }
  console.log("Application database schema verified using DATABASE_URL.");
}

if (require.main === module) {
  try {
    loadEnvConfig(process.cwd());
    deployDatabase();
  } catch (error) {
    // Never print environment variables, connection strings, or command objects.
    if (!error.status) console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { migrationDatabaseUrl, deployDatabase };
