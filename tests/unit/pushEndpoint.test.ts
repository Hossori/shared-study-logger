import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "../../src/worker/lib/pushEndpoint";

describe("isAllowedPushEndpoint", () => {
	it("accepts known browser push service hosts", () => {
		expect(
			isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"),
		).toBe(true);
		expect(
			isAllowedPushEndpoint(
				"https://updates.push.services.mozilla.com/wpush/v2/abc",
			),
		).toBe(true);
		expect(
			isAllowedPushEndpoint("https://web.push.apple.com/Qabc"),
		).toBe(true);
		expect(
			isAllowedPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=1"),
		).toBe(true);
	});

	it("rejects http, unknown hosts, and invalid URLs", () => {
		expect(isAllowedPushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(
			false,
		);
		expect(isAllowedPushEndpoint("https://push.example.test/subscribe")).toBe(
			false,
		);
		expect(isAllowedPushEndpoint("not-a-url")).toBe(false);
	});
});
