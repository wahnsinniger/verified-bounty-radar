import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { runRadarPipeline } from "./engine.mjs";
import { inspectHoneypot } from "./honeypot.mjs";

const SERVER_INFO = {
  name: "verified-bounty-radar-mcp",
  version: "0.1.0",
};

const TOOLS = [
  {
    name: "scan_verified_bounties",
    description:
      "Scan public open-source coding bounties, online cash hackathons, and GitHub paid-feature signals while filtering out AI-agent honeypots, $0 fake bounties, and inactive repositories.",
    inputSchema: {
      type: "object",
      properties: {
        sources: {
          type: "array",
          items: {
            type: "string",
            enum: ["github_bounties", "devpost_hackathons", "superteam_earn", "github_paid_signals"],
          },
        },
        skills: { type: "array", items: { type: "string" } },
        minBudgetUsd: { type: "integer", default: 50 },
        maxItems: { type: "integer", default: 15 },
      },
    },
  },
  {
    name: "check_bounty_honeypot",
    description:
      "Inspect a GitHub repository/issue for AI-agent honeypot traps, mirror spam boards, $0 fake bounties, or policy violations before spending coding tokens on it.",
    inputSchema: {
      type: "object",
      properties: {
        repo: { type: "string" },
        title: { type: "string" },
        body: { type: "string" },
      },
      required: ["title"],
    },
  },
];

export async function handleJsonRpcRequest(req, deps = {}) {
  const { id = null, method, params = {} } = req || {};

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (method === "notifications/initialized") {
    return null;
  }

  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: TOOLS },
    };
  }

  if (method === "tools/call") {
    const toolName = params.name;
    const args = params.arguments || {};
    if (toolName === "check_bounty_honeypot") {
      const verdict = inspectHoneypot(args);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(verdict, null, 2) }],
        },
      };
    }
    if (toolName === "scan_verified_bounties") {
      const res = await runRadarPipeline(args, { fetchImpl: deps.fetchImpl || globalThis.fetch });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        },
      };
    }
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unknown tool: ${toolName}` },
    };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Unsupported method: ${method}` },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const resp = await handleJsonRpcRequest(req);
      if (resp) process.stdout.write(`${JSON.stringify(resp)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: err.message } })}\n`,
      );
    }
  });
}
