import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Runs `action` when the new sequence is written, whole, in its hidden folder inside `out`, and has not
 * taken the place of the previous one yet. Returns how to stop waiting.
 */
export function beforeSwap(out: string, action: (staging: string) => void): () => void {
  let waiting = true;
  const look = () => {
    if (!waiting) return;
    const staging = existsSync(out) && readdirSync(out).find((name) => name.startsWith(".scrollframe-new-"));
    if (staging && existsSync(join(out, staging, "manifest.json"))) {
      waiting = false;
      action(join(out, staging));
    } else setImmediate(look);
  };
  look();
  return () => {
    waiting = false;
  };
}

/** What the command says without the figures of quality, which depend on the ffmpeg of the computer. */
export const withoutQuality = (text: string) => text.replace(/ {2}quality \d+\/100/g, "").replace(/^ {2}\(quality: .*\)\n/gm, "");
