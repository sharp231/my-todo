// @vitest-environment jsdom

import { createElement } from "react";
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

import AppPage from "../pages/app";
import Home from "../pages/index";

// Clerkの認証状態をテストごとに制御する
const { useAuthMock } = vi.hoisted(() => ({
	useAuthMock: vi.fn(),
}));

// Clerkへの外部接続を行わず、認証状態の変化を再現する
vi.mock("@clerk/nextjs", () => ({
	useAuth: useAuthMock,

	Show: ({ when, children }) => {
		const { isLoaded, isSignedIn } = useAuthMock();

		if (!isLoaded) {
			return null;
		}

		if (when === "signed-in") {
			return isSignedIn === true ? children : null;
		}

		if (when === "signed-out") {
			return isSignedIn === false ? children : null;
		}

		return null;
	},

	SignInButton: ({ children }) => children,
	SignUpButton: ({ children }) => children,
	UserButton: () => null,
}));

// 実際のAPIに接続せず、通信結果をテストごとに制御する
const fetchMock = vi.fn();

// Todo APIのJSONレスポンスを再現する
const createTodosResponse = (todos) => {
	return Response.json(todos, {
		status: 200,
	});
};

// Clerkの認証状態を再現するテストデータ
const loadingAuth = {
	isLoaded: false,
	isSignedIn: undefined,
	userId: undefined,
};

const signedOutAuth = {
	isLoaded: true,
	isSignedIn: false,
	userId: null,
};

const userAAuth = {
	isLoaded: true,
	isSignedIn: true,
	userId: "user_A",
};

const userBAuth = {
	isLoaded: true,
	isSignedIn: true,
	userId: "user_B",
};

// ユーザー間のデータ混在を検出できるように異なるTodoを用意する
const userATodos = [
	{
		id: "101",
		title: "Aさんの非公開タスク",
		date: "2099-01-01",
		priority: "high",
		completed: false,
		created_at: "2026-01-01T00:00:00.000Z",
		updated_at: "2026-01-01T00:00:00.000Z",
	},
];

const userBTodos = [
	{
		id: "201",
		title: "Bさんの非公開タスク",
		date: "2099-02-01",
		priority: "low",
		completed: true,
		created_at: "2026-02-01T00:00:00.000Z",
		updated_at: "2026-02-01T00:00:00.000Z",
	},
];

// テスト間で認証状態や通信結果が引き継がれないようにする
beforeEach(() => {
	useAuthMock.mockReset();
	fetchMock.mockReset();

	useAuthMock.mockReturnValue(signedOutAuth);

	vi.stubGlobal("fetch", fetchMock);
});

// テスト終了後にグローバル関数を元の状態へ戻す
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("AppPage authentication", () => {
	test("shows the login prompt without fetching todos when signed out", () => {
		useAuthMock.mockReturnValue(signedOutAuth);

		render(createElement(AppPage));

		expect(
			screen.getByText("TaskManagerを利用するにはログインしてください。"),
		).toBeInTheDocument();

		expect(screen.queryByPlaceholderText("ToDoを入力")).not.toBeInTheDocument();

		expect(fetchMock).not.toHaveBeenCalled();
	});

	test("does not render or fetch todos while authentication is loading", () => {
		useAuthMock.mockReturnValue(loadingAuth);

		render(createElement(AppPage));

		expect(screen.queryByPlaceholderText("ToDoを入力")).not.toBeInTheDocument();

		expect(fetchMock).not.toHaveBeenCalled();
	});

	test("fetches and displays todos for the authenticated user", async () => {
		useAuthMock.mockReturnValue(userAAuth);

		fetchMock.mockResolvedValueOnce(createTodosResponse(userATodos));

		render(createElement(AppPage));

		expect(await screen.findByText("Aさんの非公開タスク")).toBeInTheDocument();

		expect(screen.getByPlaceholderText("ToDoを入力")).toBeInTheDocument();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0][0]).toBe("/api/todos");
	});
});

describe("Todo data protection on sign-out", () => {
	test.each([
		["/app", AppPage],
		["/", Home],
	])(
		"removes the previous user's todos immediately after sign-out on %s",
		async (_path, Page) => {
			useAuthMock.mockReturnValue(userAAuth);

			fetchMock.mockResolvedValueOnce(createTodosResponse(userATodos));

			const { rerender } = render(createElement(Page));

			expect(
				await screen.findByText("Aさんの非公開タスク"),
			).toBeInTheDocument();

			expect(fetchMock).toHaveBeenCalledTimes(1);

			// ページを維持したままログアウトした状態を再現する
			useAuthMock.mockReturnValue(signedOutAuth);

			rerender(createElement(Page));

			expect(screen.queryByText("Aさんの非公開タスク")).not.toBeInTheDocument();

			expect(
				screen.queryByPlaceholderText("ToDoを入力"),
			).not.toBeInTheDocument();

			expect(fetchMock).toHaveBeenCalledTimes(1);
		},
	);
});

describe("Todo data protection on account switch", () => {
	test.each([
		["/app", AppPage],
		["/", Home],
	])(
		"removes the previous user's todos immediately after switching accounts on %s",
		async (_path, Page) => {
			useAuthMock.mockReturnValue(userAAuth);

			fetchMock.mockResolvedValueOnce(createTodosResponse(userATodos));

			const { rerender } = render(createElement(Page));

			expect(
				await screen.findByText("Aさんの非公開タスク"),
			).toBeInTheDocument();

			// Bさんの取得が完了していない状態を維持する
			fetchMock.mockImplementationOnce(() => new Promise(() => {}));

			useAuthMock.mockReturnValue(userBAuth);

			rerender(createElement(Page));

			expect(screen.queryByText("Aさんの非公開タスク")).not.toBeInTheDocument();
		},
	);

	test.each([
		["/app", AppPage],
		["/", Home],
	])(
		"fetches and displays the new user's todos after switching accounts on %s",
		async (_path, Page) => {
			useAuthMock.mockReturnValue(userAAuth);

			fetchMock
				.mockResolvedValueOnce(createTodosResponse(userATodos))
				.mockResolvedValueOnce(createTodosResponse(userBTodos));

			const { rerender } = render(createElement(Page));

			expect(
				await screen.findByText("Aさんの非公開タスク"),
			).toBeInTheDocument();

			expect(fetchMock).toHaveBeenCalledTimes(1);

			// ログイン状態を維持したままユーザーを切り替える
			useAuthMock.mockReturnValue(userBAuth);

			rerender(createElement(Page));

			expect(
				await screen.findByText("Bさんの非公開タスク"),
			).toBeInTheDocument();

			expect(screen.queryByText("Aさんの非公開タスク")).not.toBeInTheDocument();

			expect(fetchMock).toHaveBeenCalledTimes(2);
			expect(fetchMock.mock.calls[1][0]).toBe("/api/todos");
		},
	);
});

describe("Todo fetch cancellation", () => {
	test.each([
		["/app", AppPage],
		["/", Home],
	])("aborts the pending todo request on sign-out on %s", (_path, Page) => {
		useAuthMock.mockReturnValue(userAAuth);

		// レスポンスを保留し、通信中のログアウトを再現する
		fetchMock.mockImplementationOnce(() => new Promise(() => {}));

		const { rerender } = render(createElement(Page));

		expect(fetchMock).toHaveBeenCalledTimes(1);

		const signal = fetchMock.mock.calls[0][1]?.signal;

		expect(signal).toBeDefined();
		expect(signal.aborted).toBe(false);

		useAuthMock.mockReturnValue(signedOutAuth);

		rerender(createElement(Page));

		expect(signal.aborted).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	test.each([
		["/app", AppPage],
		["/", Home],
	])(
		"aborts the previous user's pending todo request on account switch on %s",
		async (_path, Page) => {
			useAuthMock.mockReturnValue(userAAuth);

			fetchMock
				.mockImplementationOnce(() => new Promise(() => {}))
				.mockResolvedValueOnce(createTodosResponse(userBTodos));

			const { rerender } = render(createElement(Page));

			expect(fetchMock).toHaveBeenCalledTimes(1);

			const previousSignal = fetchMock.mock.calls[0][1]?.signal;

			expect(previousSignal).toBeDefined();
			expect(previousSignal.aborted).toBe(false);

			useAuthMock.mockReturnValue(userBAuth);

			rerender(createElement(Page));

			expect(previousSignal.aborted).toBe(true);

			expect(
				await screen.findByText("Bさんの非公開タスク"),
			).toBeInTheDocument();

			expect(fetchMock).toHaveBeenCalledTimes(2);

			const currentSignal = fetchMock.mock.calls[1][1]?.signal;

			expect(currentSignal).toBeDefined();
			expect(currentSignal).not.toBe(previousSignal);
			expect(currentSignal.aborted).toBe(false);
		},
	);
});

describe("Todo fetch response isolation", () => {
	test("ignores a stale response after switching accounts", async () => {
		const pendingRequest = Promise.withResolvers();

		const staleResponse = createTodosResponse(userATodos);
		const staleJson = vi.spyOn(staleResponse, "json");

		useAuthMock.mockReturnValue(userAAuth);

		fetchMock
			.mockReturnValueOnce(pendingRequest.promise)
			.mockResolvedValueOnce(createTodosResponse(userBTodos));

		const { rerender } = render(createElement(AppPage));

		expect(fetchMock).toHaveBeenCalledTimes(1);

		useAuthMock.mockReturnValue(userBAuth);

		rerender(createElement(AppPage));

		expect(await screen.findByText("Bさんの非公開タスク")).toBeInTheDocument();

		// キャンセル後に古い通信結果が到着する状況を再現する
		await act(async () => {
			pendingRequest.resolve(staleResponse);
			await pendingRequest.promise;
		});

		expect(staleJson).not.toHaveBeenCalled();

		expect(screen.queryByText("Aさんの非公開タスク")).not.toBeInTheDocument();

		expect(screen.getByText("Bさんの非公開タスク")).toBeInTheDocument();
	});
	test("does not display stale todos when JSON parsing finishes after an account switch", async () => {
		const pendingJson = Promise.withResolvers();

		const response = createTodosResponse(userATodos);

		const jsonMock = vi
			.spyOn(response, "json")
			.mockReturnValueOnce(pendingJson.promise);

		useAuthMock.mockReturnValue(userAAuth);

		fetchMock
			.mockResolvedValueOnce(response)
			.mockResolvedValueOnce(createTodosResponse(userBTodos));

		const { rerender } = render(createElement(AppPage));

		// AさんのJSON読み込みが始まったことを確認する
		await waitFor(() => {
			expect(jsonMock).toHaveBeenCalledTimes(1);
		});

		useAuthMock.mockReturnValue(userBAuth);

		rerender(createElement(AppPage));

		expect(await screen.findByText("Bさんの非公開タスク")).toBeInTheDocument();

		await act(async () => {
			pendingJson.resolve(userATodos);
			await pendingJson.promise;
		});

		expect(screen.queryByText("Aさんの非公開タスク")).not.toBeInTheDocument();

		expect(screen.getByText("Bさんの非公開タスク")).toBeInTheDocument();
	});
	test("does not log an expected abort error after sign-out", async () => {
		const pendingRequest = Promise.withResolvers();

		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});

		useAuthMock.mockReturnValue(userAAuth);

		fetchMock.mockReturnValueOnce(pendingRequest.promise);

		const { rerender } = render(createElement(AppPage));

		expect(fetchMock).toHaveBeenCalledTimes(1);

		const signal = fetchMock.mock.calls[0][1]?.signal;

		expect(signal.aborted).toBe(false);

		useAuthMock.mockReturnValue(signedOutAuth);

		rerender(createElement(AppPage));

		expect(signal.aborted).toBe(true);

		await act(async () => {
			pendingRequest.reject(
				new DOMException("The operation was aborted.", "AbortError"),
			);
		});

		expect(consoleError).not.toHaveBeenCalled();
	});
	test("logs a network failure when the request was not aborted", async () => {
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});

		useAuthMock.mockReturnValue(userAAuth);

		fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

		render(createElement(AppPage));

		await waitFor(() => {
			expect(consoleError).toHaveBeenCalledWith(
				"Todoの取得中にエラーが発生しました",
				{ name: "TypeError" },
			);
		});

		expect(screen.queryByText("Aさんの非公開タスク")).not.toBeInTheDocument();
	});
});

describe("Todo edit state isolation", () => {
	test("clears an unfinished edit after switching accounts", async () => {
		useAuthMock.mockReturnValue(userAAuth);

		fetchMock
			.mockResolvedValueOnce(createTodosResponse(userATodos))
			.mockResolvedValueOnce(createTodosResponse(userBTodos));

		const { rerender } = render(createElement(AppPage));

		expect(await screen.findByText("Aさんの非公開タスク")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "タスクを編集" }));

		const editInput = screen.getByDisplayValue("Aさんの非公開タスク");

		fireEvent.change(editInput, {
			target: { value: "Aさんが編集中の個人情報" },
		});

		expect(editInput).toHaveValue("Aさんが編集中の個人情報");

		useAuthMock.mockReturnValue(userBAuth);

		rerender(createElement(AppPage));

		expect(
			screen.queryByDisplayValue("Aさんが編集中の個人情報"),
		).not.toBeInTheDocument();

		expect(
			screen.queryByRole("heading", { name: "タスクを編集" }),
		).not.toBeInTheDocument();

		expect(await screen.findByText("Bさんの非公開タスク")).toBeInTheDocument();

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});

describe("Todo update notification isolation", () => {
	test("does not show a previous user's update error after an account switch", async () => {
		const pendingUpdate = Promise.withResolvers();
		const alertMock = vi.fn();

		vi.stubGlobal("alert", alertMock);

		vi.spyOn(console, "error").mockImplementation(() => {});

		useAuthMock.mockReturnValue(userAAuth);

		fetchMock
			.mockResolvedValueOnce(createTodosResponse(userATodos))
			.mockReturnValueOnce(pendingUpdate.promise)
			.mockResolvedValueOnce(createTodosResponse(userBTodos));

		const { rerender } = render(createElement(AppPage));

		expect(await screen.findByText("Aさんの非公開タスク")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "タスクを編集" }));

		fireEvent.click(screen.getByRole("button", { name: "保存" }));

		expect(fetchMock).toHaveBeenCalledTimes(2);

		expect(fetchMock.mock.calls[1][1]).toEqual(
			expect.objectContaining({ method: "PUT" }),
		);

		useAuthMock.mockReturnValue(userBAuth);

		rerender(createElement(AppPage));

		expect(await screen.findByText("Bさんの非公開タスク")).toBeInTheDocument();

		// Aさんの更新失敗がBさんの画面に通知されないことを確認する
		await act(async () => {
			pendingUpdate.resolve(
				Response.json(
					{ error: { message: "更新に失敗しました" } },
					{ status: 500 },
				),
			);

			await pendingUpdate.promise;
		});

		expect(alertMock).not.toHaveBeenCalled();

		expect(screen.getByText("Bさんの非公開タスク")).toBeInTheDocument();
	});
	test("notifies the current user when their update fails", async () => {
		const alertMock = vi.fn();

		vi.stubGlobal("alert", alertMock);

		vi.spyOn(console, "error").mockImplementation(() => {});

		useAuthMock.mockReturnValue(userAAuth);

		fetchMock
			.mockResolvedValueOnce(createTodosResponse(userATodos))
			.mockResolvedValueOnce(
				Response.json(
					{ error: { message: "更新に失敗しました" } },
					{ status: 500 },
				),
			);

		render(createElement(AppPage));

		expect(await screen.findByText("Aさんの非公開タスク")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "タスクを編集" }));

		fireEvent.click(screen.getByRole("button", { name: "保存" }));

		await waitFor(() => {
			expect(alertMock).toHaveBeenCalledTimes(1);
		});

		expect(alertMock).toHaveBeenCalledWith(
			expect.stringContaining("更新に失敗しました"),
		);

		expect(fetchMock.mock.calls[1][1]).toEqual(
			expect.objectContaining({ method: "PUT" }),
		);

		expect(screen.getByDisplayValue("Aさんの非公開タスク")).toBeInTheDocument();
	});
});

describe("Todo creation", () => {
	test("adds a newly created todo to the list exactly once", async () => {
		useAuthMock.mockReturnValue(userAAuth);

		const createdTodo = {
			id: "102",
			title: "新しく追加したタスク",
			date: "2099-03-01",
			priority: "medium",
			completed: false,
			created_at: "2026-03-01T00:00:00.000Z",
			updated_at: "2026-03-01T00:00:00.000Z",
		};

		fetchMock
			.mockResolvedValueOnce(createTodosResponse(userATodos))
			.mockResolvedValueOnce(Response.json(createdTodo, { status: 201 }));

		render(createElement(AppPage));

		expect(await screen.findByText("Aさんの非公開タスク")).toBeInTheDocument();

		fireEvent.change(screen.getByPlaceholderText("ToDoを入力"), {
			target: { value: "新しく追加したタスク" },
		});

		fireEvent.click(screen.getByRole("button", { name: "タスクを追加" }));

		const addedTodos = await screen.findAllByText("新しく追加したタスク");

		expect(addedTodos).toHaveLength(1);

		expect(fetchMock).toHaveBeenCalledTimes(2);

		expect(fetchMock.mock.calls[1][1]).toEqual(
			expect.objectContaining({
				method: "POST",
			}),
		);

		expect(screen.getByText("Aさんの非公開タスク")).toBeInTheDocument();
	});
});
