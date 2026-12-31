import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';

import pool from '../lib/db';

const userA = 'rls_test_a';
const userB = 'rls_test_b';

function setUser(client, userId) {
    return client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
}

async function insertTodo(client, userId) {
    const { rows } = await client.query(
        `INSERT INTO public.todos (user_id, title, date, priority, completed)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [userId, 'RLS test todo', '2099-01-01', 'low', false],
    );
    return rows[0].id;
}


async function expectNoUser(client) {
    const { rows } = await client.query(
        "SELECT NULLIF(current_setting('app.user_id', true), '') AS user_id",
    );
    expect(rows).toEqual([{ user_id: null }]);
    expect((await client.query('SELECT id FROM public.todos')).rows).toEqual([]);
}

describe('todo row-level security', () => {
    let client;

    beforeEach(async () => {
        client = await pool.connect();
        await client.query('BEGIN');
        const { rows } = await client.query(
            "SELECT current_user AS role, row_security_active('public.todos') AS rls_active",
        );
        expect(rows).toEqual([{ role: 'todo_app', rls_active: true }]);
    });

    afterEach(async () => {
        if (!client) return;

        try {
            await client.query('ROLLBACK');
        } finally {
            client.release(true);
            client = undefined;
        }
    });

    afterAll(async () => {
        await pool.end();
    });

    test("allows own CRUD and leaves another user's row intact without SQL owner filters", async () => {
        await setUser(client, userB);
        const bId = await insertTodo(client, userB);
        await setUser(client, userA);
        const aId = await insertTodo(client, userA);

        const visible = await client.query(
            'SELECT id FROM public.todos WHERE id IN ($1, $2)',
            [aId, bId],
        );
        expect(visible.rows).toEqual([{ id: aId }]);

        const updated = await client.query(
            'UPDATE public.todos SET completed = true WHERE id = $1 RETURNING completed',
            [aId],
        );
        expect(updated.rows).toEqual([{ completed: true }]);
        expect((await client.query('DELETE FROM public.todos WHERE id = $1', [aId])).rowCount).toBe(1);

        expect((await client.query(
            'UPDATE public.todos SET completed = true WHERE id = $1',
            [bId],
        )).rowCount).toBe(0);
        expect((await client.query('DELETE FROM public.todos WHERE id = $1', [bId])).rowCount).toBe(0);

        await setUser(client, userB);
        const preserved = await client.query(
            'SELECT completed FROM public.todos WHERE id = $1',
            [bId],
        );
        expect(preserved.rows).toEqual([{ completed: false }]);
    });

    test('rejects inserts without a user ID and hides existing rows', async () => {
        await setUser(client, userA);
        await insertTodo(client, userA);
        await setUser(client, '');
        await expectNoUser(client);

        await expect(insertTodo(client, userA)).rejects.toMatchObject({ code: '42501' });
    });

    test('rejects inserts for another owner and clears the ID after rolling back the failure', async () => {
        await setUser(client, userA);
        await expect(insertTodo(client, userB)).rejects.toMatchObject({ code: '42501' });

        await client.query('ROLLBACK');
        await client.query('BEGIN');
        await expectNoUser(client);
    });

    test('rejects changing the owner of a todo', async () => {
        await setUser(client, userA);
        const id = await insertTodo(client, userA);
        await client.query('SAVEPOINT before_owner_change');

        await expect(client.query(
            'UPDATE public.todos SET user_id = $1 WHERE id = $2',
            [userB, id],
        )).rejects.toMatchObject({ code: '42501' });

        await client.query('ROLLBACK TO SAVEPOINT before_owner_change');
        const owner = await client.query('SELECT user_id FROM public.todos WHERE id = $1', [id]);
        expect(owner.rows).toEqual([{ user_id: userA }]);
    });

    test('clears the ID after committing and reusing the connection', async () => {
        await setUser(client, userA);
        await client.query('COMMIT');
        await client.query('BEGIN');
        await expectNoUser(client);
    });
});
