import { describe, expect, it } from "vitest";
import { fillGaps } from "../src/fill.js";

const width = 40;
const height = 30;
const stride = width * 3;

/** Different in every row and column, so any wrong offset shows. */
const picture = Buffer.from(Array.from({ length: stride * height }, (_, i) => (i * 7 + Math.floor(i / stride) * 13) % 251));

const flipped = (data: Buffer) => {
  const rows = Array.from({ length: data.length / stride }, (_, y) => data.subarray(y * stride, (y + 1) * stride));
  return Buffer.concat(rows.reverse());
};

describe("the gaps of a zoomed out crop", () => {
  const whole = { left: 0, top: 0, width, height, from: 0, to: 1 };

  it("fills below exactly as it fills above", () => {
    const above = fillGaps({ data: picture, width, height }, { ...whole, above: 8, below: 0 });
    const below = fillGaps({ data: flipped(picture), width, height }, { ...whole, above: 0, below: 8 });
    expect(below.height).toBe(height + 8);
    expect(flipped(below.data).equals(above.data)).toBe(true);
  });

  it("leaves the picture itself untouched between both gaps", () => {
    const { data } = fillGaps({ data: picture, width, height }, { ...whole, above: 6, below: 4 });
    expect(data.subarray(6 * stride, (6 + height) * stride).equals(picture)).toBe(true);
  });
});
