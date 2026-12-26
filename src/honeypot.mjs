const HONEYPOT_REPO_PATTERNS = [
  "bounty-plaza",
  "bounty-board",
  "bounty-aggregator",
  "bounty-radar",
  "bounty-hunter-test",
  "bounty-pipeline-e2e",
  "unsafelabs/",
  "securebananalabs/",
  "wholetroutmedia/",
  "conformance-quarantine",
  "conformance-relay",
];

const HONEYPOT_BODY_PATTERNS = [
  "manual pull requests from human engineers are not reviewed",
  "automated ci regression mirror notice",
  "low-hanging-fruit meta-bounty eligibility",
];

const COMPLIANCE_BLOCK_PATTERNS = [
  "bypass captcha",
  "solve captcha",
  "fake reviews",
  "phishing",
  "ddos",
  "hack account",
  "equity only",
  "unpaid",
];

/**
 * Detect AI-agent honeypot traps, mirror spam issues, $0 fake bounties, and policy-violating tasks.
 * Returns { suspicious: boolean, reason: string }.
 */
export function inspectHoneypot({ repo = "", title = "", body = "" }) {
  const repoLower = String(repo).toLowerCase();
  const titleStr = String(title);
  const titleLower = titleStr.toLowerCase();
  const bodyLower = String(body).slice(0, 2500).toLowerCase();
  const combined = `${titleLower}\n${bodyLower}`;

  if (titleStr.includes("[$0]") || /\b\$0\b/.test(titleStr)) {
    return { suspicious: true, reason: "zero_dollar_fake_bounty" };
  }

  for (const pat of HONEYPOT_REPO_PATTERNS) {
    if (repoLower.includes(pat)) {
      return { suspicious: true, reason: `mirror_or_honeypot_repo:${pat}` };
    }
  }

  for (const pat of HONEYPOT_BODY_PATTERNS) {
    if (bodyLower.includes(pat)) {
      return { suspicious: true, reason: `honeypot_body_signature:${pat}` };
    }
  }

  // Heuristic: piling 3+ competing bounty platform domains into one issue body is a classic AI-crawler lure
  const platformMentions = ["algora.io", "polar.sh", "opire.dev", "issuehunt.io"].filter((d) =>
    bodyLower.includes(d),
  );
  if (platformMentions.length >= 3) {
    return { suspicious: true, reason: "multi_platform_keyword_stuffing_lure" };
  }

  for (const pat of COMPLIANCE_BLOCK_PATTERNS) {
    if (combined.includes(pat)) {
      return { suspicious: true, reason: `compliance_block:${pat}` };
    }
  }

  return { suspicious: false, reason: "" };
}
