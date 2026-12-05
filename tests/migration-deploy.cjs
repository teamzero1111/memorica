const assert = require("node:assert/strict");
const { spawnSync, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");
const { testDatabase } = require("./helpers/database.cjs");

const databases = [], clients = [];
function database(label) {
  const cleanup = testDatabase(label);
  const url = process.env.DATABASE_URL;
  const schema = new URL(url).searchParams.get("schema");
  const client = new PrismaClient({ datasources: { db: { url } } });
  databases.push(cleanup); clients.push(client);
  return { url, schema, client };
}
function environment(url, direct = "") {
  return { ...process.env, DATABASE_URL: url, DIRECT_URL: direct, DATABASE_URL_UNPOOLED: "", POSTGRES_URL_NON_POOLING: "" };
}
function deploy(url, direct = "") {
  const result = spawnSync(process.execPath, [path.resolve("scripts/migrate-deploy.cjs")], {
    env: environment(url, direct), encoding: "utf8",
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

(async () => {
  try {
    const fresh = database("fresh");
    let result = deploy(fresh.url);
    assert.equal(result.status, 0, result.output);
    assert(result.output.includes("Application database schema verified"));
    const retained = await fresh.client.user.create({ data: { name: "Retained test user" } });
    result = deploy(fresh.url);
    assert.equal(result.status, 0, result.output);
    assert.equal((await fresh.client.user.findUnique({ where: { id: retained.id } })).name, "Retained test user");

    const manual = database("manual");
    await manual.client.$executeRawUnsafe(`CREATE SCHEMA "${manual.schema}"`);
    execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "execute", "--file",
      path.resolve("prisma/migrations/20261202000000_initial_postgresql/migration.sql"), "--schema", path.resolve("prisma/schema.prisma")], {
      env: environment(manual.url), stdio: "pipe",
    });
    const manualUser = await manual.client.user.create({ data: { name: "Manually initialized database" } });
    result = deploy(manual.url);
    assert.equal(result.status, 0, result.output);
    assert(result.output.includes("recording migration history"));
    assert(await manual.client.user.findUnique({ where: { id: manualUser.id } }));
    const history = await manual.client.$queryRawUnsafe('SELECT COUNT(*)::int AS count FROM "_prisma_migrations" WHERE migration_name = \'20261202000000_initial_postgresql\' AND finished_at IS NOT NULL');
    assert.equal(history[0].count, 1);

    const partial = database("partial");
    await partial.client.$executeRawUnsafe(`CREATE SCHEMA "${partial.schema}"`);
    const sql = fs.readFileSync("prisma/migrations/20261202000000_initial_postgresql/migration.sql", "utf8");
    await partial.client.$executeRawUnsafe(sql.match(/CREATE TABLE "User" \([\s\S]*?\n\);/)[0]);
    const partialUser = await partial.client.user.create({ data: { name: "Preserve partial database" } });
    result = deploy(partial.url);
    assert.notEqual(result.status, 0);
    assert(!result.output.includes("recording migration history"));
    assert(await partial.client.user.findUnique({ where: { id: partialUser.id } }));

    const mismatch = database("mismatch");
    result = deploy(mismatch.url, fresh.url);
    assert.notEqual(result.status, 0);
    assert(result.output.includes("application database does not match"));
    assert(!result.output.includes("isolated-test-only"));
    console.log("PASS: fresh and repeated migration, verified adoption of complete manual SQL, rejection of partial schemas and mismatched runtime connections; existing data preserved.");
  } finally {
    await Promise.all(clients.map(client => client.$disconnect()));
    await Promise.all(databases.map(database => database.cleanup()));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
