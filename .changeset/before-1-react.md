---
"@scrollframe/react": minor
---

It works with React 18 and 19, and both are now tested: rendered on the server and in the browser. Before, it accepted any version from 18 on, also ones that do not exist yet. With React 18 it no longer writes a warning about `fetchPriority` in the console during development.

It brings the exact version of `@scrollframe/core` it was made with. The documentation says which browsers it works in: Chrome and Edge 108, Firefox 101 and Safari 15.4, or later. They are the same as before.

**What to change:** nothing with React 18 or 19. If your project also installs `@scrollframe/core`, update both together.
