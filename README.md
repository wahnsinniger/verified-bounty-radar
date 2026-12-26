# Verified Open-Source Bounty & Paid-Signal Radar (Anti-Honeypot + MCP)

Stop wasting LLM tokens and engineering hours on **AI-agent honeypot repositories**, mirror spam boards, `$0` fake bounties, and dead repositories abandoned in 2024.

**Verified Bounty Radar** scans public developer funding ecosystems—**GitHub Bounties (Algora / Opire / native)**, **Devpost Online Cash Hackathons**, **Superteam Earn**, and **GitHub `"willing to pay"` feature signals**—and applies strict anti-honeypot heuristics, repository liveness verification, and ROI scoring before returning clean, structured JSON.

---

## Why Developers & AI Agents Use This Actor

- **Anti-Honeypot Protection**: Automatically strips known AI-agent bait repos, mirror aggregators, multi-platform keyword-stuffing lures, and `$0` fake bounties.
- **Liveness Verification**: With an optional read-only GitHub token, checks repository stars, archive status, and last push date so you never code a PR for an abandoned repo.
- **Transparent Pay-Per-Event Pricing (Zero-Empty-Run Guarantee)**:
  - You are **only charged per verified opportunity actually delivered** (`verified-opportunity`).
  - If your filters return `0` results, **you pay $0.00**.
  - Respects Apify run spending limits gracefully without partial/corrupt output.
- **Native MCP Compatibility**: Ready to plug directly into Claude, Cursor, LangGraph, or n8n via Apify's MCP endpoint (`https://mcp.apify.com`) or the bundled local `src/mcp-server.mjs`.

## Recommended Pay-Per-Event Pricing (Set in Apify Console)

- Event name: `verified-opportunity`
- Suggested rate: **$0.01 per verified opportunity** ($10 / 1,000 verified leads) — low friction for both solo developers and automated AI agents calling via MCP.
- Memory setting: `256 MB` (ultra-low compute overhead keeps your 80% creator margin high).

## Example Output Item

```json
{
  "score": 82.5,
  "source": "devpost_hackathons",
  "category": "hackathon",
  "title": "[Devpost] Nebius AI Builder Hackathon ($50,000)",
  "url": "https://nebiusaibuilderhackathon.devpost.com/",
  "budgetUsd": 50000,
  "commentsCount": 0,
  "registrations": 2488,
  "cashPrizesCount": 4,
  "matchedSkills": ["ai", "machine learning"]
}
```

## Local Development & MCP Usage

```bash
# Run unit tests (zero dependencies, Node.js 20+)
npm test

# Run local live scan (writes to storage/datasets/default.json)
GITHUB_TOKEN=$(gh auth token) npm start

# Start standalone stdio MCP server
npm run mcp
```
