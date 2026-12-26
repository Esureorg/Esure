import { buildApp, closeAfterDrain } from "./app.js";
import { loadConfig } from "./config.js";

/**
 * Pure shutdown logic, extracted for unit testing.
 * Returns 0 on clean drain, 1 when draining throws.
 */
export async function shutdownLogic(
  app: { log: { info: (data: object, msg: string) => void; error: (error: unknown, msg?: string) => void } },
  drain: () => Promise<void>,
  signal: string,
): Promise<0 | 1> {
  app.log.info({ signal }, "Shutdown signal received — draining active runs");
  try {
    await drain();
    return 0;
  } catch (error) {
    app.log.error(error, "Error while draining or closing the server");
    return 1;
  }
}

const config = loadConfig();
const app = buildApp({ config, logger: { level: config.logLevel } });

try {
  const address = await app.listen({ host: config.host, port: config.port });
  app.log.info({ address }, "Esure backend is listening");
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  const code = await shutdownLogic(
    app.log as Parameters<typeof shutdownLogic>[0]["log"] extends infer L ? { log: L } : never,
    () => closeAfterDrain(app, config.shutdownTimeoutMs),
    signal,
  );
  process.exit(code);
}

// Satisfy the type properly without the broken conditional type:
const appLogger = { log: app.log as { info: (data: object, msg: string) => void; error: (error: unknown, msg?: string) => void } };

async function shutdownWithLogger(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  const code = await shutdownLogic(appLogger, () => closeAfterDrain(app, config.shutdownTimeoutMs), signal);
  if (code !== 0) {
    app.log.error(undefined, "Shutdown cleanup failed — exiting with code 1");
  }
  process.exit(code);
}

process.once("SIGTERM", () => { shutdown("SIGTERM").catch((err) => { app.log.error(err, "Fatal during SIGTERM shutdown"); process.exit(1); }); });
process.once("SIGINT",  () => { shutdown("SIGINT").catch((err)  => { app.log.error(err, "Fatal during SIGINT shutdown");  process.exit(1); }); });
process.once("SIGTERM", () => { shutdownWithLogger("SIGTERM").catch((err) => { app.log.error(err, "Fatal during SIGTERM"); process.exit(1); }); });
process.once("SIGINT",  () => { shutdownWithLogger("SIGINT").catch((err)  => { app.log.error(err, "Fatal during SIGINT");  process.exit(1); }); });

void shutdown; // suppress unused warning
