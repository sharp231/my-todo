import setupTestDatabase from "../../scripts/setup-test-db";
import cleanupTestDatabase from "../../scripts/cleanup-test-db";
import { Pool } from "pg";
import { createPoolConfig } from "../lib/db-config.js";
import dbUtils from "../../scripts/db-utils.js";

export default async function globalSetup() {
    dbUtils.validateTestDatabaseTargets();

    const appPool = new Pool(createPoolConfig());
    try {
        const { rows } = await appPool.query("SELECT current_user AS role");
        if (rows[0]?.role !== "todo_app") {
            throw new Error("Test application connection must use todo_app");
        }
    } finally {
        await appPool.end();
    }

    await setupTestDatabase();

    return async () => {
        await cleanupTestDatabase();
    };
}