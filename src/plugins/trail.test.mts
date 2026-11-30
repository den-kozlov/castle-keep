import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PreStartInput } from "../plugin.mts";
import { graftPlugin, guard, REASON, trailPlugin } from "./trail.mts";

const DIRS = ["packages", "lib"];

const bash = (command: string) => guard({ tool_name: "Bash", tool_input: { command } }, DIRS);

describe("guard", () => {
  // Commands the agents ran in real runs.
  it("denies a search of the source", () => {
    for (const command of [
      'grep -rn "invoice::" packages/ --include=*.rs | grep -v "^packages/core/src/billing/invoice"',
      'grep -n "Invoice" packages/core/src/store/*.rs | head -20',
      'grep -n "pub struct PaymentPlan" -A40 packages/core/src/orders/*.rs',
      "sed -n 1,20p x.rs; grep -n route packages/core/src/billing/mod.rs",
      "rg -n Ledger",
      'grep -rn "Ledger::" .',
      "git grep -n INVOICE_LINES",
      "find packages -name '*.rs' | xargs grep -l Invoice",
      "cd packages && rg Invoice core/src/billing/invoice.rs",
    ]) {
      assert.notEqual(bash(command), undefined, command);
    }
  });

  it("lets text that is not source pass", () => {
    for (const command of [
      'npm run build 2>&1 | grep -E "^(error|warning)" -A8 | head -60',
      'gh issue view 226 --comments | grep -n "line"',
      "grep -n Invoice docs/design.md GLOSSARY.md",
      "grep -rn invoice docs/",
      'git log --oneline | grep -i "invoice"',
      'trail grep "Ledger::"',
      'graft grep "Ledger::"',
      "sed -n 240,340p packages/core/src/billing/mod.rs",
    ]) {
      assert.equal(bash(command), undefined, command);
    }
  });

  it("lets a search past a trail miss run, and past the graft-era marker", () => {
    assert.equal(bash('rg -n "Invoice\\b" packages/ # trail-miss: a regex over identifiers'), undefined);
    assert.equal(bash('rg -n "Invoice\\b" packages/ # graft-miss: a regex over identifiers'), undefined);
    assert.equal(bash('rg -n Invoice packages/ #trail-miss: no space'), undefined);
  });

  it("takes the marker only as a comment", () => {
    for (const command of ["rg trail-miss packages/", "rg -n Invoice packages/ # notgraft-miss: x", "rg -n Invoice packages/ # trail-miss without colon"]) {
      assert.notEqual(bash(command), undefined, command);
    }
  });

  it("names the trail commands and the trail-miss marker in the denial", () => {
    assert.equal(bash("rg -n Ledger"), REASON);
    for (const command of ["trail grep", "trail ask", "trail skeleton", "trail callers", "# trail-miss: <why>"]) {
      assert.ok(REASON.includes(command), command);
    }
    assert.doesNotMatch(REASON, /graft/);
  });

  it("denies the Grep tool over the source and lets it read docs", () => {
    const grep = (tool_input: object) => guard({ cwd: "/repo", tool_name: "Grep", tool_input }, DIRS);
    assert.notEqual(grep({ pattern: "Invoice" }), undefined);
    assert.notEqual(grep({ pattern: "Invoice", path: "/repo/packages/core" }), undefined);
    assert.notEqual(grep({ pattern: "Invoice", path: "/repo", type: "rust" }), undefined);
    assert.equal(grep({ pattern: "Invoice", path: "/repo/docs" }), undefined);
  });

  it("ignores other tools", () => {
    assert.equal(guard({ tool_name: "Read", tool_input: { path: "packages/x.rs" } }, DIRS), undefined);
  });
});

describe("plugin", () => {
  const start = (agent: string, notices: string[] = []) =>
    ({ role: "implementer", agent, proposed: { model: "m", idleTimeout: 1, env: {} }, notice: (text: string) => notices.push(text) }) as PreStartInput;

  it("adds a PreToolUse hook that names its source directories to claude-code", async () => {
    const changes = await trailPlugin({ sourceDirs: DIRS }).preStart!(start("claude-code"));
    const hook = JSON.stringify(changes?.claudeCode);
    assert.match(hook, /PreToolUse/);
    assert.match(hook, /packages,lib/);
  });

  it("logs one warning and adds nothing for another agent", async () => {
    const notices: string[] = [];
    const plugin = trailPlugin({ sourceDirs: DIRS });
    assert.equal(await plugin.preStart!(start("other", notices)), undefined);
    assert.equal(await plugin.preStart!(start("other", notices)), undefined);
    assert.equal(notices.length, 1);
    assert.match(notices[0]!, /trail/);
  });

  it("keeps graftPlugin as the old name of trailPlugin", () => {
    assert.equal(graftPlugin, trailPlugin);
    assert.equal(graftPlugin({ sourceDirs: DIRS }).name, "trail");
  });
});
