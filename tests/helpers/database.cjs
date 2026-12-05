const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { PrismaClient } = require("@prisma/client");

function testDatabase(label) {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("Set TEST_DATABASE_URL to an isolated PostgreSQL test database. Tests do not use DATABASE_URL.");
  }
  const url = new URL(process.env.TEST_DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("TEST_DATABASE_URL must use PostgreSQL.");
  }
  const schema = `memorica_test_${label}_${process.pid}_${randomBytes(6).toString("hex")}`;
  url.searchParams.set("schema", schema);
  process.env.DATABASE_URL = url.toString();
  return {
    setup() {
      execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: url.toString() },
        stdio: "pipe",
      });
    },
    async cleanup() {
      // The name is generated here, never supplied by a user or an environment variable.
      if (!/^memorica_test_[a-z]+_\d+_[a-f0-9]+$/.test(schema)) throw new Error("Unsafe test schema.");
      const client = new PrismaClient({ datasources: { db: { url: url.toString() } } });
      try {
        await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await client.$disconnect();
      }
    },
  };
}

module.exports = { testDatabase };
