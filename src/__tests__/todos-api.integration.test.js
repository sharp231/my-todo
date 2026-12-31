import { Readable } from 'node:stream';

import { createResponse, createRequest } from 'node-mocks-http';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import dbUtils from '../../scripts/db-utils.js';

const adminPool = dbUtils.createPool();
const { requireAuthenticatedUserIdMock } = vi.hoisted(() => ({
    requireAuthenticatedUserIdMock: vi.fn(),
}));

vi.mock('../lib/auth', () => ({
    requireAuthenticatedUserId: requireAuthenticatedUserIdMock,
}));

import pool from '../lib/db';
import { addTodo, getTodos } from '../lib/queries';
import handler from '../pages/api/todos';
import { title } from 'node:process';

const TEST_ORIGIN = 'https://todo.example';

const createJsonRequest = (method, body) => {
    const request = Readable.from([
        JSON.stringify(body),
    ]);

    request.method = method;
    request.headers = {
        'content-type': 'application/json',
        origin: TEST_ORIGIN,
    };
    request.query = {};

    return request;
};

const findTodo = async (userId, id) => {
    const result = await adminPool.query(
        `
        SELECT
            id,
            user_id,
            title,
            to_char(date, 'YYYY-MM-DD') AS date,
            priority,
            completed
        FROM public.todos
        WHERE user_id = $1
          AND id = $2
        `,
        [userId, id]
    );

    return result.rows[0];
};

const TEST_USER_ID = 'user_test_123';
const OTHER_USER_ID = 'user_test_456';

describe('/api/todos database integration', () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        vi.stubEnv('TODO_ALLOWED_ORIGINS', TEST_ORIGIN);
        requireAuthenticatedUserIdMock.mockReturnValue(TEST_USER_ID);

        await adminPool.query(
            'TRUNCATE TABLE public.todos RESTART IDENTITY',
        );
    });

    afterEach(() => vi.unstubAllEnvs());

    afterAll(async () => {
        await Promise.all([pool.end(), adminPool.end()]);
    });

    test('POST persists completed in the database', async () => {
        const request = createJsonRequest('POST', {
            title: 'Created through API',
            date: '2099-03-01',
            priority: 'high',
            completed: true,
        });
        const response = createResponse();

        await handler(request, response);

        expect(response._getStatusCode()).toBe(201);

        const body = response._getJSONData();
        expect(typeof body.id).toBe('string');

        expect(typeof body.created_at).toBe('string');
        expect(new Date(body.created_at).toISOString()).toBe(
            body.created_at
        );

        expect(typeof body.updated_at).toBe('string');
        expect(new Date(body.updated_at).toISOString()).toBe(
            body.updated_at
        );

        expect(body).toEqual(
            expect.objectContaining({
                title: 'Created through API',
                date: '2099-03-01',
                priority: 'high',
                completed: true,
            })
        );

        expect(await findTodo(TEST_USER_ID, body.id)).toEqual(
            expect.objectContaining({
                title: 'Created through API',
                completed: true,
            })
        );
    });

    test('PUT replaces the todo including completed', async () => {
        const created = await addTodo(
            TEST_USER_ID,
            'Original todo',
            '2099-03-01',
            'low',
            true
        );

        const request = createJsonRequest('PUT', {
            id: created.id,
            title: 'Replaced todo',
            date: '2099-04-01',
            priority: 'medium',
            completed: false,
        });
        const response = createResponse();

        await handler(request, response);

        expect(response._getStatusCode()).toBe(200);

        expect(response._getJSONData()).toEqual(
            expect.objectContaining({
                message: 'Todo completely replaced',
                method: 'PUT',
                todo: expect.objectContaining({
                    id: created.id,
                    title: 'Replaced todo',
                    date: '2099-04-01',
                    priority: 'medium',
                    completed: false,
                }),
            })
        );

        expect(await findTodo(TEST_USER_ID, created.id)).toEqual(
            expect.objectContaining({
                title: 'Replaced todo',
                date: '2099-04-01',
                priority: 'medium',
                completed: false,
            })
        );
    });

    test('PATCH updates only completed', async () => {
        const created = await addTodo(
            TEST_USER_ID,
            'Patch target',
            '2099-03-01',
            'low',
            false
        );

        const request = createJsonRequest('PATCH', {
            id: created.id,
            completed: true,
        });
        const response = createResponse();

        await handler(request, response);

        expect(response._getStatusCode()).toBe(200);

        expect(response._getJSONData()).toEqual(
            expect.objectContaining({
                id: created.id,
                title: 'Patch target',
                date: '2099-03-01',
                priority: 'low',
                completed: true,
            })
        );

        expect(await findTodo(TEST_USER_ID, created.id)).toEqual(
            expect.objectContaining({
                user_id: TEST_USER_ID,
                title: 'Patch target',
                date: '2099-03-01',
                priority: 'low',
                completed: true,
            })
        );
    });
    test('GET returns only the authenticated user todos', async () => {
        const own = await addTodo(
            TEST_USER_ID,
            'Own todo',
            '2099-03-01',
            'medium',
            false,
        );
        await addTodo(
            OTHER_USER_ID,
            'Other user todo',
            '2099-03-02',
            'medium',
            false
        );

        const request = createRequest({
            method: 'GET',
        });
        const response = createResponse();
        await handler(request, response);

        expect(response._getStatusCode()).toBe(200);
        expect(response._getJSONData()).toEqual([
            expect.objectContaining({
                id: own.id,
                title: 'Own todo',
            }),
        ]);
    });
    test('PUT rejects another user and preserves the original todo', async () => {
        const created = await addTodo(
            TEST_USER_ID,
            'Protected todo',
            '2099-03-01',
            'medium',
            false
        );
        const before = await findTodo(TEST_USER_ID, created.id);
        expect(before).toBeDefined();

        requireAuthenticatedUserIdMock.mockReturnValue(
            OTHER_USER_ID
        );
        const request = createJsonRequest('PUT', {
            id: created.id,
            title: 'Unauthorized replacement',
            date: '2099-04-01',
            priority: 'high',
            completed: true,
        });
        const response = createResponse();
        await handler(request, response);

        expect(response._getStatusCode()).toBe(404);
        expect(response._getJSONData()).toMatchObject({
            error: { code: 'NOT_FOUND' }
        });
        expect(await findTodo(TEST_USER_ID, created.id)).toEqual(before);
    });

    test('does not update or delete another user todo', async () => {
        const created = await addTodo(
            TEST_USER_ID,
            'Protected todo',
            '2099-03-01',
            'medium',
            false
        );
        const before = await findTodo(TEST_USER_ID, created.id);
        expect(before).toBeDefined();

        requireAuthenticatedUserIdMock.mockReturnValue(
            OTHER_USER_ID
        );
        const patchRequest = createJsonRequest('PATCH', {
            id: created.id,
            title: 'Unauthorized update',
        });
        const patchResponse = createResponse();

        await handler(patchRequest, patchResponse);

        expect(patchResponse._getStatusCode()).toBe(404);
        expect(patchResponse._getJSONData()).toMatchObject({
            error: { code: 'NOT_FOUND' }
        });
        expect(await findTodo(TEST_USER_ID, created.id)).toEqual(before);

        const deleteRequest = createJsonRequest('DELETE', {});
        deleteRequest.query = { id: created.id };
        const deleteResponse = createResponse();

        await handler(deleteRequest, deleteResponse);

        expect(deleteResponse._getStatusCode()).toBe(404);
        expect(deleteResponse._getJSONData()).toMatchObject({
            error: { code: 'NOT_FOUND' }
        });
        expect(await findTodo(TEST_USER_ID, created.id)).toEqual(before);
    });
    test('does not accept user_id from the request body', async () => {
        const request = createJsonRequest('POST', {
            user_id: OTHER_USER_ID,
            title: 'Injected owner',
            date: '2099-03-01',
            priority: 'high',
            completed: false,
        });
        const response = createResponse();

        await handler(request, response);

        expect(response._getStatusCode()).toBe(400);
        expect(response._getJSONData()).toEqual(
            expect.objectContaining({
                error: expect.objectContaining({
                    code: 'BAD_REQUEST',
                }),
            })
        );

        expect(await getTodos(TEST_USER_ID)).toEqual([]);
        expect(await getTodos(OTHER_USER_ID)).toEqual([]);
    });

    test('PATCH, PUT and DELETE preserve large IDs without affecting a neighboring todo',
        async () => {
            const targetId = '9007199254740993';
            const neighboringId = '9007199254740992';

            // number変換で丸められた場合の誤操作も検出できるよう、
            // 同じユーザーの隣接IDを用意する。
            const fixtures = [
                [targetId, 'Large ID target'],
                [neighboringId, 'Neighbor must remain'],
            ];

            for (const [id, title] of fixtures) {
                await adminPool.query(
                    `
          INSERT INTO public.todos (
            id,
            user_id,
            title,
            date,
            priority,
            completed
          )
          VALUES ($1, $2, $3, $4, $5, $6)
        `,
                    [
                        id,
                        TEST_USER_ID,
                        title,
                        '2099-03-01',
                        'low',
                        false,
                    ],
                );
            }
            const patchRequest = createJsonRequest('PATCH', {
                id: targetId,
                completed: true,
            });
            const patchResponse = createResponse();

            await handler(patchRequest, patchResponse);

            expect(patchResponse._getStatusCode()).toBe(200);
            expect(patchResponse._getJSONData()).toEqual(
                expect.objectContaining({
                    id: targetId,
                    completed: true,
                }),
            );
            expect(
                await findTodo(TEST_USER_ID, targetId),).toEqual(
                    expect.objectContaining({
                        id: targetId,
                        completed: true,
                    }),
                );
            expect(await findTodo(TEST_USER_ID, neighboringId),).toEqual(
                expect.objectContaining({
                    title: 'Neighbor must remain',
                    completed: false,
                }),
            );
            const putRequest = createJsonRequest('PUT', {
                id: targetId,
                title: 'Replaced large ID target',
                date: '2099-04-01',
                priority: 'high',
                completed: false,
            });
            const putResponse = createResponse();
            await handler(putRequest, putResponse);

            expect(putResponse._getStatusCode()).toBe(200);
            expect(putResponse._getJSONData()).toEqual(
                expect.objectContaining({
                    method: 'PUT',
                    todo: expect.objectContaining({
                        id: targetId,
                        title: 'Replaced large ID target',
                    }),
                }),
            );
            expect(await findTodo(TEST_USER_ID, targetId),).toEqual(
                expect.objectContaining({
                    id: targetId,
                    title: 'Replaced large ID target',
                    date: '2099-04-01',
                    priority: 'high',
                    completed: false,
                }),
            );
            const deleteRequest = createJsonRequest(
                'DELETE',
                {},
            );
            deleteRequest.query = { id: targetId };
            const deleteResponse = createResponse();
            await handler(deleteRequest, deleteResponse);

            expect(deleteResponse._getStatusCode()).toBe(200);
            expect(deleteResponse._getJSONData()).toEqual({
                message: 'Todo deleted successfully',
            });
            expect(await findTodo(TEST_USER_ID, targetId),).toBeUndefined();
            expect(await findTodo(TEST_USER_ID, neighboringId),).toEqual(
                expect.objectContaining({
                    id: neighboringId,
                    title: 'Neighbor must remain',
                    date: '2099-03-01',
                    priority: 'low',
                    completed: false,
                }),
            );
        }
    )
});
