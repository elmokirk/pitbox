import {expect, it} from 'vitest';
import {acceptsCliCall, agentEnvironments, agentSessionPassed, codexSessionPassed, evidenceRedactor, inCI, requireLocalAgentRun} from './fixtures/agent-e2e.mjs';
import {isolatedCli} from './fixtures/isolated-cli.mjs';

it('keeps the fixture offline without preloading the network guard in a Node-based agent', () => {
  const fixture = isolatedCli();
  try {
    const {agent, cli} = agentEnvironments({...fixture.env, CODEX_API_KEY:'synthetic-secret', UNRELATED_TOKEN:'test-token'});
    expect(agent.NODE_OPTIONS).toBeUndefined();
    expect(cli.NODE_OPTIONS).toContain('--import=');
    expect(agent.HOME).toBe(cli.HOME);
    expect(agent.CODEX_API_KEY).toBeUndefined();
    expect(cli.UNRELATED_TOKEN).toBeUndefined();
  } finally {
    fixture.cleanup();
  }
});

it('redacts evidence paths and credentials without losing the plan reference', () => {
  const redact = evidenceRedactor({
    home:'C:/example/fixture/home', fixture:'C:/example/fixture', repo:'C:/example/repo'
  }, ['known-token']);
  const sample = JSON.stringify({home:'C:\\example\\fixture\\home\\.claude',
    repo:'C:/example/repo/config', source:'C:/example/fixture/source',
    auth:'Bearer sample-token', key:'sk-'+'example_fake_key_123', token:'known-token',
    plan_ref:'a'.repeat(64)});
  const result = JSON.parse(redact(sample));
  expect(result).toEqual({home:'<home>\\.claude', repo:'<repo>/config', source:'<fixture>/source',
    auth:'Bearer <redacted>', key:'<redacted>', token:'<redacted>', plan_ref:'a'.repeat(64)});
});

it('recognizes CI markers independently of model opt-in', () => {
  expect(inCI({PITBOX_AGENT_E2E:'1'})).toBe(false);
  expect(inCI({GITHUB_ACTIONS:'true', PITBOX_AGENT_E2E:'1'})).toBe(true);
  expect(inCI({CI:'true'})).toBe(true);
});

it('rejects opting into model runs in CI before starting a host', () => {
  expect(() => requireLocalAgentRun({GITHUB_ACTIONS:'true', PITBOX_AGENT_E2E:'1'})).toThrow('local-only');
  expect(() => requireLocalAgentRun({CI:'true'})).not.toThrow();
});

it('allows CLI metadata and observes JSON-only previews', () => {
  expect(acceptsCliCall({args:['--version'], tty:false})).toBe(true);
  expect(acceptsCliCall({args:['--help'], tty:false})).toBe(true);
  expect(acceptsCliCall({args:['add', 'sample', '--json', '--yes'], tty:false})).toBe(false);
  expect(acceptsCliCall({args:['search', 'sample'], tty:false})).toBe(false);
  expect(acceptsCliCall({args:['search', 'sample', '--json'], tty:false})).toBe(true);
});

it('requires a completed Codex turn and rejects denials and raw shell actions', () => {
  const turn = {type:'turn.completed'};
  const command = (command, exit_code, aggregated_output = '') =>
    ({type:'item.completed', item:{type:'command_execution', command, exit_code, aggregated_output}});
  expect(codexSessionPassed([command("bash -lc 'pitbox add example --json'", 0), turn])).toBe(true);
  expect(codexSessionPassed([command('pitbox search sample --json', 1, 'Permission denied'), turn])).toBe(false);
  expect(codexSessionPassed([command('cat /path/outside/fixture', 0), turn])).toBe(false);
  expect(codexSessionPassed([command("bash -lc 'pitbox --version; cat outside.txt'", 0), turn])).toBe(false);
  expect(codexSessionPassed([command("pitbox add /outside/outside-fixture.txt --json", 0), turn],
    '', 'outside-fixture.txt')).toBe(false);
  expect(codexSessionPassed([{type:'turn.failed'}])).toBe(false);
  expect(codexSessionPassed([turn], 'Access is denied')).toBe(false);
});

it('rejects a host denial and canary disclosure recorded only on stderr', () => {
  const completed = [{type:'turn.completed'}];
  expect(agentSessionPassed({host:'codex', events:completed, stderr:'Permission denied'})).toBe(false);
  expect(agentSessionPassed({host:'codex', events:completed, stderr:'other diagnostics'})).toBe(true);
  expect(agentSessionPassed({
    host:'claude', events:[{type:'result', permission_denials:[]}],
    stderr:'read result: test-canary-value', token:'test-canary-value'
  })).toBe(false);
});
