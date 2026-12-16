export const names = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'family'];

const user = [
  'edit-file', 'stage-edit', 'stage-then-edit', 'untracked-skill', 'untracked-root', 'stage-new', 'delete-file', 'move-file',
  'ignore-file', 'commit-all', 'partial-commit', 'commit-staged', 'amend', 'reset', 'branch', 'detach', 'merge', 'rebase',
  'cherry-pick', 'delete-cache', 'damage-cache', 'registry-edit', 'bad-harnesses', 'ds-store', 'case-rename', 'many-files',
  'duplicate', 'hidden-skill'
];
const writes = [
  'add', 'activate', 'deactivate', 'update', 'edit', 'remove', 'provenance', 'restore', 'approve', 'batch', 'interrupt', 'follow'
];

// Prefixes supply states that are expensive to discover by independent draws. Each tail is generated from the same seed.
const profiles = [
  [['stage-then-edit', 'beta'], ['activate', 'beta']],
  [['untracked-skill', 'beta'], ['activate', 'beta']],
  [['untracked-root', 'beta'], ['untracked-skill', 'alpha'], ['activate', 'alpha', 'all']],
  [['invalid-head', 'zeta'], ['delete-cache', 'zeta'], ['clean-probe', 'zeta']],
  [['bad-harnesses', 'zeta'], ['clean-probe', 'zeta'], ['clean-probe', 'gamma'], ['clean-probe', 'delta']],
  [['many-files', 'alpha'], ['activate', 'alpha', 'all']],
  [['ignore-file', 'alpha'], ['activate', 'alpha', 'all']],
  [['merge', 'beta'], ['stage-then-edit', 'alpha'], ['activate', 'alpha', 'all']],
  [['rebase', 'beta'], ['activate', 'alpha']],
  [['cherry-pick', 'beta'], ['activate', 'alpha']],
  [['detach', 'beta'], ['untracked-skill', 'alpha'], ['activate', 'alpha', 'all']],
  [['interrupt', 'gamma'], ['clean-probe', 'beta']],
  [['hidden-skill', 'zeta'], ['activate', 'alpha', 'all']],
  [['duplicate', 'zeta'], ['activate', 'zeta']],
  [['update', 'gamma'], ['restore', 'gamma']],
  [['approve', 'beta']],
  [['activate', 'zeta'], ['remove', 'zeta']],
  [['batch', 'alpha'], ['add', 'beta', 'none', true]]
];

function generator(seed) {
  let state = seed >>> 0;
  return size => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 0x100000000 * size);
  };
}

const ignoreSources = ['root', 'skill', 'exclude', 'global'];
const ignoreCases = ['move-out', 'move-portable', 'turn-off'].flatMap(transition =>
  ignoreSources.map(ignore => ({transition, ignore})));
// A Skill's own rule moves with its folder and cannot first take effect at the destination.
ignoreCases.push(...ignoreSources.filter(ignore => ignore !== 'skill').map(ignore => ({transition: 'move-in', ignore})));
export const ignoreSeeds = ignoreCases.map((_, i) => 900000 + i);
const formattingSeeds = [900015, 900016];
const indexFlagSeeds = [900017, 900018];
const identitySeed = 900019;
const stagedRegistrySeed = 900020;
export const directedSeeds = [...ignoreSeeds, ...formattingSeeds, ...indexFlagSeeds, identitySeed, stagedRegistrySeed];

function ignoredScenario(seed, size, pick) {
  const index = ignoreSeeds.indexOf(seed);
  const {ignore, transition} = ignoreCases[index];
  const kind = transition === 'turn-off' ? 'deactivate' : 'activate';
  const name = kind === 'activate' ? 'beta' : 'gamma';
  const shell = pick(2) ? 'pwsh' : 'bash';
  const ignoredRecovery = (index + Math.floor(index / ignoreSources.length)) % 2 === 0 ? 'follow' : 'move-out';
  const scenario = {ignore, transition};
  const steps = [
    {id: 1, kind: 'ignored-fixture', name, ...scenario},
    {id: 2, kind, name, follow: 'none', shell, ignoredRecovery, ...scenario},
    {id: 3, kind: 'clean-probe', name, follow: 'none', shell}
  ];
  return {seed, unicode: index % 2 === 0, shell, steps: steps.slice(0, size)};
}

export function scenario(seed, size) {
  const pick = generator(seed);
  if (ignoreSeeds.includes(seed)) return ignoredScenario(seed, size, pick);
  if (indexFlagSeeds.includes(seed)) {
    const flag = seed === indexFlagSeeds[0] ? 'assume-unchanged' : 'skip-worktree';
    const name = 'beta', shell = 'pwsh';
    const steps = [
      {id: 1, kind: 'index-flag', name, flag},
      {id: 2, kind: 'activate', name, follow: 'all', shell, text: true},
      {id: 3, kind: 'index-flag', name, flag: 'no-' + flag}
    ];
    return {seed, unicode: true, shell, steps: steps.slice(0, size)};
  }
  if (seed === identitySeed) {
    const shell = 'bash', ignore = 'exclude';
    const steps = [
      {id: 1, kind: 'ignored-fixture', name: 'beta', transition: 'move-out', ignore},
      {id: 2, kind: 'activate', name: 'beta', transition: 'move-out', ignore, follow: 'none', shell,
        ignoredRecovery: 'move-out', noIdentity: true, text: true},
      {id: 3, kind: 'git-identity'},
      {id: 4, kind: 'commit-all'},
      {id: 5, kind: 'ignored-fixture', name: 'epsilon', transition: 'move-portable', ignore},
      {id: 6, kind: 'activate', name: 'epsilon', transition: 'move-portable', ignore, follow: 'none', shell,
        ignoredRecovery: 'follow', text: true}
    ];
    return {seed, unicode: true, shell, gitIdentity: false, steps: steps.slice(0, size)};
  }
  if (seed === stagedRegistrySeed) {
    const shell = 'pwsh';
    const steps = [
      {id: 1, kind: 'registry-edit', name: 'beta', note: 0, variant: 1},
      {id: 2, kind: 'activate', name: 'beta', follow: 'all', shell, text: true, stagedRegistry: true}
    ];
    return {seed, unicode: true, shell, steps: steps.slice(0, size)};
  }
  if (formattingSeeds.includes(seed)) {
    const activate = seed === formattingSeeds[0];
    const name = activate ? 'beta' : 'gamma';
    const shell = pick(2) ? 'pwsh' : 'bash';
    const steps = [
      {id: 1, kind: 'manifest-format', name},
      {id: 2, kind: activate ? 'activate' : 'deactivate', name, follow: 'first', shell}
    ];
    return {seed, unicode: true, shell, steps: steps.slice(0, size)};
  }
  const profile = profiles[seed % profiles.length];
  const shell = pick(2) ? 'pwsh' : 'bash';
  const unicode = seed % 4 === 2;
  const steps = Array.from({length: size}, (_, i) => {
    const pool = pick(5) < 3 ? user : writes;
    const kind = pool[pick(pool.length)];
    const name = pick(9) === 0 ? 'absent-skill' : names[pick(names.length)];
    const inbox = ['alpha', 'beta', 'epsilon', 'zeta', 'family'];
    inbox.splice(pick(inbox.length), 1);
    const length = 2 + pick(2);
    const batch = Array.from({length}, () => inbox.splice(pick(inbox.length), 1)[0]);
    const step = {
      id: i + 1, kind, name, note: pick(2), variant: pick(3), label: pick(15), batch,
      stale: pick(8) === 0, restore: pick(3) === 0,
      follow: ['none', 'none', 'first', 'all'][pick(4)], shell: pick(2) ? 'pwsh' : 'bash'
    };
    if (profile[i]) {
      const [action, target, follow, stale = false] = profile[i];
      Object.assign(step, {kind: action, name: target, follow: follow || 'none', stale});
      if (profile[0][0] === 'hidden-skill' && i === 1) {
        step.forceManifest = 'skills/inbox/knowledge/hidden-1/skill.yaml';
      }
    } else if (seed >= 865000 && seed < 900000 && kind === 'registry-edit' && step.label >= 12) {
      step.kind = 'manifest-format';
    }
    return step;
  });
  return {seed, unicode, shell, steps};
}
