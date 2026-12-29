import { spawn } from "node:child_process";

/** What opens an address in the default browser, never through a shell. */
export function openCommand(platform: NodeJS.Platform, url: string): [command: string, args: string[]] {
  if (platform === "darwin") return ["open", [url]];
  // `start` would need cmd, which reads "&" and "%" in the address.
  if (platform === "win32") return ["rundll32", ["url.dll,FileProtocolHandler", url]];
  return ["xdg-open", [url]];
}

/** Opens the default browser. Rejects when there is nothing to open it with. */
export function openBrowser(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const [command, args] = openCommand(process.platform, url);
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.on("error", reject);
    child.on("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
