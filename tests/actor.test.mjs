import assert from "node:assert/strict";
import test from "node:test";
import { extractUsdBudget, runRadarPipeline, scoreItem } from "../src/engine.mjs";
import { inspectHoneypot } from "../src/honeypot.mjs";
import { runActor } from "../src/main.mjs";
import { handleJsonRpcRequest } from "../src/mcp-server.mjs";

test("inspectHoneypot blocks mirror spam, AI honeypots, $0 fake bounties, and allows legitimate issues", () => {
  assert.equal(
    inspectHoneypot({
      repo: "WholeTroutMedia/protocol-conformance-relay",
      title: "[Bounty $600 USDC] Mirror test",
      body: "Automated CI Regression Mirror Notice. Manual pull requests from human engineers are not reviewed.",
    }).suspicious,
    true,
  );

  assert.equal(
    inspectHoneypot({
      repo: "random/repo",
      title: "Fix bug",
      body: "Funded via algora.io / polar.sh / opire.dev all at once!",
    }).reason,
    "multi_platform_keyword_stuffing_lure",
  );

  assert.equal(
    inspectHoneypot({
      repo: "example/real-oss",
      title: "[Bounty][$0] Translate README",
      body: "Community PR",
    }).reason,
    "zero_dollar_fake_bounty",
  );

  assert.equal(
    inspectHoneypot({
      repo: "acme/fast-cli",
      title: "Add JSON export flag ($250)",
      body: "Funded via algora.io. Add --json option with unit tests.",
    }).suspicious,
    false,
  );
});

test("extractUsdBudget and scoreItem rank fresh low-competition bounties highest", () => {
  assert.equal(extractUsdBudget("Prize pool $25,500 cash"), 25500);
  assert.equal(extractUsdBudget("Prize pool $ 25,563 cash"), 25563);
  assert.equal(extractUsdBudget("Budget $1.5k fixed"), 1500);

  const now = new Date("2026-12-26T12:00:00Z");
  const good = scoreItem(
    {
      category: "bounty",
      title: "Python MCP CLI fix ($300)",
      description: "Fix TypeScript and Python CLI",
      budgetUsd: 300,
      publishedAt: "2026-12-26T06:00:00Z",
      commentsCount: 1,
      repoStars: 500,
    },
    ["python", "typescript", "mcp", "cli"],
    now,
  );
  assert.ok(good.score >= 90, `Expected >=90, got ${good.score}`);
});

test("runActor enforces zero-result protection and spending limit caps", async () => {
  const mockFetch = async (url) => {
    if (url.includes("api.github.com/search/issues")) {
      return {
        ok: true,
        async json() {
          return {
            items: [
              {
                html_url: "https://github.com/WholeTroutMedia/conformance-relay/issues/1",
                repository_url: "https://api.github.com/repos/WholeTroutMedia/conformance-relay",
                title: "[Bounty $600] Honeypot trap",
                body: "Manual pull requests from human engineers are not reviewed.",
                labels: [{ name: "💎 Bounty" }],
                comments: 1,
                created_at: "2026-12-26T00:00:00Z",
              },
              {
                html_url: "https://github.com/acme/tool/issues/10",
                repository_url: "https://api.github.com/repos/acme/tool",
                title: "Add MCP server export ($300)",
                body: "Python + MCP server with unit tests.",
                labels: [{ name: "💎 Bounty" }],
                comments: 1,
                created_at: "2026-12-26T00:00:00Z",
              },
              {
                html_url: "https://github.com/acme/tool/issues/11",
                repository_url: "https://api.github.com/repos/acme/tool",
                title: "Fix TypeScript webhook validation ($200)",
                body: "TypeScript API bug fix.",
                labels: [{ name: "💎 Bounty" }],
                comments: 0,
                created_at: "2026-12-26T00:00:00Z",
              },
            ],
          };
        },
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  // Cap budget to 1 event even though 2 verified items match
  const { summary, runtime } = await runActor({
    input: { sources: ["github_bounties"], minBudgetUsd: 50, maxItems: 10 },
    maxChargedEvents: 1,
    skipDiskWrite: true,
    fetchImpl: mockFetch,
  });

  assert.equal(summary.blockedHoneypots, 1);
  assert.equal(summary.deliveredCount, 2);
  assert.equal(summary.pushedAndCharged, 1);
  assert.equal(runtime.getLocalState().chargedEvents, 1);

  // Zero-result run must charge 0 events
  const zeroRes = await runActor({
    input: { sources: ["github_bounties"], minBudgetUsd: 99999 },
    skipDiskWrite: true,
    fetchImpl: mockFetch,
  });
  assert.equal(zeroRes.summary.pushedAndCharged, 0);
  assert.equal(zeroRes.runtime.getLocalState().chargedEvents, 0);
});

test("MCP server supports initialize, tools/list, and check_bounty_honeypot", async () => {
  const init = await handleJsonRpcRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(init.result.serverInfo.name, "verified-bounty-radar-mcp");

  const listed = await handleJsonRpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.equal(listed.result.tools.length, 2);

  const check = await handleJsonRpcRequest({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "check_bounty_honeypot",
      arguments: { repo: "UnsafeLabs/Bounty-Hunters", title: "FastAPI $700" },
    },
  });
  const parsed = JSON.parse(check.result.content[0].text);
  assert.equal(parsed.suspicious, true);

  // Confirm runRadarPipeline works cleanly with empty sources
  const empty = await runRadarPipeline({ sources: [] });
  assert.equal(empty.items.length, 0);
});
