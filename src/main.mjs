import { pathToFileURL } from "node:url";
import { runRadarPipeline } from "./engine.mjs";
import { createActorRuntime } from "./runtime.mjs";

export async function runActor(localOptions = {}) {
  const runtime = await createActorRuntime(localOptions);
  const { input, log } = runtime;

  log.info("Starting Verified Bounty Radar", {
    mode: runtime.mode,
    sources: input.sources || "default",
    excludeHoneypots: input.excludeHoneypots !== false,
  });

  const { items, stats } = await runRadarPipeline(input, {
    fetchImpl: localOptions.fetchImpl || globalThis.fetch,
  });

  // Zero-result protection: never charge the user if 0 verified opportunities pass the filters.
  let pushedCount = 0;
  for (const item of items) {
    const ok = await runtime.pushAndCharge(item, "verified-opportunity");
    if (!ok) {
      log.warning("Stopping early because user spending limit was reached.", {
        pushedCount,
        remainingItems: items.length - pushedCount,
      });
      break;
    }
    pushedCount += 1;
  }

  const summary = {
    mode: runtime.mode,
    pushedAndCharged: pushedCount,
    ...stats,
  };
  await runtime.setSummary(summary);
  log.info("Run complete", summary);
  await runtime.exit();
  return { summary, runtime };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runActor().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
