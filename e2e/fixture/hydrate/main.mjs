import { version } from "react";
import { hydrateRoot } from "react-dom/client";
import { app } from "./app.mjs";
import manifest from "../public/sequence/manifest.json";

// Read by react-versions.spec.mjs.
window.__react = version;
window.__serverPoster = document.querySelector("picture img");
window.__scrollframe = { progress: null, frame: null };
window.__root = hydrateRoot(
  document.getElementById("root"),
  app(manifest, (progress, frame) => (window.__scrollframe = { progress, frame })),
);
