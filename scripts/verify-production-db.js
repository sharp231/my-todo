const { Pool } = require('pg');

class VerificationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'VerificationError';
  }
}

const EXPECTED_COLUMNS = new Map([
  ['user_id', { dataType: 'text', nullable: 'NO' }],
  ['id', { dataType: 'bigint', nullable: 'NO' }],
  ['title', { dataType: 'text', nullable: 'NO' }],
  ['date', { dataType: 'date', nullable: 'NO' }],
  ['priority', { dataType: 'text', nullable: 'NO' }],
  ['completed', { dataType: 'boolean', nullable: 'NO' }],
  [
    'created_at',
    {
      dataType: 'timestamp with time zone',
      nullable: 'NO',
    },
  ],
  [
    'updated_at',
    {
      dataType: 'timestamp with time zone',
      nullable: 'NO',
    },
  ],
]);

const EXPECTED_CONSTRAINTS = [
  'todos_pkey',
  'todos_title_check',
  'todos_priority_check',
];

function requireCondition(condition, message) {
  if (!condition) {
    throw new VerificationError(message);
  }
}
async function verifyTodoAppRole(client) {
  const { rows: [role] } = await client.query(`
    SELECT
      app.rolcanlogin AS can_login,
      NOT (app.rolsuper OR app.rolbypassrls) AS subject_to_rls,
      app.oid <> todo.relowner
        AND NOT pg_has_role(app.oid, todo.relowner, 'MEMBER') AS separate_owner,
      has_schema_privilege(app.oid, 'public', 'USAGE') AS schema_usage,
      has_table_privilege(app.oid, todo.oid, 'SELECT')
        AND has_table_privilege(app.oid, todo.oid, 'DELETE') AS select_delete,
      NOT EXISTS (
        SELECT 1
        FROM unnest(ARRAY['user_id', 'title', 'date', 'priority', 'completed'])
          AS required_column(name)
        WHERE NOT has_column_privilege(
          app.oid, todo.oid, required_column.name, 'INSERT'
        )
      ) AS insert_columns,
      NOT EXISTS (
        SELECT 1
        FROM unnest(ARRAY['title', 'date', 'priority', 'completed'])
          AS required_column(name)
        WHERE NOT has_column_privilege(
          app.oid, todo.oid, required_column.name, 'UPDATE'
        )
      ) AS update_columns,
      has_sequence_privilege(
        app.oid, pg_get_serial_sequence('public.todos', 'id'), 'USAGE'
      ) AS sequence_usage,
      NOT has_column_privilege(app.oid, todo.oid, 'user_id', 'UPDATE')
        AS owner_update_denied,
      NOT has_table_privilege(app.oid, todo.oid, 'TRUNCATE') AS truncate_denied
    FROM pg_catalog.pg_roles AS app
    CROSS JOIN pg_catalog.pg_class AS todo
    WHERE app.rolname = 'todo_app'
      AND todo.oid = 'public.todos'::regclass
  `);

  requireCondition(role, 'todo_app or public.todos is missing');

  for (const [check, passed] of Object.entries(role)) {
    requireCondition(
      passed === true,
      `todo_app privilege check failed (${check})`
    );
  }
}
async function verifyTodoRowSecurity(client) {
  // PostgreSQL 17 が pg_policies に表示する所有者条件。
  const ownerCondition =
    "(user_id = NULLIF(current_setting('app.user_id'::text, true), ''::text))";

  const { rows: [rls] } = await client.query(
    `
      SELECT
        (
          SELECT count(*)::integer
          FROM public.schema_migrations
          WHERE name = '0004_enable-todo-row-security'
        ) AS migration_count,
        (
          SELECT relrowsecurity
          FROM pg_catalog.pg_class
          WHERE oid = 'public.todos'::regclass
        ) AS rls_enabled,
        count(*)::integer AS policy_count,
        count(*) FILTER (
          WHERE policyname = 'todos_owner_policy'
            AND permissive = 'PERMISSIVE'
            AND roles = ARRAY['todo_app']::name[]
            AND cmd = 'ALL'
            AND qual = $1
            AND with_check = $1
        )::integer AS expected_policy_count
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'todos'
    `,
    [ownerCondition]
  );

  requireCondition(
    rls.migration_count === 1,
    'Todo row security migration history is invalid'
  );
  requireCondition(
    rls.rls_enabled === true,
    'Row level security is disabled on public.todos'
  );
  requireCondition(
    rls.policy_count === 1 && rls.expected_policy_count === 1,
    'public.todos row security policy is invalid'
  );
}
function readDatabaseUrl() {
  requireCondition(
    process.env.NODE_ENV === 'production',
    'NODE_ENV must be production'
  );

  const databaseUrl = process.env.DATABASE_URL;

  requireCondition(
    typeof databaseUrl === 'string' && databaseUrl.trim() !== '',
    'DATABASE_URL is required'
  );

  let parsedUrl;

  try {
    parsedUrl = new URL(databaseUrl);
  } catch {
    throw new VerificationError('DATABASE_URL is invalid');
  }

  requireCondition(
    ['postgres:', 'postgresql:'].includes(parsedUrl.protocol),
    'DATABASE_URL must be a PostgreSQL URL'
  );

  requireCondition(
    parsedUrl.searchParams.get('sslmode') === 'verify-full',
    'DATABASE_URL must use sslmode=verify-full'
  );

  return databaseUrl;
}

async function verifyProductionDatabase({ appRoleOnly = false } = {}) {
  const databaseUrl = readDatabaseUrl();

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 1,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    allowExitOnIdle: true,
    application_name: 'my-todo-schema-verifier',
  });

  let client;

  try {
    client = await pool.connect();

    const tables = await client.query(`
      SELECT
        to_regclass('public.todos')::text AS todos,
        to_regclass('public.schema_migrations')::text
          AS schema_migrations
    `);

    requireCondition(
      tables.rows[0].todos === 'todos',
      'public.todos does not exist'
    );

    requireCondition(
      tables.rows[0].schema_migrations === 'schema_migrations',
      'public.schema_migrations does not exist'
    );
        await verifyTodoAppRole(client);

    if (appRoleOnly) {
      return;
    }

    const columns = await client.query(`
      SELECT
        column_name,
        data_type,
        is_nullable,
        column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'todos'
    `);

    requireCondition(
      columns.rows.length === EXPECTED_COLUMNS.size,
      'public.todos has unexpected columns'
    );

    for (const [columnName, expected] of EXPECTED_COLUMNS) {
      const actual = columns.rows.find(
        (column) => column.column_name === columnName
      );

      requireCondition(
        actual,
        `public.todos.${columnName} does not exist`
      );

      requireCondition(
        actual.data_type === expected.dataType,
        `public.todos.${columnName} has an unexpected type`
      );

      requireCondition(
        actual.is_nullable === expected.nullable,
        `public.todos.${columnName} has unexpected nullability`
      );
    }

    const defaults = new Map([
      ['completed', /false/i],
      ['created_at', /CURRENT_TIMESTAMP|now\(\)/i],
      ['updated_at', /CURRENT_TIMESTAMP|now\(\)/i],
    ]);

    for (const [columnName, expectedPattern] of defaults) {
      const column = columns.rows.find(
        (candidate) => candidate.column_name === columnName
      );

      requireCondition(
        expectedPattern.test(column?.column_default ?? ''),
        `public.todos.${columnName} has an unexpected default`
      );
    }

    const constraints = await client.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.todos'::regclass
    `);

    const constraintNames = new Set(
      constraints.rows.map((constraint) => constraint.conname)
    );

    for (const constraintName of EXPECTED_CONSTRAINTS) {
      requireCondition(
        constraintNames.has(constraintName),
        `Constraint ${constraintName} does not exist`
      );
    }

    const indexes = await client.query(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'todos'
    `);

    requireCondition(
      indexes.rows.some(
        (index) =>
          index.indexname === 'idx_todos_user_created_at'
      ),
      'Index idx_todos_user_created_at does not exist'
    );

    requireCondition(
      indexes.rows.some(
        (index) => index.indexname === 'idx_todos_created_at'
      ),
      'Index idx_todos_created_at does not exist'
    );

    const triggers = await client.query(`
      SELECT tgname
      FROM pg_trigger
      WHERE tgrelid = 'public.todos'::regclass
        AND NOT tgisinternal
    `);

    requireCondition(
      triggers.rows.some(
        (trigger) => trigger.tgname === 'todos_set_updated_at'
      ),
      'Trigger todos_set_updated_at does not exist'
    );

    const migrationHistory = await client.query(`
  SELECT
    count(*) FILTER (
      WHERE name LIKE '%adopt-or-create-todos%'
    )::integer AS baseline_count,
    count(*) FILTER (
      WHERE name LIKE '%add-todo-user-id%'
    )::integer AS add_owner_count,
    count(*) FILTER (
      WHERE name LIKE '%require-todo-user-id%'
    )::integer AS require_owner_count
  FROM public.schema_migrations
`);

    const migrationCounts = migrationHistory.rows[0];

    requireCondition(
      migrationCounts.baseline_count === 1,
      'Baseline migration history is invalid'
    );

    requireCondition(
      migrationCounts.add_owner_count === 1,
      'Todo owner migration history is invalid'
    );

    requireCondition(
      migrationCounts.require_owner_count === 1,
      'Todo owner constraint migration history is invalid'
    );

    await verifyTodoRowSecurity(client);

    const dataIntegrity = await client.query(`
      SELECT
        count(*)::text AS total_count,
        (
          count(*) FILTER (
            WHERE title IS NULL
              OR char_length(btrim(title)) NOT BETWEEN 1 AND 100
              OR user_id IS NULL
              OR date IS NULL
              OR priority NOT IN ('low', 'medium', 'high')
              OR completed IS NULL
              OR created_at IS NULL
              OR updated_at IS NULL
          )
        )::integer AS invalid_count
      FROM public.todos
    `);

    requireCondition(
      dataIntegrity.rows[0].invalid_count === 0,
      'public.todos contains invalid data'
    );

    return dataIntegrity.rows[0].total_count;
  } finally {
    client?.release();
    await pool.end();
  }
}

module.exports = { verifyTodoAppRole, verifyTodoRowSecurity };

if (require.main === module) {
  const args = process.argv.slice(2);
  const appRoleOnly =
    args.length === 1 && args[0] === '--preflight-todo-rls';

  if (args.length !== 0 && !appRoleOnly) {
    console.error('Unknown database verification option');
    process.exitCode = 1;
  } else {
    verifyProductionDatabase({ appRoleOnly })
      .then((totalCount) => {
        if (appRoleOnly) {
          console.log('Todo application role privileges verified');
          return;
        }

        console.log(
          `Production database schema verified: ${totalCount} todo rows`
        );
      })
      .catch((error) => {
        const message =
          error instanceof VerificationError
            ? error.message
            : 'Production database verification failed';

        console.error(message);
        process.exitCode = 1;
      });
  }
}