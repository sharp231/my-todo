const TEST_DATABASE_PURPOSE = 'my-todo-test';
const UNVERIFIED_DATABASE = 'Unable to verify the test database';

async function assertTestDatabase(client) {
  let result;

  try {
    result = await client.query(
      'SELECT purpose FROM test_support.database_identity',
    );
  } catch {
    throw new Error(UNVERIFIED_DATABASE);
  }

  if (
    result.rows.length !== 1 ||
    result.rows[0].purpose !== TEST_DATABASE_PURPOSE
  ) {
    throw new Error(UNVERIFIED_DATABASE);
  }
}

module.exports = { assertTestDatabase };