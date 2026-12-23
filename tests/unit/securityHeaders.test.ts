import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONTENT_SECURITY_POLICY } from "../../src/worker/lib/securityHeaders";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("CONTENT_SECURITY_POLICY", () => {
	it("includes the sha256 hash of the inline theme script in index.html", () => {
		const html = readFileSync(join(root, "index.html"), "utf8");
		const match = html.match(/<script>([\s\S]*?)<\/script>/);
		expect(match).not.toBeNull();
		const hash = createHash("sha256")
			.update(match?.[1] ?? "", "utf8")
			.digest("base64");
		expect(CONTENT_SECURITY_POLICY).toContain(`'sha256-${hash}'`);
	});
});
