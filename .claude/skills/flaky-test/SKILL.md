---
name: flaky-test
description: Investigate a flaky test in element-web (Playwright e2e or vitest unit) — reproduce it with 40 runs, decide whether the test or the app is at fault, then fix it. Use when the user says a test is flaky/intermittent or links a flaky CI failure.
---

# Flaky test investigation

Work through the steps in order. Do not fix anything before step 2 has a verdict.

## 0. Gather

- Get the test file and test name. If the user has a CI run, flaky issue or trace, read it first: the
  CI error says what to look for when reproducing, and which browser/project it failed on.
    - Flaky issue: `gh issue view <n> --comments`. The error is usually in the body, and the comments
      link later failures.
    - CI run: `gh run view <id> --job <job id> --log-failed | grep -E "FAIL|Error:|mismatched"`. The
      full log is very long.
- Read the test and the code it renders before running anything. Write down what the failing
  assertion waits for, and what is still loading at that point.

## 1. Reproduce: 40 runs

### Pre-flight (e2e only)

- Run these checks, and the run loops, outside the sandbox. Inside Claude Code's macOS sandbox `lsof`
  and `pgrep` only see processes the same command started, so an empty result proves nothing, and
  playwright would silently reuse another checkout's server on 8080. Cross-check, also outside the
  sandbox, with `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/config.json`: `000`
  then means nothing is listening.
- `lsof -ti:8080`. If something listens, check whose it is
  (`lsof -a -d cwd -p "$(lsof -ti:8080 | paste -sd, -)"`). Ask before killing; it may be the user's dev
  server or another checkout.
- `pgrep -fl "Chrome for Testing"` and `pgrep -fl "cli.js test"`: no leftover browser, no other
  playwright run in flight.
- One run at a time, and no source edits while a run is in flight.

### Build once

The commands below call playwright and vitest directly, which skips the build that the nx targets
run first. Once per checkout, and again after pulling, run from the repo root:

```sh
pnpm nx run-many -t build:playwright   # e2e
pnpm nx run-many -t test:unit:prepare  # unit
```

### Commands

- `-g` (playwright) and `-t` (vitest) take a regex, not a literal name. Use a part of the name that
  has none of `( ) [ ] { } ? . * + | ^ $ \`.

- **e2e**, from `apps/web`:

    ```sh
    pnpm exec playwright test playwright/e2e/<spec>.spec.ts --project=Chrome -g "<test name>" \
        --repeat-each=40 --ignore-snapshots --trace=retain-on-failure
    ```

    Do not write `pnpm test:playwright -- …`: the script already ends in `--`, so playwright gets
    `test -- <spec> --project=…` and ignores the options after the `--`. The run is then not limited
    to your project or test. `pnpm test:playwright <spec> …` (AGENTS.md) works; it goes through nx
    first, which hides playwright's output unless the run fails. Check the output says "Running 40
    tests".

- **e2e `@screenshot` flake**: wrap the same command in `pnpm exec playwright-screenshots …` and drop
  `--ignore-snapshots`. This runs the browser in Linux Docker against the `-linux` baselines, the only
  way to see a pixel flake locally. Never pass `--update-snapshots`.

- **unit** (vitest), from the repo root. The path is relative to the root (`apps/web/src/…`); CI
  prints it relative to the workspace (`src/…`):

    ```sh
    log=$(mktemp -d); fail=0
    for i in $(seq 40); do
        pnpm vitest run <path> -t "<test name>" >"$log/$i.log" 2>&1 || { fail=$((fail+1)); echo "run $i failed"; }
    done
    echo "$fail/40 failed, logs in $log"
    ```

    Variants of the `vitest run` line, same loop:
    - `*.test.browser.tsx`: add `--project 'element-web (browser)'`.
    - Screenshot flake in a `*.test.browser.tsx`: its screenshot tests are skipped unless `CI` or the
      Docker browser is set. Run the loop from `apps/web`, with the path still relative to the root:
      `pnpm exec playwright-screenshots pnpm -w exec vitest run --project 'element-web (browser)' <path> -t "<test name>"`.
      Never pass `--update`.
    - `packages/shared-components`: run the loop from that directory with
      `pnpm exec vitest run --project unit <path> -t "<test name>"`.

    Before trusting the count, read `$log/1.log`: it must show the named test as run (1 passed or
    1 failed). `-t` matches part of the name, so check that no other test ran with it. All tests skipped means `-t` matched nothing; "No test files found" or a compile error
    means a wrong path or project. Both make the count meaningless. Then read the log of each failed
    run.

### Count only real failures

Read `apps/web/playwright/test-results/<test-dir>/error-context.md` (e2e) or the run's log (unit) for
each failure. Count it only when the error and the failing step match the CI failure from step 0.
Discard:

- `failed to bind host port … address already in use`: the homeserver container never started.
- Every test timing out at about 31s: a stale or wrong server on port 8080.
- Missing `*-darwin.png`: a screenshot test run without the Docker wrapper.
- A timeout at a different step than CI (login, room creation, …) while throttling is on: the
  throttling caused it, not the flake.

Record the failure rate (n/40). It is the baseline for step 3.

e2e: a baseline from the dev server must be confirmed on the production build (next section). Run
it there about 3 divided by the failure rate times, and at least 40 (2/40 on the dev server means 60
runs). If it fails with the same error, use that rate as the baseline. If it does not, the dev-server
failure is not confirmed as the CI flake: do not fix against it, and continue with "If 0/40" on the
production build.

### Production build (e2e)

The local dev server is a development build with React StrictMode, which runs effects twice. CI
serves a production build from `./webapp`. To get closer to CI, with port 8080 free, from `apps/web`:

```sh
CI_PACKAGE=true pnpm run build   # again after every change to app source
CI=1 pnpm exec playwright test playwright/e2e/<spec>.spec.ts --project=Chrome -g "<test name>" \
    --repeat-each=40 --ignore-snapshots --trace=retain-on-failure \
    --retries=0 --max-failures=0 --reporter=line
```

`CI=1` makes playwright serve `./webapp`. It also turns on retries and a failure cap, which
`--retries=0 --max-failures=0` turn off again so that every failure is counted, and it makes a
leftover `test.only` fail the run. The build copies `apps/web/config.json` into `./webapp`, and
playwright waits for it before starting; if there is none, copy `element.io/develop/config.json` to
`apps/web/config.json` before building, as CI does.

`CI_PACKAGE=true` turns off minification, as in CI's build. One difference remains: CI builds
against the `develop` branch of matrix-js-sdk, a local build uses the version installed or linked in
this checkout.

### If 0/40: make the environment more like CI

0/40 does not rule out a flake: one that fails 2% of the time passes 40 runs in a row almost half the
time. Add one thing at a time, and rerun 40 after each:

1. e2e: run against the production build (previous section), if not done yet.
2. Use the browser/project CI failed on (Firefox, WebKit, Dendrite, …) and run the whole spec file
   rather than the one test, to catch ordering and leaked state.
3. e2e: run the browser in Docker via `playwright-screenshots`, which is slower than the host browser.
   Only the Chrome, Dendrite and Pinecone projects connect to it; Firefox and WebKit still run on
   the host. Do not load the host CPU (no `yes` loops or similar): it slows the user's machine.

4. Slow the app, temporarily in the test (Chromium only):

    ```ts
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 300,
        downloadThroughput: 200_000,
        uploadThroughput: 200_000,
    });
    ```

    Before reporting a 0/40 with throttling, check it applied: the test must take clearly longer
    than without it.

    Or delay only the suspected request with `page.route(url, async (route) => { await new Promise((r) => setTimeout(r, 2000)); await route.continue(); })`.

5. Unit tests: `--sequence.shuffle`, run the whole file and its neighbouring files together, and
   review fake timers and promises that are not awaited. Then delay the suspected mock, temporarily:
   `await new Promise((r) => setTimeout(r, 50));` at the top of the mocked async function. If the
   test uses `vi.useFakeTimers()`, this `setTimeout` never fires and every run times out, which is
   not a reproduction. Keep the real one at the top of the test file, before fake timers are
   installed (`const realSetTimeout = setTimeout;`), and use it for the delay.
6. Still 0/40: say so plainly. Continue from the CI trace alone, and mark any fix as unverified.

## 2. Analyse: test or app?

- Open the trace (`pnpm exec playwright show-trace <trace.zip>`) or `error-context.md`, and write down
  the order of events in a failing run next to the order in a passing run.
- **Signs the test is wrong:**
    - asserts without waiting: `waitForTimeout`, one-shot `isVisible()` / `count()` / `textContent()`
      instead of a web-first `expect(locator)` assertion;
    - acts before a remote echo or sync has arrived;
    - locator matches more than one element, or a wrapper instead of the element itself;
    - depends on state left by another test;
    - waits for an element that renders before its async content (icon, text, count), then takes a
      snapshot or asserts on that content;
    - screenshot taken during a transition or before content has loaded.
- **Signs the app is wrong:** a real user doing the same steps at the same speed would hit it.
    - an update is lost, or two async paths race and the wrong one wins;
    - stale state after a re-render, or a listener registered too late;
    - the final state is wrong and stays wrong however long you wait.
- Deciding check: would waiting longer make it pass? Yes: usually the test. The final state stays
  wrong: the app.
- Confirm the cause when the rate is low: delay the suspected step (a mock in a unit test, a request
  in e2e, see step 1). If the test then fails on every run with the same error as CI, the cause is
  confirmed. A plain test timeout does not confirm it. Keep the delay for step 3.
- e2e: a failure reproduced only on the dev server is not evidence of an app bug in CI. Reproduce it
  on the production build (step 1, "Production build") before calling it one.
- Tell the user the verdict and the evidence before fixing.

## 3. Fix and prove

- **Test bug:** fix the wait or locator in the test only. No `waitForTimeout`, no raised timeouts, no
  added `retries`, no regenerated baselines to get green.
- **App bug:** fix the root cause in the app and add a unit test that covers the race. Leave the e2e
  test as it is.
- If a delay or throttling made the test fail on every run, rerun with it still in place: the fixed
  test must pass. This is the strongest proof for a low-rate flake.
- Remove all delays, throttling and debugging code, and check `git diff` shows only the fix.
- Rerun the command that gave the baseline. Scale the number of runs to the baseline: about 3 divided
  by the failure rate, and at least 40 (1/40 before means 120 runs, 10/40 means 40). A long loop can
  run in the background. It must be 0 failures. Report the before and after rates.
- If the baseline came from the production build and the fix touched app source, run
  `pnpm run build` again first: `CI=1` serves the prebuilt `./webapp`, not your edit.
- `pnpm lint:js:fix` and `pnpm lint:fmt:fix`. Leave changes uncommitted; do not open a PR.
