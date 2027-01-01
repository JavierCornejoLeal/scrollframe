import type { SequenceManifest } from "@scrollframe/core";
import { frameUrl, posterUrl } from "@scrollframe/core/internal";
import type { Framework } from "./detect.js";
import { planScaffold, type ScaffoldPlan } from "./scaffold.js";
import { DEFAULT_FRAMES, DEFAULT_QUALITY, DEFAULT_WIDTHS, SCREENS, type GenerateOptions, type ScaffoldFlags, type Screen } from "./options.js";

/** One argument that reads the same in sh, zsh, cmd and PowerShell, or null when none would. */
function quote(value: string): string | null {
  if (/^[A-Za-z0-9_./:+=-]+$/.test(value) || /^\d+(?:,\d+)+$/.test(value)) return value;
  // Letters and digits of any language (some systems write accents as separate marks): no shell reads them.
  return /^[\p{L}\p{M}\p{N}_./:@+,=~ \\-]+$/u.test(value) && !value.endsWith("\\") ? `"${value}"` : null;
}

/** What was typed after the program's name, to copy it: `edit`, and `<video>` for all the rest when it cannot be quoted. */
export function typedCommand(argv: string[], editing: boolean): string {
  const quoted = argv.map((arg, index) => {
    // The optional "%" of these two, which cmd could read as a variable.
    const percentages = /^--(?:focus|zoom-out)$/.test(argv[index - 1] ?? "") || /^--(?:focus|zoom-out)=/.test(arg);
    return quote(percentages ? arg.replaceAll("%", "") : arg);
  });
  if (!quoted.includes(null)) return quoted.join(" ");
  return editing ? "edit <video>" : "<video>";
}

interface SetUp {
  framework: Framework;
  url: string;
}

/**
 * The command that runs this again, with --force because the frames now exist. With `setUp` it
 * sets the project up unattended; without, it asks in a terminal. null when it cannot be quoted.
 */
export function retryCommand(
  options: GenerateOptions,
  flags: ScaffoldFlags,
  setUp: SetUp | null,
): string | null {
  return commandFor({ ...options, force: true }, flags, setUp);
}

/** The command that does this without the editor, with --force only if it was given. null when it cannot be quoted. */
export const ordinaryCommand = (options: GenerateOptions, flags: ScaffoldFlags) => commandFor(options, flags, null);

/** `phone,tablet`, or one value when both are the same. Without the optional "%", which cmd could read as a variable. */
function perScreen<T>({ mobile, tablet }: Record<Screen, T>, text: (value: T) => string): string {
  return text(mobile) === text(tablet) ? text(mobile) : `${text(mobile)},${text(tablet)}`;
}

function commandFor(options: GenerateOptions, flags: ScaffoldFlags, setUp: SetUp | null): string | null {
  const file = (path: string) => (path.startsWith("-") ? `./${path}` : path);
  const args = [file(options.input)];
  if (options.force) args.push("--force");
  for (const screen of SCREENS) {
    const video = options[screen];
    if (video !== undefined) args.push(`--${screen}`, file(video));
  }
  if (options.focus) {
    args.push("--focus", perScreen(options.focus, (focus) => (typeof focus === "number" ? String(focus) : focus.join("-"))));
  }
  if (options.zoomOut) args.push("--zoom-out", perScreen(options.zoomOut, String));
  if (options.fourK) args.push("--4k");
  const widths = options.widths.join(",");
  const { auto } = options;
  if (auto) {
    // What was given is repeated even when it equals a fallback: it stops the video deciding.
    if (!auto.frames) args.push("--frames", String(options.frames));
    // With --widths the quality is not the video's either; it only needs repeating when it differs.
    const repeatQuality = !auto.quality && (auto.sets || options.quality !== DEFAULT_QUALITY);
    if (repeatQuality) args.push("--quality", String(options.quality));
    if (!auto.sets) args.push("--widths", widths);
  } else {
    if (options.frames !== DEFAULT_FRAMES) args.push("--frames", String(options.frames));
    if (options.quality !== DEFAULT_QUALITY) args.push("--quality", String(options.quality));
    if (widths !== DEFAULT_WIDTHS) args.push("--widths", widths);
  }
  if (options.lightSets === false) args.push("--no-light-sets");
  if (options.lossless) args.push("--lossless");
  if (options.ffmpeg) args.push("--ffmpeg", options.ffmpeg);
  if (flags.name) args.push("--name", flags.name);
  if (!flags.install) args.push("--no-install");
  if (setUp) args.push("--yes", "--framework", setUp.framework);
  else if (flags.framework) args.push("--framework", flags.framework);
  // A value that starts with "-" would be read as an option.
  if (options.out.startsWith("-")) args.push(`--out=${options.out}`);
  else args.push("-o", options.out);
  if (setUp) args.push("--base-url", setUp.url);
  else if (flags.baseUrlGiven) args.push("--base-url", options.baseUrl);

  const quoted = args.map(quote);
  return quoted.includes(null) ? null : `npx @scrollframe/cli ${quoted.join(" ")}`;
}

/** How to set up later, for a run that only generated the frames. */
function setUpLater(plan: ScaffoldPlan, options: GenerateOptions, flags: ScaffoldFlags): string {
  if (plan.project === null) return "";
  // A complete command only for a standard suggestion under --yes; anything else has to be asked.
  const suggested = flags.yes ? planScaffold(plan.project, options, flags) : null;
  const complete =
    suggested?.framework && suggested.url && !suggested.doubts?.length
      ? { framework: suggested.framework, url: suggested.url }
      : null;
  const command = retryCommand(plan.generate, flags, complete);
  if (!command) return "To set it up, run the same command again in a terminal, without --yes and with --force.\n";
  const how = complete ? "check that these values are right, then run" : "run this in a terminal, where it asks";
  return `To set it up, ${how}:\n  ${command}\n`;
}

/** The last words of a run that only generated the frames, or the frames and more; `options` are the ones it was given. */
export function closeFramesOnly(plan: ScaffoldPlan, options: GenerateOptions, flags: ScaffoldFlags, made = "the frames"): string {
  let why = `only ${made} were generated.`;
  if (plan.project === null) why = `the project could not be read. Only ${made} were generated.`;
  else if (flags.yes) why = "--yes alone only generates the frames.";
  return `${setUpLater(plan, options, flags)}Not set up: ${why}\n`;
}

/** The URLs that show whether the frames are served: what the engine really requests. */
export function checkDelivery(manifest: SequenceManifest): string {
  const largest = manifest.sets[manifest.sets.length - 1]!;
  return (
    "Set-up written. Delivery was not checked: with your site running, open " +
    `${posterUrl(manifest, largest)} and ${frameUrl(manifest, largest, 0)}, both must show an image.`
  );
}
