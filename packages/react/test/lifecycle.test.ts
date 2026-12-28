// @vitest-environment jsdom
import { StrictMode, act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScrollSequenceOptions } from "@scrollframe/core";

const engines: FakeEngine[] = [];

class FakeEngine {
  started = 0;
  destroyed = 0;
  constructor(readonly options: ScrollSequenceOptions) {
    engines.push(this);
  }
  start() {
    this.started++;
    return this;
  }
  destroy() {
    this.destroyed++;
  }
}

vi.mock("@scrollframe/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@scrollframe/core")>()),
  ScrollSequence: FakeEngine,
}));

const { ScrollSequence } = await import("../src/index.js");

const manifest = {
  version: 1,
  frameCount: 10,
  baseUrl: "/sequence",
  pattern: "frame-{index}.webp",
  padding: 4,
  poster: "poster.webp",
  sets: [{ name: "desktop", maxViewportWidth: null, width: 1920, height: 1080, dir: "desktop" }],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  engines.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(props: Record<string, unknown> = {}, strict = false) {
  const element = createElement(ScrollSequence, { manifest, alt: "Scene", ...props });
  act(() => root.render(strict ? createElement(StrictMode, null, element) : element));
}

describe("ScrollSequence lifecycle", () => {
  it("starts one engine bound to the rendered section and canvas", () => {
    render({ baseUrl: "https://cdn.example.com/seq" });
    expect(engines).toHaveLength(1);
    const [engine] = engines;
    expect(engine!.started).toBe(1);
    expect(engine!.options.container).toBe(host.querySelector("section"));
    expect(engine!.options.canvas).toBe(host.querySelector("canvas"));
    expect(engine!.options.baseUrl).toBe("https://cdn.example.com/seq");
  });

  it("asks the engine for full width unless told otherwise", () => {
    render();
    expect(engines[0]!.options.fullWidth).toBe(true);
    render({ fullWidth: false });
    expect(engines[1]!.options.fullWidth).toBe(false);
  });

  it("destroys the engine on unmount", () => {
    render();
    act(() => root.unmount());
    expect(engines[0]!.destroyed).toBe(1);
    root = createRoot(host); // afterEach unmounts again
  });

  it("leaves exactly one live engine under StrictMode double effects", () => {
    render({}, true);
    const live = engines.filter((engine) => engine.started > engine.destroyed);
    expect(live).toHaveLength(1);
  });

  it("keeps the engine when only onProgress changes, and calls the latest callback", () => {
    const first = vi.fn();
    const second = vi.fn();
    render({ onProgress: first });
    render({ onProgress: second });
    expect(engines).toHaveLength(1);
    engines[0]!.options.onProgress!(0.5, 4);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(0.5, 4);
  });

  it("recreates the engine when baseUrl changes", () => {
    render({ baseUrl: "/a" });
    render({ baseUrl: "/b" });
    expect(engines).toHaveLength(2);
    expect(engines[0]!.destroyed).toBe(1);
    expect(engines[1]!.options.baseUrl).toBe("/b");
  });

  it("does not recreate the engine when re-rendered with the same manifest object", () => {
    render();
    render({ className: "hero" });
    expect(engines).toHaveLength(1);
  });
});

describe("ScrollSequence captions", () => {
  const scrollListeners = () => {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const scrolls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([type]) => type === "scroll").length;
    return () => scrolls(added) - scrolls(removed);
  };

  it("hides a caption out of its range, with one tracker under StrictMode, and cleans up on unmount", () => {
    const live = scrollListeners();
    render({ children: createElement("p", { "data-sf-from": "20%", "data-sf-to": "10%" }, "Never") }, true);
    const caption = host.querySelector("p")!;
    expect([caption.style.opacity, caption.style.pointerEvents]).toEqual(["0", "none"]);
    expect(live()).toBe(1);
    act(() => root.unmount());
    expect([caption.style.opacity, caption.style.pointerEvents]).toEqual(["", ""]);
    expect(live()).toBe(0);
    vi.restoreAllMocks();
    root = createRoot(host); // afterEach unmounts again
  });

  it("leaves children without the attributes alone", () => {
    const read = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    render({ children: createElement("p", null, "Plain") });
    expect(host.querySelector("p")!.hasAttribute("style")).toBe(false);
    expect(read).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("ScrollSequence keys", () => {
  it("renders one <source> per set without duplicate React keys when two sets share a width", () => {
    const twins = {
      ...manifest,
      sets: [
        { name: "phone", maxViewportWidth: 767, width: 720, height: 405, dir: "phone" },
        { name: "phone-hd", maxViewportWidth: 767, width: 1080, height: 608, dir: "phone-hd" },
        { name: "desktop", maxViewportWidth: null, width: 1920, height: 1080, dir: "desktop" },
      ],
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    render({ manifest: twins });
    const keyWarnings = errors.mock.calls.filter((args) => args.some((a) => String(a).includes("same key")));
    errors.mockRestore();
    expect(keyWarnings).toEqual([]);
    expect(host.querySelectorAll("source")).toHaveLength(2);
  });
});
