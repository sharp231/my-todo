// scripts/setup-test-db.js
const path = require("node:path");
const { runner } = require("node-pg-migrate");
const { Client } = require("pg");
const { validateEnv } = require("./db-utils");
const { assertTestDatabase } = require("../src/lib/test-db-guard.cjs");

async function setupTestDatabase() {
	const client = new Client({ connectionString: validateEnv() });

	try {
		await client.connect();
		await assertTestDatabase(client);

		await runner({
			dbClient: client,
			dir: path.resolve(__dirname, "../migrations"),
			direction: "up",
			migrationsTable: "schema_migrations",
			schema: "public",
			checkOrder: true,
			singleTransaction: true,
			advisoryLockMode: "fail",
			verbose: false,
		});

		console.log("Test database migrations completed");
	} finally {
		await client.end();
	}
}
if (require.main === module) {
	setupTestDatabase().catch(() => {
		//接続URL、SQL、元例外、stackは出さない
		console.error("Test database migration failed");
		process.exitCode = 1;
	});
}

module.exports = setupTestDatabase;
