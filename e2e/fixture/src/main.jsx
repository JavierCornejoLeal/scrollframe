import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ScrollSequence } from "@scrollframe/react";
// Imported statically, exactly as the README recommends.
import manifest from "../public/sequence/manifest.json";

// `?below` places the sequence under a tall intro, to test that frames load late.
const below = new URLSearchParams(location.search).has("below");

// `?captions` adds texts tied to stretches of the scroll (captions.spec.mjs).
const captions = new URLSearchParams(location.search).get("captions");

// Read by the Playwright specs.
window.__scrollframe = { progress: null, frame: null };

function App() {
  return (
    <main>
      {below && <div className="note" style={{ height: "300vh" }}>Intro</div>}
      <ScrollSequence
        manifest={manifest}
        alt="Synthetic test pattern with a running frame counter"
        scrollLength="400vh"
        priority={!below}
        overlayClassName="overlay"
        sf-effect={captions || undefined}
        onProgress={(progress, frame) => {
          window.__scrollframe = { progress, frame };
        }}
      >
        <h1>scrollframe end-to-end</h1>
        {captions !== null && (
          <>
            <p sf-to="30%">Pour</p>
            <p sf-from="30%" sf-to="60%">Wait</p>
            <p sf-from=".7">
              Drink <a href="#menu">menu</a>
            </p>
          </>
        )}
      </ScrollSequence>
      <footer className="note">The end</footer>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
