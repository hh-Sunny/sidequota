// Child process for process-level tests: runs the same background services as `start`
// (createServices: sync + insights + injector) against a fake debugger port, logging to a file.
// It never looks for, opens or restarts an app. Usage:
//   node test/services-child.js <port> <logFile> [codexBin]
// Prints READY once the first scan has injected; SIGTERM removes the widget and exits.
import { createServices } from '../src/commands.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/log.js';

const [port, logFile, codexBin] = process.argv.slice(2);
const cfg = loadConfig({ debugPort: Number(port) }, { warn: () => {} });
const log = createLogger({ file: logFile });
const services = createServices({ cfg, port: Number(port), codexBin: codexBin || null, log });
await services.sync.start();
await services.injector.scan();
const timer = setInterval(() => { services.injector.scan().catch(() => {}); }, 250);
process.stdout.write('READY\n');
process.on('SIGTERM', async () => {
  clearInterval(timer);
  services.insightsTrigger.stop();
  services.sync.stop();
  services.insights.stop();
  await services.injector.removeAll().catch(() => {});
  process.exit(0);
});
