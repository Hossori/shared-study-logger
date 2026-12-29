/**
 * preview 用ビルド: Vite の `--mode preview` で `cloudflare.config.ts` の preview を選ぶ。
 */
import { spawn } from "node:child_process";

const child = spawn("tsc -b && vite build --mode preview", {
	env: process.env,
	stdio: "inherit",
	shell: true,
});

child.on("exit", (code, signal) => {
	process.exit(signal ? 1 : (code ?? 1));
});

child.on("error", (error) => {
	console.error(error);
	process.exit(1);
});