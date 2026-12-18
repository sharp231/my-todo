import { fileURLToPath } from "node:url";
import { normalizePath, transformWithOxc } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

const projectRoot = normalizePath(fileURLToPath(new URL(".", import.meta.url)));

export default defineConfig({
	plugins: [
		{
			name: "transform-js-as-jsx",
			enforce: "pre",
			transform(code, id) {
				const filePath = normalizePath(id.split("?")[0]);

				if (!filePath.startsWith(projectRoot)) {
					return null;
				}

				const relativePath = filePath.slice(projectRoot.length);

				const isComponent = relativePath.startsWith("components/");
				const isPage =
					relativePath.startsWith("src/pages/") &&
					!relativePath.startsWith("src/pages/api/");

				if (!filePath.endsWith(".js") || (!isComponent && !isPage)) {
					return null;
				}

				return transformWithOxc(code, filePath, {
					lang: "jsx",
					jsx: {
						runtime: "automatic",
					},
				});
			},
		},
	],
	test: {
		environment: "node",
		globals: true,
		setupFiles: ["./src/__tests__/setup.js"],
		exclude: [...configDefaults.exclude, "**/*.integration.test.js"],
		coverage: {
			provider: "v8",
			reporter: ["text", "json", "html"],
			exclude: ["node_modules/", "src/__tests__/"],
		},
	},
});
