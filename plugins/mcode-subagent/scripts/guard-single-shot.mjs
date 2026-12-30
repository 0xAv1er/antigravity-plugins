#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT_NAME = "mcode-run.mjs";
const INVOCATION_RE =
  /(?:^|[;&|(\n])\s*(?:[A-Z_][A-Z0-9_]*=\S*\s+)*(?:node|\S+\/node)\s+[^;&|\n]*\bmcode-run\.mjs\b([^;&|\n]*)/i;

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve("");
      return;
    }
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", () => resolve(""));
  });
}

function isGuardedCall(commandLine) {
  if (typeof commandLine !== "string" || !commandLine.includes(SCRIPT_NAME)) {
    return false;
  }
  const match = INVOCATION_RE.exec(commandLine);
  if (!match) {
    return false;
  }
  const argsStr = (match[1] || "").trim();
  if (/^(?:doctor|-h|--help)\b/i.test(argsStr) || /(?:^|\s)(?:-h|--help)(?:\s|$)/.test(argsStr)) {
    return false;
  }
  return true;
}

function respond(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

async function main() {
  const raw = await readStdin();
  if (!raw.trim()) {
    respond({});
    return;
  }

  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    respond({});
    return;
  }

  const toolName = input?.toolCall?.name;
  const commandLine = input?.toolCall?.args?.CommandLine;
  const conversationId = input?.conversationId;

  if (toolName !== "run_command" || !conversationId || !isGuardedCall(commandLine)) {
    respond({});
    return;
  }

  const baseDir =
    process.env.PLUGIN_DATA || path.join(os.tmpdir(), "antigravity-mcode-subagent");
  const lockDir = path.join(baseDir, "single-shot-locks");
  fs.mkdirSync(lockDir, { recursive: true });

  const safeId = String(conversationId).replace(/[^a-zA-Z0-9._-]/g, "_");
  const lockFile = path.join(lockDir, `${safeId}.lock`);

  try {
    fs.writeFileSync(
      lockFile,
      JSON.stringify({ conversationId, commandLine: commandLine.slice(0, 500), createdAt: new Date().toISOString() }),
      { flag: "wx" },
    );
    respond({ decision: "allow" });
  } catch (err) {
    if (err && err.code === "EEXIST") {
      respond({
        decision: "deny",
        reason:
          "Blocked duplicate mcode-run.mjs call: this conversation already launched an mcode task. Do not retry, poll, or fabricate output. Output a brief non-empty status line and end your turn to wait for the completion notification.",
      });
      return;
    }
    respond({});
  }
}

main().catch(() => {
  respond({});
});
