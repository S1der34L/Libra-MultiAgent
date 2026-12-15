import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { delimiter, dirname, join, resolve } from "node:path";
import type { TestContext } from "node:test";

export const upstream = resolve(import.meta.dirname, "../vendor/codex-plugin-antigravity");
export const cli = resolve(import.meta.dirname, "../packages/cli/index.ts");

export function workspace(t: TestContext) {
  const base = resolve(import.meta.dirname, "../.libra");
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, "test-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

// Keep real user settings and CLI binaries out of the offline tests.
export function fakeEnvironment(dir: string): NodeJS.ProcessEnv {
  const win = process.platform === "win32";
  writeFileSync(join(dir, win ? "codex.cmd" : "codex"),
    win ? '@"' + process.execPath + '" "%FAKE_CODEX%" %*\r\n' :
      '#!/bin/sh\nexec "' + process.execPath + '" "$FAKE_CODEX" "$@"\n', { mode: 0o700 });
  return {
    HOME: dir, USERPROFILE: dir, TMPDIR: dir, TEMP: dir, TMP: dir, CODEX_HOME: dir, CODEX_COMPANION_DATA: dir,
    LIBRA_HOME: dir,
    SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT,
    PATH: [dir, ...(win ? [dirname(process.env.ComSpec!)] : [])].join(delimiter), FAKE_LOG: join(dir, "rpc.log"),
    FAKE_CODEX: join(upstream, "tests/fake-codex.mjs"),
    CODEX_COMPANION_RPC_TIMEOUT_MS: "3000", CODEX_COMPANION_IDLE_TIMEOUT_MS: "3000",
  };
}
