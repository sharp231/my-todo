import { SignInButton, Show, UserButton } from "@clerk/nextjs";
import Head from "next/head";
// import { useState } from 'react';
// import LandingPage from '../../components/LandingPage';
import AuthenticatedTodoApp from "../../components/AuthenticatedTodoApp";

const Home = () => {
	return (
		<div>
			<Head>
				<title>TaskManager</title>
				<meta name="description" content="Next.js Todoアプリ" />
				<link rel="icon" href="/favicon.svg" />
			</Head>
			<Show when="signed-out">
				<main className="min-h-screen flex items-center justify-center bg-gray-50">
					<section className="text-center">
						<h1 className="text-3xl font-bold mb-4">TaskManager</h1>

						<p className="text-gray-600 mb-6">
							TaskManagerを利用するにはログインしてください。
						</p>

						<SignInButton>
							<button
								type="button"
								className="px-6 py-3 rounded-lg bg-blue-600 text-white"
							>
								ログイン
							</button>
						</SignInButton>
					</section>
				</main>
			</Show>
			<Show when="signed-in">
				<header className="flex justify-end p-4 ">
					<UserButton />
				</header>
			</Show>

			<AuthenticatedTodoApp />
		</div>
	);
};
export default Home;

// const Home = () => {
//   const [isStarted, setIsStarted] = useState(false);

//   return (
//     <div>
//       <Head>
//         <title>TaskManager</title>
//         <meta name="description" content="Next.js Todoアプリ" />
//         <link rel="icon" href="/favicon.svg" />
//       </Head>

//       {isStarted ? (
//         <TodoApp />
//       ) : (
//         <LandingPage onStart={() => setIsStarted(true)} />
//       )}
//     </div>
//   );
// };

// export default Home;

// const Home = () => null;

// export const getServerSideProps = () => ({
//   redirect: {
//     destination: '/app',
//     permanent: false,
//   },
// });

// export default Home;
