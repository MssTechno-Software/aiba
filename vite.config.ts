import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import path from "path";

const root = path.resolve(__dirname, "./src");

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), "");

	return {
		plugins: [react()],
		resolve: {
			alias: {
				"~": root,
			},
		},
		server: {
			// The backend rejects CORS preflight (OPTIONS) requests, so the browser
			// calls same-origin /api and the dev server forwards it to the backend.
			proxy: env.API_PROXY_TARGET
				? {
						"/api": {
							target: env.API_PROXY_TARGET,
							changeOrigin: true,
							rewrite: (p) => p.replace(/^\/api/, ""),
						},
					}
				: undefined,
		},
	};
});
