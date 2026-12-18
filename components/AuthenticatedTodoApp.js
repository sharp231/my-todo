import { useAuth } from "@clerk/nextjs";
import TodoApp from "./TodoApp";

const AuthenticatedTodoApp = () => {
	const { isLoaded, isSignedIn, userId } = useAuth();
	// 認証ユーザーを特定できるまで個人データを表示しない
	if (!isLoaded || !isSignedIn || !userId) {
		return null;
	}

	// アカウント変更時に以前のユーザーの入力内容やTodoを破棄する
	return <TodoApp key={userId} />;
};

export default AuthenticatedTodoApp;
