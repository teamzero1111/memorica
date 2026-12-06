const assert = require("node:assert/strict");
const { spawnSync, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { PrismaClient } = require("@prisma/client");
const { testDatabase } = require("./helpers/database.cjs");
const { additiveRepairSql } = require("../scripts/additive-schema.cjs");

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
    const legacyWedding = await manual.client.wedding.create({ data: { ownerUserId: manualUser.id, slug: "legacy-event", eventTitle: "Legacy event", coupleNames: "Couple", date: new Date("2026-12-10"), venue: "Test venue" } });
    await manual.client.$executeRawUnsafe(`INSERT INTO "Guest" ("id", "weddingId", "name", "inviteToken", "updatedAt") VALUES ('legacy-guest', '${legacyWedding.id}', 'Preserved legacy guest', 'legacy-token', CURRENT_TIMESTAMP)`);
    result = deploy(manual.url);
    assert.equal(result.status, 0, result.output);
    assert(result.output.includes("recording migration history"));
    const preservedGuest = await manual.client.guest.findUnique({where:{id:"legacy-guest"}});
    assert.equal(preservedGuest.name, "Preserved legacy guest");
    assert.equal(preservedGuest.addedByUserId, null);
    assert(await manual.client.user.findUnique({ where: { id: manualUser.id } }));
    const history = await manual.client.$queryRawUnsafe('SELECT COUNT(*)::int AS count FROM "_prisma_migrations" WHERE migration_name = \'20261202000000_initial_postgresql\' AND finished_at IS NOT NULL');
    assert.equal(history[0].count, 1);

    const sql = fs.readFileSync("prisma/migrations/20261202000000_initial_postgresql/migration.sql", "utf8");
    assert.equal(additiveRepairSql('DROP TABLE "User";',sql),null);
    assert.equal(additiveRepairSql('ALTER TABLE "User" ALTER COLUMN "name" TYPE VARCHAR(100);',sql),null);
    assert.equal(additiveRepairSql('CREATE INDEX "unknown" ON "User"("name");',sql),null);

    const partial = database("partial");
    await partial.client.$executeRawUnsafe(`CREATE SCHEMA "${partial.schema}"`);
    await partial.client.$executeRawUnsafe(sql.match(/CREATE TABLE "User" \([\s\S]*?\n\);/)[0]);
    const partialUser = await partial.client.user.create({ data: { name: "Preserve partial database" } });
    result = deploy(partial.url);
    assert.equal(result.status, 0, result.output);
    assert(result.output.includes("Completing missing tables"));
    assert(await partial.client.user.findUnique({ where: { id: partialUser.id } }));

    async function tablesOnly(label) {
      const db = database(label);
      await db.client.$executeRawUnsafe(`CREATE SCHEMA "${db.schema}"`);
      for (const table of sql.match(/CREATE TABLE "[^"]+" \([\s\S]*?\n\);/g)) await db.client.$executeRawUnsafe(table);
      return db;
    }
    // Reproduce manually created tables with none of the required indexes/FKs.
    const incomplete = await tablesOnly("indexes");
    const incompleteUser = await incomplete.client.user.create({data:{name:"Retain manual records",email:"retain@example.com"}});
    result = deploy(incomplete.url);
    assert.equal(result.status,0,result.output);
    assert(result.output.includes("recording migration history"));
    assert(await incomplete.client.user.findUnique({where:{id:incompleteUser.id}}));
    await assert.rejects(incomplete.client.user.create({data:{name:"Duplicate email",email:"retain@example.com"}}),error=>error.code==="P2002");

    const incompatible = await tablesOnly("columns");
    await incompatible.client.$executeRawUnsafe('ALTER TABLE "User" ALTER COLUMN "name" TYPE VARCHAR(100)');
    result = deploy(incompatible.url);
    assert.notEqual(result.status,0);
    assert(result.output.includes("Automatic repair was refused"));
    const column = await incompatible.client.$queryRawUnsafe(`SELECT data_type FROM information_schema.columns WHERE table_schema='${incompatible.schema}' AND table_name='User' AND column_name='name'`);
    assert.equal(column[0].data_type,"character varying");

    const duplicates = await tablesOnly("duplicates");
    for (const name of ["First record","Second record"]) await duplicates.client.user.create({data:{name,email:"duplicate@example.com"}});
    result = deploy(duplicates.url);
    assert.notEqual(result.status,0);
    assert(result.output.includes("repair was rolled back"));
    assert.equal(await duplicates.client.user.count(),2);
    const duplicateIndexes = await duplicates.client.$queryRawUnsafe(`SELECT indexname FROM pg_indexes WHERE schemaname='${duplicates.schema}' AND indexname='User_email_key'`);
    assert.equal(duplicateIndexes.length,0);

    const orphan = await tablesOnly("orphans");
    await orphan.client.$executeRawUnsafe(`INSERT INTO "Guest" ("id", "weddingId", "name", "inviteToken", "updatedAt") VALUES ('orphan-guest', 'missing-wedding', 'Retain orphan record', 'orphan-token', CURRENT_TIMESTAMP)`);
    result = deploy(orphan.url);
    assert.notEqual(result.status,0);
    assert(result.output.includes("repair was rolled back"));
    assert.equal(await orphan.client.guest.count(),1);
    const orphanIndexes = await orphan.client.$queryRawUnsafe(`SELECT indexname FROM pg_indexes WHERE schemaname='${orphan.schema}' AND indexname='User_email_key'`);
    assert.equal(orphanIndexes.length,0,"Indexes created earlier in the transaction must roll back on FK failure");

    const mismatch = database("mismatch");
    result = deploy(mismatch.url, fresh.url);
    assert.notEqual(result.status, 0);
    assert(result.output.includes("application database does not match"));
    assert(!result.output.includes("isolated-test-only"));
    console.log("PASS: fresh and repeated migration, verified adoption of complete manual SQL, completion of additive partial schemas, rejection of column changes and mismatched runtime connections, duplicate/orphan rollback; existing data preserved.");
  } finally {
    await Promise.all(clients.map(client => client.$disconnect()));
    await Promise.all(databases.map(database => database.cleanup()));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
