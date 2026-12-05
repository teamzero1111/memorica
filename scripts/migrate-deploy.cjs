const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { loadEnvConfig } = require("@next/env");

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
  const run = (args, url) => {
    const result = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), ...args], {
      env: { ...env, DATABASE_URL: url }, encoding: "utf8",
    });
    if (result.error) throw new Error("Could not run the database migration command.");
    return { status: result.status, output: redact(result.stdout + result.stderr) };
  };
  const diff = url => run(["migrate", "diff", "--from-schema-datasource", schema,
    "--to-schema-datamodel", schema, "--exit-code"], url);

  let migration = run(["migrate", "deploy"], migrationUrl);
  // Adopt a manually executed initial SQL script only after checking the entire
  // database schema. Never mark a partial or different schema as migrated.
  const initial = "20261202000000_initial_postgresql";
  const migrationDirs = fs.readdirSync(path.resolve("prisma/migrations"), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  if (migration.status !== 0 && /\bP3005\b/.test(migration.output) &&
      migrationDirs.length === 1 && migrationDirs[0] === initial) {
    const existing = diff(migrationUrl);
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
