import { describe, expect, it } from "vitest";
import { detailByColumn, suggestCentre } from "../src/suggest.js";

const WIDTH = 640;
const HEIGHT = 360;

/** A flat grey image with a checkerboard, the sharpest detail there is, `size` px wide around each point (0-1). */
function image(points: number[], size = 80, contrast = 100): Uint8Array {
  const data = new Uint8Array(WIDTH * HEIGHT).fill(120);
  for (const point of points) {
    const from = Math.round(point * WIDTH - size / 2);
    for (let y = 100; y < 260; y++) {
      for (let x = Math.max(0, from); x < Math.min(WIDTH, from + size); x++) data[y * WIDTH + x] = 120 + ((x + y) % 2 ? contrast : -contrast);
    }
  }
  return data;
}

function suggested(images: Uint8Array[], aspect = 0.6): number {
  const columns = new Float64Array(WIDTH);
  for (const data of images) detailByColumn(data, WIDTH, HEIGHT).forEach((value, x) => (columns[x]! += value));
  return suggestCentre(columns, HEIGHT, aspect);
}

describe("suggestion", () => {
  it.each([0.25, 0.3, 0.7])("finds what is sharp at %d of the width", (point) => {
    for (const aspect of [0.6, 0.8]) expect(Math.abs(suggested([image([point])], aspect) - point * 100)).toBeLessThanOrEqual(4);
  });

  it.each([
    ["nothing is sharp", [image([])]],
    ["the subject is in the centre", [image([0.5])]],
    ["it is just off the centre", [image([0.53])]],
    ["both sides are alike", [image([0.3, 0.7]), image([0.5])]],
    ["there are no images", []],
  ])("is the centre when %s", (_name, images) => {
    expect(suggested(images)).toBe(50);
  });

  it("every image weighs the same, however sharp it is", () => {
    // One very sharp image on the left against two softer ones on the right.
    expect(suggested([image([0.25], 80, 110), image([0.75], 80, 20), image([0.75], 80, 20)])).toBeGreaterThan(65);
  });

  it("the window stays inside the video", () => {
    const half = (0.6 * HEIGHT * 50) / WIDTH;
    expect(suggested([image([0.02])])).toBeGreaterThanOrEqual(Math.floor(half));
    expect(suggested([image([0.98])])).toBeLessThanOrEqual(Math.ceil(100 - half));
  });
});
