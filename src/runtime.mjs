import fs from "node:fs";
import path from "node:path";

/**
 * Dual-mode Apify runtime adapter:
 * - In Apify Cloud (apify SDK v3.x installed), uses official `Actor` + top-level `log`
 *   with Pay-Per-Event charging and graceful handling of both PPE and non-PPE test runs.
 * - Locally without npm install, provides a zero-dependency PPE-compliant simulator that
 *   enforces `maxChargedEvents` and writes JSON datasets to `storage/datasets/default.json`.
 */
export async function createActorRuntime(localOptions = {}) {
  try {
    const mod = await import("apify");
    const Actor = mod.Actor;
    const rawLog = mod.log || Actor.log;
    const logger = {
      info: (msg, data) => (rawLog?.info ? rawLog.info(msg, data) : console.log(msg, data || "")),
      warning: (msg, data) =>
        rawLog?.warning ? rawLog.warning(msg, data) : console.warn(msg, data || ""),
      error: (msg, data) =>
        rawLog?.error ? rawLog.error(msg, data) : console.error(msg, data || ""),
    };

    await Actor.init();
    const input = (await Actor.getInput()) || {};
    const pricingInfo =
      typeof Actor.getChargingManager === "function"
        ? Actor.getChargingManager()?.getPricingInfo?.()
        : null;
    const isPpeActive = Boolean(pricingInfo?.isPayPerEvent);

    return {
      mode: "apify-sdk",
      isPpeActive,
      input,
      log: logger,
      async pushAndCharge(item, eventName = "verified-opportunity") {
        if (isPpeActive && typeof Actor.charge === "function") {
          const chargeResult = await Actor.charge({ eventName, count: 1 });
          if (chargeResult?.eventChargeLimitReached || (chargeResult?.chargedCount ?? 0) < 1) {
            logger.warning("User spending limit reached; stopping cleanly.");
            return false;
          }
        }
        await Actor.pushData(item);
        return true;
      },
      async setSummary(summary) {
        await Actor.setValue("RUN_SUMMARY", summary);
      },
      async exit(error) {
        if (error && typeof Actor.fail === "function") {
          await Actor.fail(error instanceof Error ? error.message : String(error));
          return;
        }
        await Actor.exit();
      },
    };
  } catch {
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
      isPpeActive: true,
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
