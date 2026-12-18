import { describe, expect, it } from "vitest";
import {
	DRUM_HOURS,
	DRUM_MINUTES,
	drumIndexFromScroll,
	drumValueIndex,
	nearestDrumMinute,
} from "../../src/react-app/features/records/form/timeDrumRollUtils";

describe("timeDrumRollUtils", () => {
	it("lists hours 0 through 23 and 5-minute steps", () => {
		expect(DRUM_HOURS).toHaveLength(24);
		expect(DRUM_HOURS[0]).toBe(0);
		expect(DRUM_HOURS[23]).toBe(23);
		expect(DRUM_MINUTES).toEqual([
			0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55,
		]);
	});

	it("snaps a minute onto the wheel without rolling the hour", () => {
		expect(nearestDrumMinute(0)).toBe(0);
		expect(nearestDrumMinute(2)).toBe(0);
		expect(nearestDrumMinute(3)).toBe(5);
		expect(nearestDrumMinute(7)).toBe(5);
		expect(nearestDrumMinute(55)).toBe(55);
		expect(nearestDrumMinute(58)).toBe(55);
		expect(nearestDrumMinute(59)).toBe(55);
	});

	it("finds an exact value or the nearest row", () => {
		expect(drumValueIndex(DRUM_HOURS, 12)).toBe(12);
		expect(drumValueIndex(DRUM_MINUTES, 30)).toBe(6);
		expect(drumValueIndex(DRUM_MINUTES, nearestDrumMinute(7))).toBe(1);
	});

	it("reads the centered row from scrollTop", () => {
		expect(drumIndexFromScroll(0, 36, 24)).toBe(0);
		expect(drumIndexFromScroll(17, 36, 24)).toBe(0);
		expect(drumIndexFromScroll(18, 36, 24)).toBe(1);
		expect(drumIndexFromScroll(36, 36, 24)).toBe(1);
		expect(drumIndexFromScroll(10_000, 36, 24)).toBe(23);
		expect(drumIndexFromScroll(0, 0, 24)).toBe(0);
		expect(drumIndexFromScroll(0, 36, 0)).toBe(0);
	});
});
