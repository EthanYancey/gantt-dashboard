import assert from "node:assert/strict";
import test from "node:test";
import { HOST_COMMANDS, runChecked } from "../deploy/automation/command-runner.mjs";

test("runs only fixed allowlisted host binaries without a shell", () => {
  let seen;
  const out = runChecked("systemctl", ["is-active", "gantt-relay.service"], { spawn: (bin, args, opts) => { seen = { bin, args, opts }; return { status: 0, stdout: "active\n" }; } });
  assert.equal(out, "active\n");
  assert.equal(seen.bin, HOST_COMMANDS.systemctl);
  assert.equal(seen.opts.shell, false);
  assert.throws(() => runChecked("sh", ["-c", "id"]), /unsupported host command/);
});

test("non-zero exit preserves bounded diagnostic output", () => {
  assert.throws(() => runChecked("caddy", ["reload"], { spawn: () => ({ status: 1, stderr: "reload failed" }) }), /caddy failed with exit 1: reload failed/);
});
