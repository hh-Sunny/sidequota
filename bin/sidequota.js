#!/usr/bin/env node
// SideQuota command entry: parse, validate, pick the language, dispatch to src/.
import { parseArgs, validateArgs, buildConfig } from '../src/cli.js';
import { readUserConfig } from '../src/config.js';
import { VERSION } from '../src/version.js';
import { resolveLocale, setLocale, t } from '../src/i18n.js';

const parsed = parseArgs(process.argv.slice(2));
const userLocale = (() => { try { return readUserConfig({ warn: () => {} }).data.locale; } catch { return undefined; } })();
setLocale(resolveLocale({ cli: parsed.opt('lang'), config: userLocale }));

const errors = validateArgs(parsed);
if (errors.length) {
  for (const e of errors) console.error(t('cli.error', { message: t(e.key, e.vars) }));
  process.exit(2);
}

const dockChoice = () => (parsed.flag('no-dock') ? false : parsed.flag('dock') ? true : undefined);

const commands = {
  version: async () => console.log(VERSION),
  help: async () => console.log(t('cli.help', { version: VERSION })),
  install: async () => {
    const { install } = await import('../src/install.js');
    const r = await install({
      app: parsed.opt('app'), appPath: parsed.opt('app-path'), port: parsed.opt('port'),
      launcherName: parsed.opt('launcher-name'), dock: dockChoice(), relaunch: parsed.flag('relaunch'),
      relaunchDelay: parsed.opt('relaunch-delay'), yes: parsed.flag('yes'), plainIcon: parsed.flag('plain-icon'),
      reveal: parsed.flag('reveal'),
    });
    process.exitCode = r.code;
  },
  uninstall: async () => {
    const { uninstall } = await import('../src/install.js');
    const r = await uninstall({ app: parsed.opt('app'), purge: parsed.flag('purge') });
    process.exitCode = r.code;
  },
  'refresh-launcher': async () => (await import('../src/install.js')).refreshLauncher(),
  update: async () => {
    const { update } = await import('../src/update.js');
    const r = await update({ check: parsed.flag('check') });
    process.exitCode = r.code;
  },
  doctor: async () => (await import('../src/commands.js')).doctor(parsed),
  insights: async () => {
    const { scanUsage } = await import('../src/insights.js');
    const cfg = buildConfig(parsed, { warn: () => {} });
    const report = await scanUsage({ sessionsDir: cfg.sessionsDir, ...(cfg.insights || {}) });
    console.log(JSON.stringify(report, null, 2));
  },
  start: async () => (await import('../src/commands.js')).start(parsed),
  relaunch: async () => (await import('../src/commands.js')).relaunch(parsed),
};

// A mistyped command must not look like success to a script or an AI assistant.
if (!Object.hasOwn(commands, parsed.cmd)) {
  console.error(t('cli.error', { message: t('err.unknownCommand', { name: parsed.cmd }) }));
  process.exit(2);
}

commands[parsed.cmd]().catch((e) => {
  console.error(t('cli.error', { message: e.message }));
  if (parsed.cmd === 'install') console.log('INSTALL_RESULT=error');
  if (parsed.cmd === 'uninstall') console.log('UNINSTALL_RESULT=error');
  if (parsed.cmd === 'update') console.log('UPDATE_RESULT=failed');
  process.exit(1);
});
