import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { MAX_ZOOM } from "../editor/framing.js";
import { SCREENS, type Screen } from "./options.js";

/** The page's own files: next to both src/ and dist/. */
const PAGE = new URL("../editor/", import.meta.url);
const FILES: Record<string, [file: string, type: string]> = {
  "": ["index.html", "text/html; charset=utf-8"],
  "style.css": ["style.css", "text/css; charset=utf-8"],
  "editor.js": ["editor.js", "text/javascript; charset=utf-8"],
  "framing.js": ["framing.js", "text/javascript; charset=utf-8"],
};
const MAX_BODY = 1024;

const HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  // Not "no-referrer": with it a browser may send `Origin: null` with the page's own POST.
  "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store",
};

/** What the page asks for each screen: `focus` is where the crop is, or where it starts if it moves to `end`. */
export interface ScreenRequest {
  focus: number;
  move: boolean;
  end: number;
  zoom: number;
}

/** What the page asks for: only numbers and yes or no, never a path. */
export type EditorRequest = Record<Screen, ScreenRequest> & {
  videos: boolean;
  replace: boolean;
};

/** What every open page shows. */
export interface EditorState {
  busy: boolean;
  /** What is being made, such as "frame 3 of 120". */
  doing: string;
  /** How the last generation ended. */
  message: string;
}

export interface EditorApp {
  /** What the page needs once, as JSON. */
  session: unknown;
  images: Buffer[];
  /** What the page works the limits of the zoom out with, as it moves the frames. */
  edges: Buffer;
  state(): EditorState;
  generate(request: EditorRequest): Promise<{ status: number; body: unknown }>;
  /** Called with the number of pages open each time it changes. */
  pages(open: number): void;
}

export interface EditorServer {
  url: string;
  /** Leads to `url` once: for the command that opens the browser, which other users of this computer can see. */
  openingUrl: string;
  /** Sends the state to every open page. */
  update(): void;
  close(): Promise<void>;
}

class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Refused(413, "Too much data.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** An object with exactly these keys, or null. */
function exactly(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const given = Object.keys(value);
  return given.length === keys.length && keys.every((key) => given.includes(key)) ? (value as Record<string, unknown>) : null;
}

function parseRequest(text: string): EditorRequest {
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // null is refused below
  }
  const request = exactly(json, [...SCREENS, "videos", "replace"]);
  const within = (value: unknown, most: number) => typeof value === "number" && value >= 0 && value <= most;
  const valid =
    request &&
    typeof request.videos === "boolean" &&
    typeof request.replace === "boolean" &&
    SCREENS.every((screen) => {
      const crop = exactly(request[screen], ["focus", "move", "end", "zoom"]);
      return crop && within(crop.focus, 100) && typeof crop.move === "boolean" && within(crop.end, 100) && within(crop.zoom, MAX_ZOOM);
    });
  if (!valid) throw new Refused(400, "That request is not valid.");
  return request as unknown as EditorRequest;
}

/** Serves the page on this computer only, at an address nobody else can guess. */
export async function startEditorServer(app: EditorApp): Promise<EditorServer> {
  const files = new Map<string, [body: Buffer, type: string]>();
  for (const [path, [file, type]] of Object.entries(FILES)) files.set(path, [await readFile(new URL(file, PAGE)), type]);
  const secret = () => randomBytes(24).toString("base64url");
  const root = `/${secret()}/`;
  const opening = `/${secret()}`;
  let opened = false;
  const pages = new Set<ServerResponse>();
  let host = "";
  const stateEvent = () => `event: state\ndata: ${JSON.stringify(app.state())}\n\n`;

  const answer = (response: ServerResponse, status: number, type: string, body: string | Buffer) => {
    response.writeHead(status, { ...HEADERS, "Content-Type": type }).end(body);
  };
  const json = (response: ServerResponse, status: number, body: unknown) =>
    answer(response, status, "application/json", JSON.stringify(body));

  function listen(response: ServerResponse) {
    response.writeHead(200, { ...HEADERS, "Content-Type": "text/event-stream" });
    response.write(`retry: 1000\n\n${stateEvent()}`);
    pages.add(response);
    app.pages(pages.size);
    response.on("close", () => {
      pages.delete(response);
      app.pages(pages.size);
    });
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { origin } = request.headers;
    // Any other name could be a website that points its own domain at this computer.
    if (request.headers.host !== host || (origin !== undefined && origin !== `http://${host}`)) throw new Refused(403, "Not allowed.");
    const url = request.url ?? "";
    if (url === opening && !opened && request.method === "GET") {
      opened = true;
      response.writeHead(302, { ...HEADERS, Location: root }).end();
      return;
    }
    if (!url.startsWith(root)) throw new Refused(404, "Not found.");
    const path = url.slice(root.length);

    if (path === "generate") {
      if (request.method !== "POST") throw new Refused(405, "Use POST.");
      if (!/^application\/json\s*(?:;|$)/i.test(request.headers["content-type"] ?? "")) throw new Refused(415, "Send JSON.");
      const { status, body } = await app.generate(parseRequest(await readBody(request)));
      return json(response, status, body);
    }
    const file = files.get(path);
    const image = app.images[Number(/^frames\/(\d{1,3})\.jpg$/.exec(path)?.[1] ?? -1)];
    if (!file && !image && !["session", "edges", "events"].includes(path)) throw new Refused(404, "Not found.");
    if (request.method !== "GET") throw new Refused(405, "Use GET.");
    if (file) answer(response, 200, file[1], file[0]);
    else if (image) answer(response, 200, "image/jpeg", image);
    else if (path === "session") json(response, 200, app.session);
    else if (path === "edges") answer(response, 200, "application/octet-stream", app.edges);
    else listen(response);
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const { status, message } = error instanceof Refused ? error : new Refused(500, "Something went wrong.");
      if (response.headersSent) return response.destroy();
      if (status === 413) response.setHeader("Connection", "close"); // the rest is not read
      json(response, status, { error: message });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url: `http://${host}${root}`,
    openingUrl: `http://${host}${opening}`,
    update() {
      for (const page of pages) page.write(stateEvent());
    },
    async close() {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      for (const page of pages) page.end("event: end\ndata: {}\n\n");
      // What is left after a moment (a stuck page, an idle connection) is cut.
      const cut = setTimeout(() => server.closeAllConnections(), 200);
      server.closeIdleConnections();
      await closed;
      clearTimeout(cut);
    },
  };
}
