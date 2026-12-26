BEGIN;

CREATE SCHEMA test_support;

CREATE TABLE test_support.database_identity (
  purpose text PRIMARY KEY CHECK (purpose = 'my-todo-test')
);

INSERT INTO test_support.database_identity (purpose)
VALUES ('my-todo-test');

COMMIT;