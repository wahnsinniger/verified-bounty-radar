import { inspectHoneypot } from "./honeypot.mjs";

const USER_AGENT = "VerifiedBountyRadar-ApifyActor/0.1 (+https://apify.com/store)";

export function stripHtml(raw = "") {
  return String(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function extractUsdBudget(text = "") {
  const matches = [...String(text).matchAll(/(?:US\$|\$|USD)\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s*([kK]))?/gi)];
  const values = [];
  for (const m of matches) {
    let val = Number.parseFloat(m[1].replace(/,/g, ""));
    if (m[2] && m[2].toLowerCase() === "k") val *= 1000;
    if (val >= 5 && val <= 250000) values.push(val);
  }
  if (!values.length) return null;
  const reasonable = values.filter((v) => v <= 50000);
  return Math.max(...(reasonable.length ? reasonable : values));
}

export function scoreItem(item, preferredSkills = [], now = new Date()) {
  const haystack = `${item.title} ${item.description} ${(item.tags || []).join(" ")}`.toLowerCase();
  const matchedSkills = preferredSkills.filter((sk) => {
    const s = String(sk).toLowerCase().trim();
    if (!s) return false;
    if (s.length <= 3 && /^[a-z0-9]+$/.test(s)) {
      return new RegExp(`\\b${s}\\b`, "i").test(haystack);
    }
    return haystack.includes(s);
  });

  // 1. Budget (0 - 30)
  let budgetScore = 10;
  if (item.budgetUsd != null) {
    if (item.category === "hackathon") {
      budgetScore = item.budgetUsd >= 10000 ? 28 : item.budgetUsd >= 1000 ? 22 : 14;
    } else if (item.budgetUsd >= 100 && item.budgetUsd <= 1500) {
      budgetScore = 28;
    } else if (item.budgetUsd > 1500) {
      budgetScore = 24;
    } else if (item.budgetUsd >= 50) {
      budgetScore = 18;
    } else {
      budgetScore = 6;
    }
  }

  // 2. Freshness (0 - 25)
  let freshnessScore = 10;
  if (item.publishedAt) {
    const dt = new Date(item.publishedAt);
    if (!Number.isNaN(dt.getTime())) {
      const ageDays = Math.max(0, (now.getTime() - dt.getTime()) / 86400000);
      if (ageDays <= 2) freshnessScore = 25;
      else if (ageDays <= 7) freshnessScore = 20;
      else if (ageDays <= 14) freshnessScore = 14;
      else if (ageDays <= 30) freshnessScore = 8;
      else freshnessScore = 2;
    }
  }

  // 3. Skill match (0 - 25)
  const skillScore = Math.min(25, matchedSkills.length * 6);

  // 4. Competition / trust (0 - 20)
  let competitionScore = 14;
  if (item.category === "bounty") {
    const c = item.commentsCount || 0;
    if (c <= 2) competitionScore = 20;
    else if (c <= 6) competitionScore = 14;
    else if (c <= 15) competitionScore = 7;
    else competitionScore = 0;
  } else if (item.category === "hackathon") {
    const regs = item.registrations || 0;
    competitionScore = regs <= 250 ? 18 : regs <= 1000 ? 12 : 6;
  }
  if ((item.repoStars || 0) >= 100) {
    competitionScore = Math.min(20, competitionScore + 3);
  }

  const total = Math.max(0, Math.min(100, Math.round((budgetScore + freshnessScore + skillScore + competitionScore) * 10) / 10));
  return { score: total, matchedSkills };
}

async function fetchJson(url, headers = {}, fetchImpl = globalThis.fetch) {
  const resp = await fetchImpl(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      ...headers,
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`HTTP ${resp.status} for ${url}: ${body.slice(0, 140)}`);
  }
  return resp.json();
}

async function scanGitHubQueries({
  queries,
  category,
  sourceName,
  githubToken,
  minRepoStars,
  maxRepoInactiveDays,
  excludeHoneypots,
  stats,
  fetchImpl,
}) {
  const headers = { Accept: "application/vnd.github+json" };
  if (githubToken) headers.Authorization = `Bearer ${githubToken}`;

  const rawItems = [];
  const seenUrls = new Set();
  const repoCache = new Map();
  const nowMs = Date.now();

  for (const q of queries) {
    const url = `https://api.github.com/search/issues?q=${encodeURIComponent(q)}&sort=updated&order=desc&per_page=15`;
    let payload;
    try {
      payload = await fetchJson(url, headers, fetchImpl);
    } catch (err) {
      if (String(err).includes("HTTP 401") && headers.Authorization) {
        delete headers.Authorization;
        payload = await fetchJson(url, headers, fetchImpl);
      } else {
        stats.errors.push(`${sourceName}: ${err.message}`);
        continue;
      }
    }

    for (const issue of payload.items || []) {
      if (issue.pull_request || !issue.html_url || seenUrls.has(issue.html_url)) continue;
      seenUrls.add(issue.html_url);
      stats.scannedRaw += 1;

      const repo = String(issue.repository_url || "").split("/repos/")[1] || "";
      const title = String(issue.title || "").trim();
      const body = String(issue.body || "").trim();
      const labels = (issue.labels || []).map((l) => l?.name).filter(Boolean);

      if (excludeHoneypots) {
        const hp = inspectHoneypot({ repo, title, body });
        if (hp.suspicious) {
          stats.blockedHoneypots += 1;
          stats.honeypotReasons[hp.reason] = (stats.honeypotReasons[hp.reason] || 0) + 1;
          continue;
        }
      }

      const budgetUsd = extractUsdBudget(`${labels.join(" ")}\n${title}\n${body.slice(0, 1500)}`);
      if (category === "signal" && budgetUsd == null) {
        const low = `${title}\n${body.slice(0, 1000)}`.toLowerCase();
        if (!/(bounty|budget|hire|stripe|paypal|sponsor|pay \$)/.test(low)) continue;
      }

      let repoStars = null;
      let repoPushedAt = null;
      let repoLanguage = null;
      if (repo && headers.Authorization) {
        if (!repoCache.has(repo)) {
          try {
            const rdata = await fetchJson(`https://api.github.com/repos/${repo}`, headers, fetchImpl);
            repoCache.set(repo, {
              stars: Number(rdata.stargazers_count || 0),
              pushedAt: String(rdata.pushed_at || ""),
              archived: Boolean(rdata.archived),
              language: String(rdata.language || ""),
            });
          } catch {
            repoCache.set(repo, null);
          }
        }
        const meta = repoCache.get(repo);
        if (meta) {
          if (meta.archived) {
            stats.filteredDeadRepos += 1;
            continue;
          }
          if (meta.stars < minRepoStars) {
            stats.filteredLowStars += 1;
            continue;
          }
          if (meta.pushedAt) {
            const inactiveDays = (nowMs - new Date(meta.pushedAt).getTime()) / 86400000;
            if (inactiveDays > maxRepoInactiveDays) {
              stats.filteredDeadRepos += 1;
              continue;
            }
          }
          repoStars = meta.stars;
          repoPushedAt = meta.pushedAt.slice(0, 10);
          repoLanguage = meta.language;
        }
      }

      rawItems.push({
        source: sourceName,
        category,
        title: repo ? `[${repo}] ${title}` : title,
        url: issue.html_url,
        repo,
        author: issue.user?.login || "",
        publishedAt: issue.created_at || "",
        updatedAt: issue.updated_at || "",
        budgetUsd,
        commentsCount: Number(issue.comments || 0),
        repoStars,
        repoPushedAt,
        repoLanguage,
        tags: labels.slice(0, 6),
        description: body.slice(0, 800),
      });
    }
  }
  return rawItems;
}

async function scanDevpost(stats, fetchImpl) {
  const items = [];
  const url =
    "https://devpost.com/api/hackathons?status[]=open&challenge_type[]=online&order_by=recently-added&page=1";
  try {
    const payload = await fetchJson(url, {}, fetchImpl);
    for (const h of payload.hackathons || []) {
      stats.scannedRaw += 1;
      const cashCount = Number(h.prizes_counts?.cash || 0);
      if (cashCount <= 0) continue;
      const prizeText = stripHtml(h.prize_amount || "");
      const budgetUsd = extractUsdBudget(prizeText);
      const themes = (h.themes || []).map((t) => t?.name).filter(Boolean);
      items.push({
        source: "devpost_hackathons",
        category: "hackathon",
        title: `[Devpost] ${h.title} (${prizeText || "Cash"})`,
        url: h.url,
        repo: "",
        author: h.organization_name || "",
        publishedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        budgetUsd,
        commentsCount: 0,
        registrations: Number(h.registrations_count || 0),
        timeLeft: h.time_left_to_submission || "",
        cashPrizesCount: cashCount,
        repoStars: null,
        repoPushedAt: null,
        tags: ["devpost", "hackathon", ...themes.map((t) => t.toLowerCase())],
        description: `Prize Pool: ${prizeText} (${cashCount} cash prizes) | Time Left: ${h.time_left_to_submission || "N/A"} | Registrations: ${h.registrations_count || 0} | Themes: ${themes.join(", ")}`,
      });
    }
  } catch (err) {
    stats.errors.push(`devpost_hackathons: ${err.message}`);
  }
  return items;
}

async function scanSuperteam(stats, fetchImpl) {
  const items = [];
  const url = "https://earn.superteam.fun/api/listings/?take=20&context=all";
  try {
    const payload = await fetchJson(url, {}, fetchImpl);
    const list = Array.isArray(payload) ? payload : payload.listings || [];
    const now = Date.now();
    for (const l of list) {
      stats.scannedRaw += 1;
      if (l.isWinnersAnnounced) continue;
      if (l.deadline && new Date(l.deadline).getTime() < now) continue;
      const type = String(l.type || "bounty").toLowerCase();
      const segment = type === "project" ? "project" : "bounty";
      const token = String(l.token || "USDC").toUpperCase();
      const rawReward = typeof l.rewardAmount === "number" ? l.rewardAmount : null;
      const budgetUsd =
        rawReward && ["USDC", "USDT", "USD", "PYUSD", "DAI"].includes(token) ? rawReward : null;
      items.push({
        source: "superteam_earn",
        category: type === "bounty" ? "bounty" : "freelance",
        title: `[Superteam] ${l.title}`,
        url: `https://earn.superteam.fun/listings/${segment}/${l.slug}`,
        repo: "",
        author: l.sponsor?.name || "",
        publishedAt: l.publishedAt || l.createdAt || "",
        updatedAt: l.updatedAt || "",
        budgetUsd,
        commentsCount: Number(l._count?.Comments || 0),
        submissionsCount: Number(l._count?.Submission || 0),
        deadline: l.deadline || "",
        repoStars: null,
        repoPushedAt: null,
        tags: ["superteam", type, token.toLowerCase()],
        description: `Reward: ${rawReward || "Variable"} ${token} | Deadline: ${l.deadline || "Open"} | Submissions: ${l._count?.Submission || 0}`,
      });
    }
  } catch (err) {
    stats.errors.push(`superteam_earn: ${err.message}`);
  }
  return items;
}

/**
 * Core radar pipeline shared by both the Apify Actor and the MCP Server.
 */
export async function runRadarPipeline(rawInput = {}, { fetchImpl = globalThis.fetch } = {}) {
  const input = {
    sources: rawInput.sources || [
      "github_bounties",
      "devpost_hackathons",
      "superteam_earn",
      "github_paid_signals",
    ],
    skills: rawInput.skills || ["python", "typescript", "node", "react", "mcp", "ai", "api", "cli"],
    minBudgetUsd: Number(rawInput.minBudgetUsd ?? 50),
    minRepoStars: Number(rawInput.minRepoStars ?? 10),
    maxRepoInactiveDays: Number(rawInput.maxRepoInactiveDays ?? 120),
    excludeHoneypots: rawInput.excludeHoneypots !== false,
    maxItems: Math.max(1, Math.min(200, Number(rawInput.maxItems ?? 25))),
    githubToken: rawInput.githubToken || process.env.GITHUB_TOKEN || "",
  };

  const stats = {
    scannedRaw: 0,
    blockedHoneypots: 0,
    honeypotReasons: {},
    filteredDeadRepos: 0,
    filteredLowStars: 0,
    filteredLowBudget: 0,
    deliveredCount: 0,
    errors: [],
  };

  const collected = [];
  if (input.sources.includes("github_bounties")) {
    collected.push(
      ...(await scanGitHubQueries({
        queries: [
          'label:"💎 Bounty" state:open type:issue',
          '"opire.dev" state:open type:issue',
          'label:bounty "$" state:open type:issue',
        ],
        category: "bounty",
        sourceName: "github_bounties",
        githubToken: input.githubToken,
        minRepoStars: input.minRepoStars,
        maxRepoInactiveDays: input.maxRepoInactiveDays,
        excludeHoneypots: input.excludeHoneypots,
        stats,
        fetchImpl,
      })),
    );
  }

  if (input.sources.includes("github_paid_signals")) {
    collected.push(
      ...(await scanGitHubQueries({
        queries: ['"willing to pay" "$" state:open type:issue'],
        category: "signal",
        sourceName: "github_paid_signals",
        githubToken: input.githubToken,
        minRepoStars: input.minRepoStars,
        maxRepoInactiveDays: input.maxRepoInactiveDays,
        excludeHoneypots: input.excludeHoneypots,
        stats,
        fetchImpl,
      })),
    );
  }

  if (input.sources.includes("devpost_hackathons")) {
    collected.push(...(await scanDevpost(stats, fetchImpl)));
  }

  if (input.sources.includes("superteam_earn")) {
    collected.push(...(await scanSuperteam(stats, fetchImpl)));
  }

  const dedup = new Map();
  for (const item of collected) {
    if (item.budgetUsd != null && item.budgetUsd < input.minBudgetUsd) {
      stats.filteredLowBudget += 1;
      continue;
    }
    const { score, matchedSkills } = scoreItem(item, input.skills);
    const enriched = { ...item, score, matchedSkills };
    if (!dedup.has(item.url) || dedup.get(item.url).score < score) {
      dedup.set(item.url, enriched);
    }
  }

  const ranked = [...dedup.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, input.maxItems);

  stats.deliveredCount = ranked.length;
  return { items: ranked, stats, inputUsed: { ...input, githubToken: input.githubToken ? "***" : "" } };
}
