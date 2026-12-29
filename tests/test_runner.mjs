import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildMcodeArgs,
  parseCliArgs,
  parseMcodeJsonOutput,
  resolveMcodeBinary,
} from "../scripts/mcode-run.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(__dirname, "../scripts/mcode-run.mjs");
const GUARD_PATH = path.resolve(__dirname, "../scripts/guard-single-shot.mjs");

test("parseCliArgs parses exec flags and repeatable files", () => {
  const opts = parseCliArgs([
    "exec",
    "--cwd",
    "/tmp",
    "--model",
    "minimax/DeepSeek-Flash",
    "--effort",
    "high",
    "--permission",
    "full",
    "--session",
    "mvs_123",
    "--file",
    "a.ts",
    "--file",
    "b.ts",
    "--timeout-sec",
    "180",
  ]);
  assert.equal(opts.command, "exec");
  assert.equal(opts.model, "minimax/DeepSeek-Flash");
  assert.equal(opts.effort, "high");
  assert.equal(opts.permission, "full");
  assert.equal(opts.session, "mvs_123");
  assert.deepEqual(opts.files, ["a.ts", "b.ts"]);
  assert.equal(opts.timeoutSec, 180);
});

test("buildMcodeArgs constructs exec and review command lines", () => {
  const execArgs = buildMcodeArgs({
    command: "exec",
    cwd: "/tmp",
    model: "minimax/MiniMax-M4",
    effort: "medium",
    permission: "off",
    session: "mvs_abc",
  });
  assert.ok(execArgs.includes("--input"));
  assert.ok(execArgs.includes("-"));
  assert.ok(execArgs.includes("--model"));
  assert.ok(execArgs.includes("minimax/MiniMax-M4"));
  assert.ok(execArgs.includes("--effort"));
  assert.ok(execArgs.includes("medium"));
  assert.ok(execArgs.includes("--permission"));
  assert.ok(execArgs.includes("off"));
  assert.ok(execArgs.includes("--session"));
  assert.ok(execArgs.includes("mvs_abc"));
  assert.ok(execArgs.includes("--output-format"));
  assert.ok(execArgs.includes("json"));

  const reviewArgs = buildMcodeArgs({
    command: "review",
    cwd: "/tmp",
    model: "minimax/DeepSeek-Flash",
    effort: "high",
  });
  assert.equal(reviewArgs[0], "exec");
  assert.equal(reviewArgs[1], "review");
  assert.ok(!reviewArgs.includes("--input"));
});

test("parseMcodeJsonOutput extracts sessionId, model, usage, and output", () => {
  const raw = JSON.stringify({
    schemaVersion: 1,
    type: "exec.result",
    runId: "exec_1",
    sessionId: "mvs_xyz",
    status: "succeeded",
    output: "All tests passed.",
    model: { providerId: "minimax", modelId: "DeepSeek-Flash" },
    usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 50, totalTokens: 170 },
    durationMs: 1234,
  });
  const parsed = parseMcodeJsonOutput(raw);
  assert.equal(parsed.status, "succeeded");
  assert.equal(parsed.sessionId, "mvs_xyz");
  assert.equal(parsed.model, "minimax/DeepSeek-Flash");
  assert.equal(parsed.durationMs, 1234);
  assert.equal(parsed.output, "All tests passed.");
});

test("end-to-end execution with fake mcode binary via stdin", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcode-subagent-test-"));
  const fakeBin = path.join(tmpDir, "fake-mcode.mjs");
  fs.writeFileSync(
    fakeBin,
    `#!/usr/bin/env node
import fs from "node:fs";
if (process.argv.includes("--version")) {
  console.log("0.9.0-fake");
  process.exit(0);
}
const input = fs.readFileSync(0, "utf8").trim();
console.log(JSON.stringify({
  type: "exec.result",
  sessionId: "mvs_fake_999",
  status: "succeeded",
  output: "ECHO:" + input,
  model: { providerId: "minimax", modelId: "DeepSeek-Flash" },
  durationMs: 42
}));
`,
    { mode: 0o755 },
  );

  assert.equal(resolveMcodeBinary({ MCODE_BIN: fakeBin }), fakeBin);

  const docRes = spawnSync(process.execPath, [SCRIPT_PATH, "doctor"], {
    env: { ...process.env, MCODE_BIN: fakeBin },
    encoding: "utf8",
  });
  assert.equal(docRes.status, 0);
  const docJson = JSON.parse(docRes.stdout);
  assert.equal(docJson.available, true);
  assert.equal(docJson.version, "0.9.0-fake");

  const execRes = spawnSync(
    process.execPath,
    [SCRIPT_PATH, "exec", "--cwd", tmpDir, "--model", "minimax/DeepSeek-Flash", "--effort", "high"],
    {
      env: { ...process.env, MCODE_BIN: fakeBin, MCODE_LOG_DIR: path.join(tmpDir, "logs") },
      input: "Line 1 'single' \"double\" $HOME\nLine 2",
      encoding: "utf8",
    },
  );
  assert.equal(execRes.status, 0, execRes.stderr);
  assert.match(execRes.stdout, /status: succeeded/);
  assert.match(execRes.stdout, /session_id: mvs_fake_999/);
  assert.match(execRes.stdout, /ECHO:Line 1 'single' "double" \$HOME/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("guard-single-shot allows one exec/review per conversationId and blocks duplicates", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcode-guard-test-"));
  const runGuard = (conversationId, commandLine, toolName = "run_command") => {
    const res = spawnSync(process.execPath, [GUARD_PATH], {
      env: { ...process.env, PLUGIN_DATA: dataDir },
      input: JSON.stringify({
        conversationId,
        toolCall: { name: toolName, args: { CommandLine: commandLine } },
      }),
      encoding: "utf8",
    });
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };

  // Unrelated commands and reading the script are ignored.
  assert.deepEqual(runGuard("conv-1", "echo hello"), {});
  assert.deepEqual(runGuard("conv-1", "cat ~/.gemini/config/plugins/mcode-subagent/scripts/mcode-run.mjs"), {});

  // First exec in conv-1 is allowed.
  assert.equal(
    runGuard("conv-1", "node ~/.gemini/config/plugins/mcode-subagent/scripts/mcode-run.mjs exec --cwd /tmp").decision,
    "allow",
  );

  // Second exec or review in conv-1 is denied.
  const denyExec = runGuard("conv-1", "node ~/.gemini/config/plugins/mcode-subagent/scripts/mcode-run.mjs exec --cwd /tmp");
  assert.equal(denyExec.decision, "deny");
  assert.match(denyExec.reason, /already launched/i);

  const denyReview = runGuard("conv-1", "node ~/.gemini/config/plugins/mcode-subagent/scripts/mcode-run.mjs review");
  assert.equal(denyReview.decision, "deny");

  // doctor and --help remain allowed even after exec ran.
  assert.deepEqual(runGuard("conv-1", "node ~/.gemini/config/plugins/mcode-subagent/scripts/mcode-run.mjs doctor"), {});
  assert.deepEqual(runGuard("conv-1", "node ~/.gemini/config/plugins/mcode-subagent/scripts/mcode-run.mjs --help"), {});

  // A different conversationId gets its own single shot.
  assert.equal(
    runGuard("conv-2", "node ~/.gemini/config/plugins/mcode-subagent/scripts/mcode-run.mjs exec --cwd /tmp").decision,
    "allow",
  );

  fs.rmSync(dataDir, { recursive: true, force: true });
});
