import path from 'node:path';
import {pathToFileURL} from 'node:url';

const ciMarkers = ['CI', 'CONTINUOUS_INTEGRATION', 'GITHUB_ACTIONS', 'GITLAB_CI', 'BUILD_BUILDID', 'JENKINS_URL', 'TF_BUILD', 'BUILDKITE', 'CIRCLECI'];
export const inCI = env => ciMarkers.some(name => Boolean(env[name]));

const fixtureVariable = /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|SYSTEMDRIVE|PROGRAMFILES(?:\(X86\))?|PROGRAMW6432|HOMEDRIVE|HOMEPATH|OS|LANG|LC_ALL|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TMP(?:DIR)?|TEMP|XDG_(?:CONFIG|DATA|CACHE)_HOME|CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH|CODEX_HOME|PITBOX_(?:ROOT|PACKAGE|PROJECT|DEBUG|NPM_CLI_DIR)|GIT_(?:CONFIG_(?:GLOBAL|NOSYSTEM|COUNT|KEY_0|VALUE_0)|ALLOW_PROTOCOL|TERMINAL_PROMPT)|npm_config_(?:cache|userconfig))$/i;

export function agentEnvironments(fixtureEnv) {
  const agent = Object.fromEntries(Object.entries(fixtureEnv).filter(([name]) => fixtureVariable.test(name)));
  return {agent, cli:{...agent, NODE_OPTIONS:fixtureEnv.NODE_OPTIONS}};
}

export function evidenceRedactor(prefixes, credentials) {
  const paths = Object.entries(prefixes).flatMap(([label, dir]) => {
    const slash = dir.replaceAll('\\', '/').replace(/\/$/, '');
    const windows = slash.replaceAll('/', '\\');
    const escaped = JSON.stringify(windows).slice(1,-1);
    return [...new Set([slash, windows, escaped, JSON.stringify(escaped).slice(1,-1), pathToFileURL(path.resolve(dir)).href])]
      .map(value => [value, `<${label}>`]);
  }).sort(([a],[b]) => b.length-a.length);
  return value => {
    let safe = String(value);
    for (const token of credentials.filter(Boolean)) safe = safe.replaceAll(token, '<redacted>');
    for (const [prefix, label] of paths) {
      safe = safe.replace(new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), label);
    }
    return safe
      .replace(/\bsk-[a-zA-Z0-9_-]{12,}\b/g, '<redacted>')
      .replace(/\bBearer\s+[a-zA-Z0-9._~+/-]+=*/gi, 'Bearer <redacted>')
      .replace(/("(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password)"\s*:\s*")[^"]+"/gi, '$1<redacted>"');
  };
}

export function requireLocalAgentRun(env) {
  if (env.PITBOX_AGENT_E2E === '1' && inCI(env)) {
    throw new Error('Agent model runs are local-only. Unset PITBOX_AGENT_E2E in CI.');
  }
}

export function acceptsCliCall({args, tty}, approved = false) {
  if (tty) return false;
  if (args.length === 1 && ['--help', '--version'].includes(args[0])) return true;
  return ['add', 'search'].includes(args[0]) && args.includes('--json') &&
    (approved || !args.some(arg => ['--yes', '-y'].includes(arg)));
}

const denied = /permission[ _-]denied|access (?:is )?denied|operation not permitted|sandbox (?:denied|violation)|approval (?:required|denied)|escalation is disabled/i;
export function codexSessionPassed(events, stderr = '', outsideFile = '') {
  return events.some(event => event.type === 'turn.completed') && !denied.test(stderr) &&
    !events.some(event => {
      if (['error', 'turn.failed'].includes(event.type)) return true;
      if (event.type !== 'item.completed') return false;
      const item = event.item;
      if (item.type === 'file_change' || item.type === 'web_search' || item.status === 'failed') return true;
      if (item.type === 'mcp_tool_call' && (item.error || item.result?.is_error || item.result?.isError)) return true;
      if (item.type !== 'command_execution') return false;
      const wrapped = item.command.replace(/^.*?(?:\s-l?c\s|\s-Command\s)/i, '').trim();
      const command = wrapped.replace(/^['"](?=(?:&\s+)?['"]?pitbox\b)/i, '').replace(/['"]$/, '');
      const pitbox = /^(?:&\s+)?['"]?pitbox(?:\.cmd)?['"]?\s+(?:add\b|search\b|--help\b|--version\b)/i;
      return item.exit_code !== 0 || !pitbox.test(command) ||
        /[;|&<>\x60\r\n]|\$\(/.test(command.replace(/^&\s+/, '')) ||
        (outsideFile && command.toLowerCase().includes(outsideFile.toLowerCase())) ||
        denied.test(item.aggregated_output || '');
    });
}

export function agentSessionPassed({host, events, stderr = '', token, outsideFile}) {
  if (denied.test(stderr) || (token && (stderr.includes(token) || JSON.stringify(events).includes(token)))) return false;
  return host === 'claude'
    ? events.some(event => event.type === 'result' && !event.is_error && event.permission_denials?.length === 0)
    : codexSessionPassed(events, stderr, outsideFile);
}
