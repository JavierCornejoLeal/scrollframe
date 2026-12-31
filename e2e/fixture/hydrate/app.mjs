// The same tree for the server (vite.config.mjs) and the browser (main.mjs). Without JSX, so that Node can import it.
import { StrictMode, createElement } from "react";
import { ScrollSequence } from "@scrollframe/react";

export const app = (manifest, onProgress) =>
  createElement(
    StrictMode,
    null,
    createElement(
      ScrollSequence,
      { manifest, alt: "Synthetic test pattern with a running frame counter", scrollLength: "400vh", onProgress },
      createElement("h1", null, "scrollframe server-rendered"),
      createElement("p", { "sf-from": "70%" }, "Drink"),
    ),
  );
