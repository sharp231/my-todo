/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
const shorthands = undefined;

/**
 * @param {import('node-pg-migrate').MigrationBuilder} pgm
 */
const up = (pgm) => {
  pgm.sql(`
    CREATE POLICY todos_owner_policy
    ON public.todos
    FOR ALL TO todo_app
    USING (
      user_id = NULLIF(current_setting('app.user_id', true), '')
    )
    WITH CHECK (
      user_id = NULLIF(current_setting('app.user_id', true), '')
    );

    ALTER TABLE public.todos ENABLE ROW LEVEL SECURITY;
  `);
};

/**
 * @param {import('node-pg-migrate').MigrationBuilder} pgm
 */
const down = (pgm) => {
  pgm.sql(`
    ALTER TABLE public.todos DISABLE ROW LEVEL SECURITY;

    DROP POLICY todos_owner_policy ON public.todos;
  `);
};

module.exports = { shorthands, up, down };