import { Command } from "@commander-js/extra-typings";
import { type SimpleLogger } from "@lmstudio/lms-common";
import { type LMStudioClient } from "@lmstudio/sdk";
import { askQuestion } from "../../confirm.js";
import { addCreateClientOptions, createClient, type CreateClientArgs } from "../../createClient.js";
import { addLogLevelOptions, createLogger, type LogLevelArgs } from "../../logLevel.js";
import { getDisplayVersion } from "./helpers/displayVersion.js";
import { resolveMultipleRuntimeExtensions } from "./helpers/resolveRuntimeExtensions.js";

/**
 * Removes runtime engines matching the specified alias
 * @param logger - Logger instance for output
 * @param client - LMStudio client for API calls
 * @param name - Alias of the runtime engine(s) to remove
 * @param yes - Skip confirmation prompts if true
 * @param dryRun - Show what would be removed without executing if true
 */
export async function removeRuntimeEngine(
  logger: SimpleLogger,
  client: LMStudioClient,
  name: string,
  yes: boolean,
  dryRun: boolean,
) {
  const engineInfos = await client.runtime.engine.list();
  const runtimeExtensions = resolveMultipleRuntimeExtensions(engineInfos, name);
  if (runtimeExtensions.length === 0) {
    logger.info("No installed runtime extensions found matching: " + name);
    logger.info();
    logger.info("Use 'lms runtime ls' to see installed runtime extensions.");
    process.exit(1);
  }
  let prefix = "About to remove ";
  if (dryRun === true) {
    prefix = "Would remove ";
  }
  for (const runtimeExtension of runtimeExtensions) {
    logger.info(prefix + `${runtimeExtension.name}@${getDisplayVersion(runtimeExtension)}`);
  }
  if (dryRun === true) {
    return;
  }
  if (!yes) {
    const confirmed = await askQuestion(`Continue?`);
    if (confirmed === false) {
      logger.info("Removal cancelled.");
      return;
    }
  }
  for (const runtimeExtension of runtimeExtensions) {
    await client.runtime.engine.remove({
      name: runtimeExtension.name,
      version: runtimeExtension.version,
    });
    logger.info("Removed " + runtimeExtension.name + "@" + getDisplayVersion(runtimeExtension));
  }
}

const removeCommand = new Command()
  .name("remove")
  .description("Remove installed runtime extension packs");

addCreateClientOptions(removeCommand);
addLogLevelOptions(removeCommand);

removeCommand
  .argument("<name>", "Name of a runtime extension pack")
  .option("-y, --yes", "Answer yes to all confirmations")
  .option("--dry-run", "Do not execute the operation")
  .action(async function (alias) {
    const mergedOptions = this.optsWithGlobals();
    const logger = createLogger(mergedOptions as LogLevelArgs);
    await using client = await createClient(
      logger,
      mergedOptions as CreateClientArgs & LogLevelArgs,
    );

    const { yes = false, dryRun = false } = mergedOptions;
    await removeRuntimeEngine(logger, client, alias, yes, dryRun);
  });

export const remove = removeCommand;
