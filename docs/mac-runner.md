# macOS runner

The macOS ARM64 jobs of CI (`unit` and `cli e2e`, advisory on pull requests and on `main`, required in release verification) run on the maintainer's Mac. GitHub's hosted macOS ARM64 runners were often never assigned ("The job was not acquired by Runner of type hosted even after multiple attempts").

## What protects the Mac

- **No fork pull requests:** the advisory macOS jobs run only for pushes and for pull requests from branches of this repository. The required matrix adds macOS only in release verification.
- **Approval for outside contributors:** every workflow from an outside contributor waits for the maintainer's approval (repository setting `fork-pr-contributor-approval`: `all_external_contributors`). This matters because a fork's pull request could otherwise edit the workflow itself.
- **Nothing kept between jobs:** a job-completed hook deletes the whole work folder, plus the npm and pnpm caches that the runner redirects into its own folder. Checkouts, `node_modules`, generated frames and tool downloads do not survive a job.

The runner runs as the maintainer's macOS user, so while a job runs it can read what that user can read. Only trusted code (this repository's own branches) reaches it.

## Setup

The runner lives outside the repository, in `~/actions-runner/scrollframe`. It is registered with the label `scrollframe-mac`.

1. Download the macOS ARM64 runner from the [actions/runner releases](https://github.com/actions/runner/releases). Check its SHA-256 against the one in the release notes, then unpack it into `~/actions-runner/scrollframe`.
2. Save the cleanup hook as `cleanup.sh` in that folder and make it executable:

   ```bash
   #!/bin/bash
   set -u
   RUNNER_DIR="$(cd "$(dirname "$0")" && pwd)"
   WORK="$RUNNER_DIR/_work"
   [ -d "$WORK" ] && find "$WORK" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null
   rm -rf "$RUNNER_DIR/_cache" 2>/dev/null
   mkdir -p "$RUNNER_DIR/_diag"
   echo "$(date -u +%FT%TZ) cleanup: _work has $(find "$WORK" -mindepth 1 2>/dev/null | wc -l | tr -d ' ') entries left" >> "$RUNNER_DIR/_diag/cleanup.log"
   exit 0
   ```

3. Register the runner and install it as a launchd service:

   ```bash
   TOKEN=$(gh api -X POST repos/JavierCornejoLeal/scrollframe/actions/runners/registration-token --jq .token)
   ./config.sh --unattended --replace --url https://github.com/JavierCornejoLeal/scrollframe --token "$TOKEN" \
     --name javier-mac-scrollframe --labels scrollframe-mac --work _work
   ./svc.sh install
   ```

4. Set the hook and the cache folders in the service's environment. The service file is `~/Library/LaunchAgents/actions.runner.JavierCornejoLeal-scrollframe.javier-mac-scrollframe.plist`; add these under `EnvironmentVariables`, for example with `/usr/libexec/PlistBuddy`:

   | Variable | Value |
   | --- | --- |
   | `ACTIONS_RUNNER_HOOK_JOB_COMPLETED` | `~/actions-runner/scrollframe/cleanup.sh` (absolute path) |
   | `npm_config_cache` | `~/actions-runner/scrollframe/_cache/npm` |
   | `npm_config_store_dir` | `~/actions-runner/scrollframe/_cache/pnpm-store` |
   | `PNPM_HOME` | `~/actions-runner/scrollframe/_cache/pnpm-home` |

5. Start the service and check that the runner is online:

   ```bash
   ./svc.sh start
   gh api repos/JavierCornejoLeal/scrollframe/actions/runners --jq '.runners[] | "\(.name) \(.status)"'
   ```

## Operating it

- **Mac offline or asleep:** the macOS jobs stay queued. On pull requests and on `main` that blocks nothing, and the `macOS advisory report` job says that no runner picked them up. A release waits until the Mac is back.
- **Cleanup log:** `~/actions-runner/scrollframe/_diag/cleanup.log` gets one line per job.
- **Stop:** `./svc.sh stop`.
- **Remove:** `./svc.sh uninstall`, then `./config.sh remove --token <removal token>`.
