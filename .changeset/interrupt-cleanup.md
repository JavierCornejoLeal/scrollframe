---
"@scrollframe/cli": patch
---

Ctrl+C while generating no longer leaves a `.scrollframe-new-*` folder behind now and then. The CLI used to remove the folder while frames were still being encoded on other threads, which could write into it afterwards. It now stops ffmpeg, waits for the frames in progress, removes the folder and then exits. A second Ctrl+C still exits at once.
