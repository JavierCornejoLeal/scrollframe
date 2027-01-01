import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { ScrollSequence } from "../src/index.js";

const manifest = {
  version: 1,
  frameCount: 10,
  baseUrl: "/sequence",
  pattern: "frame-{index}.webp",
  padding: 4,
  poster: "poster.webp",
  sets: [
    { name: "mobile", maxViewportWidth: 767, width: 720, height: 405, dir: "mobile" },
    { name: "desktop", maxViewportWidth: null, width: 1920, height: 1080, dir: "desktop" },
  ],
};

function render(props: Partial<Parameters<typeof ScrollSequence>[0]> = {}) {
  return renderToString(
    createElement(ScrollSequence, { manifest, alt: "Coffee being poured", ...props }, createElement("h1", null, "Our story")),
  );
}

const captionStyle =
  '<style>@media (scripting:enabled){picture+canvas+div [sf-from]:not([sf-from="0"],[sf-from="0%"]){opacity:0}}</style>';

describe("ScrollSequence (SSR)", () => {
  it("server-renders an indexable poster with alt text and fixed dimensions", () => {
    const html = render();
    expect(html).toContain('alt="Coffee being poured"');
    expect(html).toContain('src="/sequence/desktop/poster.webp"');
    expect(html).toContain('width="1920"');
    expect(html).toContain('height="1080"');
    expect(html).toContain('media="(max-width: 767px)"');
    expect(html).toContain('srcSet="/sequence/mobile/poster.webp"');
  });

  it("marks the canvas as decorative and renders overlays as real HTML", () => {
    const html = render();
    expect(html).toMatch(/<canvas[^>]*aria-hidden="true"/);
    expect(html).toContain("<h1>Our story</h1>");
  });

  it("loads the poster eagerly with high priority by default, lazily otherwise", () => {
    expect(render()).toMatch(/loading="eager"[^>]*fetchPriority="high"|fetchPriority="high"[^>]*loading="eager"/);
    expect(render({ priority: false })).toContain('loading="lazy"');
  });

  it("writes the priority the way React 18 knows it, which has no fetchPriority and no `use`", async () => {
    vi.resetModules();
    vi.doMock("react", async (importOriginal) => {
      const { use: _, ...react18 } = await importOriginal<typeof import("react")>();
      return react18;
    });
    const warned = vi.spyOn(console, "error").mockImplementation(() => {}); // the React that renders is 19
    onTestFinished(() => {
      vi.doUnmock("react");
      vi.resetModules();
      warned.mockRestore();
    });
    const { ScrollSequence: On18 } = await import("../src/index.js");
    const on18 = (priority: boolean) => renderToString(createElement(On18, { manifest, alt: "x", priority }));
    expect(on18(true)).toContain(' fetchpriority="high"');
    expect(on18(false)).toContain(' fetchpriority="auto"');
    expect(on18(true)).not.toContain("fetchPriority");
  });

  it("uses the scroll length as section height", () => {
    expect(render({ scrollLength: "500vh" })).toContain("height:500vh");
  });

  it("keeps its exact server-rendered HTML (poster, canvas, overlay)", () => {
    expect(
      renderToString(
        createElement(ScrollSequence, { manifest, alt: 'Coffee "&" <pour>' }, createElement("h1", null, "Our story")),
      ),
    ).toBe(
      '<section style="position:relative;height:300vh;width:100vw;max-width:none;flex-shrink:0;box-sizing:border-box;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw)">' +
        captionStyle +
        '<div style="position:sticky;top:0;height:100svh;overflow:hidden"><picture><source media="(max-width: 767px)" srcSet="/sequence/mobile/poster.webp" width="720" height="405" type="image/webp"/><img src="/sequence/desktop/poster.webp" alt="Coffee &quot;&amp;&quot; &lt;pour&gt;" width="1920" height="1080" loading="eager" fetchPriority="high" decoding="async" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"/></picture><canvas aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none"></canvas><div style="position:absolute;inset:0"><h1>Our story</h1></div></div></section>',
    );
    expect(
      renderToString(
        createElement(ScrollSequence, { manifest, alt: "x", priority: false, baseUrl: "https://cdn.example.com/seq" }),
      ),
    ).toBe(
      '<section style="position:relative;height:300vh;width:100vw;max-width:none;flex-shrink:0;box-sizing:border-box;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw)">' +
        captionStyle +
        '<div style="position:sticky;top:0;height:100svh;overflow:hidden"><picture><source media="(max-width: 767px)" srcSet="https://cdn.example.com/seq/mobile/poster.webp" width="720" height="405" type="image/webp"/><img src="https://cdn.example.com/seq/desktop/poster.webp" alt="x" width="1920" height="1080" loading="lazy" fetchPriority="auto" decoding="async" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"/></picture><canvas aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none"></canvas><div style="position:absolute;inset:0"></div></div></section>',
    );
  });

  it("server-renders the text of a caption, hidden until the script runs only by the style before it", () => {
    const html = renderToString(
      createElement(ScrollSequence, { manifest, alt: "x" }, createElement("p", { "sf-from": "20%" }, "Later")),
    );
    expect(html).toContain('<p sf-from="20%">Later</p>');
    expect(html.indexOf(captionStyle)).toBeGreaterThan(-1);
    expect(html.indexOf(captionStyle)).toBeLessThan(html.indexOf("Later"));
  });

  it("puts any other attribute on the section, without letting it change what the sequence needs", () => {
    const html = render({ id: "start", "aria-label": "Coffee", role: "region", "data-test": "hero", className: "mine" } as never);
    const section = /<section[^>]*>/.exec(html)![0];
    for (const attribute of ['id="start"', 'aria-label="Coffee"', 'role="region"', 'data-test="hero"', 'class="mine"']) {
      expect(section).toContain(attribute);
    }
    expect(html.match(/id="start"/g)).toHaveLength(1);
    expect(section).toContain("height:300vh");
    expect(section).not.toMatch(/manifest|priority|scrollLength|overlay/i);
  });

  it("keeps its own props, and the undefined ones, out of the section", () => {
    const own = render({ scrollLength: "500vh", fullWidth: false, baseUrl: "/cdn", priority: false, overlayClassName: "ov", onProgress: () => {} });
    expect(/<section[^>]*>/.exec(own)![0]).toBe('<section style="position:relative;height:500vh">');
    expect(render({ "sf-effect": undefined, style: undefined, className: undefined, id: undefined })).toBe(render());
  });

  it("puts sf-effect on the section, where its texts look for it", () => {
    expect(render({ "sf-effect": "words" })).toMatch(/^<section sf-effect="words"/);
    expect(render()).not.toContain("sf-effect");
  });

  it("takes the scroll length of the sequence unless told otherwise", () => {
    const timed = { ...manifest, scrollLength: "630vh" };
    expect(render({ manifest: timed })).toContain("height:630vh");
    expect(render({ manifest: timed, scrollLength: "200vh" })).toContain("height:200vh");
  });

  it("fullWidth={false} leaves the width to the page, as before", () => {
    expect(render({ fullWidth: false })).toContain('<section style="position:relative;height:300vh">');
  });

  it("throws a clear error for an invalid manifest", () => {
    expect(() => render({ manifest: { version: 9 } })).toThrow("Unsupported manifest version: 9.");
  });
});
