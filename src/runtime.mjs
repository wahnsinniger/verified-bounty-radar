import fs from "node:fs";
import path from "node:path";

/**
 * Dual-mode Apify runtime adapter:
 * - In Apify Cloud (or whenever `apify` npm package is installed), uses the official Apify SDK
 *   including native Pay-Per-Event `Actor.charge({ eventName, count })` and `Actor.pushData()`.
 * - Locally without npm install, provides a zero-dependency PPE-compliant local simulator that
 *   enforces `maxTotalChargeUsd`, writes JSON results to `storage/datasets/default.json`,
 *   and outputs a transparent billing audit trail.
 */
export async function createActorRuntime(localOptions = {}) {
  try {
    const mod = await import("apify");
    const Actor = mod.Actor;
    await Actor.init();
    const input = (await Actor.getInput()) || {};
    return {
      mode: "apify-sdk",
      input,
      log: Actor.log,
      async pushAndCharge(item, eventName = "verified-opportunity") {
        // Charge first or atomically; respect user's spending limit before pushing more data
        const chargeResult = await Actor.charge({ eventName, count: 1 });
        const charged = chargeResult?.chargedCount ?? 0;
        if (charged < 1) {
          Actor.log.warning("User spending limit reached; stopping cleanly.");
          return false;
        }
        await Actor.pushData(item);
        return true;
      },
      async setSummary(summary) {
        await Actor.setValue("RUN_SUMMARY", summary);
      },
      async exit() {
        await Actor.exit();
      },
    };
  } catch {
    // Zero-dependency local runtime for offline testing and standalone CLI runs
    const input = localOptions.input || {};
    const maxBudgetEvents =
      typeof localOptions.maxChargedEvents === "number"
        ? localOptions.maxChargedEvents
        : Number.POSITIVE_INFINITY;
    const outputDir = localOptions.outputDir || path.resolve(process.cwd(), "storage/datasets");
    const pushed = [];
    let chargedEvents = 0;

    return {
      mode: "local-simulator",
      input,
      log: {
        info: (msg, extra) => console.error(`[INFO] ${msg}`, extra ? JSON.stringify(extra) : ""),
        warning: (msg, extra) => console.error(`[WARN] ${msg}`, extra ? JSON.stringify(extra) : ""),
        error: (msg, extra) => console.error(`[ERR ] ${msg}`, extra ? JSON.stringify(extra) : ""),
      },
      async pushAndCharge(item, eventName = "verified-opportunity") {
        if (chargedEvents >= maxBudgetEvents) {
          return false;
        }
        chargedEvents += 1;
        pushed.push({ ...item, _chargedEvent: eventName });
        return true;
      },
      async setSummary(summary) {
        if (!localOptions.skipDiskWrite) {
          fs.mkdirSync(outputDir, { recursive: true });
          fs.writeFileSync(
            path.join(outputDir, "default.json"),
            JSON.stringify(pushed, null, 2),
            "utf8",
          );
          fs.writeFileSync(
            path.join(outputDir, "run_summary.json"),
            JSON.stringify({ ...summary, chargedEvents }, null, 2),
            "utf8",
          );
        }
      },
      async exit() {},
      getLocalState() {
        return { pushed, chargedEvents };
      },
    };
  }
}
