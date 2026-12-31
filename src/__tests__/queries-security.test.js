import {
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest';

const { connectMock, queryMock, releaseMock } = vi.hoisted(() => ({
  connectMock: vi.fn(),
  queryMock: vi.fn(),
  releaseMock: vi.fn(),
}));

vi.mock('../lib/db', () => ({
  default: {
    connect: connectMock,
  },
}));

import {
  deleteTodo,
  updateTodo,
} from '../lib/queries';

const TEST_USER_ID = 'user_test_123';
const LARGE_TODO_ID = '9007199254740993';

describe('todo query security', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    connectMock.mockResolvedValue({
      query: queryMock,
      release: releaseMock,
    });
  });

  test.each([
    'id',
    'user_id',
    'created_at',
    'updated_at',
    '__proto__',
    'constructor',
    'toString',
    'title = NULL --',
  ])(
    'rejects unsupported column %s before querying',
    async (field) => {
      // 正常フィールドと不正フィールドが混在していても、
      // 更新全体を拒否する。
      const fields = {
        title: 'Allowed field',
        [field]: 'Blocked value',
      };

      await expect(
        updateTodo(
          TEST_USER_ID,
          LARGE_TODO_ID,
          fields,
        ),
      ).rejects.toThrow(
        'Unsupported todo update field',
      );

      expect(connectMock).not.toHaveBeenCalled();
      expect(queryMock).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['null', null],
    ['array', []],
    ['string', 'invalid'],
  ])(
    'rejects %s update input before querying',
    async (_label, fields) => {
      await expect(
        updateTodo(
          TEST_USER_ID,
          LARGE_TODO_ID,
          fields,
        ),
      ).rejects.toThrow(
        'Todo update fields must be an object',
      );

      expect(connectMock).not.toHaveBeenCalled();
      expect(queryMock).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['empty object', {}],
    ['undefined value', { completed: undefined }],
  ])(
    'rejects %s without querying',
    async (_label, fields) => {
      await expect(
        updateTodo(
          TEST_USER_ID,
          LARGE_TODO_ID,
          fields,
        ),
      ).rejects.toThrow('No fields to update');

      expect(connectMock).not.toHaveBeenCalled();
      expect(queryMock).not.toHaveBeenCalled();
    },
  );

  test(
    'parameterizes values and preserves the string ID',
    async () => {
      const title = "Task'; DROP TABLE todos; --";
      const updatedTodo = {
        id: LARGE_TODO_ID,
        title,
        completed: false,
      };

      queryMock.mockResolvedValue({
        rows: [updatedTodo],
        rowCount: 1,
      });

      const result = await updateTodo(
        TEST_USER_ID,
        LARGE_TODO_ID,
        {
          title,
          completed: false,
        },
      );

      expect(result).toEqual(updatedTodo);
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(queryMock).toHaveBeenCalledTimes(4);
      expect(queryMock).toHaveBeenNthCalledWith(1, 'BEGIN');
      expect(queryMock).toHaveBeenNthCalledWith(
        2,
        "SELECT set_config('app.user_id', $1, true)",
        [TEST_USER_ID],
      );
      expect(queryMock).toHaveBeenNthCalledWith(4, 'COMMIT');
      expect(releaseMock).toHaveBeenCalledExactlyOnceWith(false);

      const [sql, values] = queryMock.mock.calls[2];
      const normalizedSql = sql
        .replace(/\s+/g, ' ')
        .trim();

      expect(normalizedSql).toContain(
        'SET title = $1, completed = $2',
      );
      expect(normalizedSql).toMatch(
        /\bWHERE\s+user_id\s*=\s*\$3\s+AND\s+id\s*=\s*\$4\b/,
      );

      expect(sql).not.toContain(title);
      expect(sql).not.toContain(TEST_USER_ID);
      expect(sql).not.toContain(LARGE_TODO_ID);

      expect(values).toEqual([
        title,
        false,
        TEST_USER_ID,
        LARGE_TODO_ID,
      ]);
    },
  );

  test(
    'returns undefined when no update target exists',
    async () => {
      queryMock.mockResolvedValue({
        rows: [],
        rowCount: 0,
      });

      const result = await updateTodo(
        TEST_USER_ID,
        LARGE_TODO_ID,
        { completed: true },
      );

      expect(result).toBeUndefined();
    },
  );

  test(
    'scopes deletion by user and preserves the string ID',
    async () => {
      queryMock.mockResolvedValue({
        rows: [],
        rowCount: 1,
      });

      const deletedCount = await deleteTodo(
        TEST_USER_ID,
        LARGE_TODO_ID,
      );

      expect(deletedCount).toBe(1);
      expect(queryMock).toHaveBeenCalledTimes(4);
      expect(queryMock).toHaveBeenNthCalledWith(
        3,
        'DELETE FROM public.todos WHERE user_id = $1 AND id = $2',
        [TEST_USER_ID, LARGE_TODO_ID],
      );
    },
  );

  test('rolls back and releases the client when the Todo query fails', async () => {
    const error = new Error('Todo query failed');
    queryMock
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({});

    await expect(deleteTodo(TEST_USER_ID, LARGE_TODO_ID)).rejects.toBe(error);

    expect(queryMock).toHaveBeenCalledTimes(4);
    expect(queryMock).toHaveBeenNthCalledWith(4, 'ROLLBACK');
    expect(releaseMock).toHaveBeenCalledExactlyOnceWith(false);
  });
});