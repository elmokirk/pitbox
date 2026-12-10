import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, symlink, rm, readFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

// Keep the synthetic CLI, while asserting production code chooses the package script.
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: vi.fn((binary, args, options) => actual.spawn(binary, [path.join(root, 'scripts', 'skillctl.mjs'), ...args.slice(1)], options)) }
})

let root: string
let api: typeof import('../server/utils/pitbox')
beforeAll(async () => {
  root = realpathSync.native(await mkdtemp(path.join(tmpdir(), 'ui-test-')))
  for (const dir of ['scripts', 'registry', 'ingest/raw', 'skills/active/demo']) await mkdir(path.join(root, dir), { recursive: true })
  await writeFile(path.join(root, 'skills/active/demo/SKILL.md'), '# Safe document\n<script>alert(1)</script>')
  await writeFile(path.join(root, 'ingest/raw/demo.zip'), 'ZIP fixture')
  await writeFile(path.join(root, 'scripts/skillctl.mjs'), `import { writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
const root=process.env.PITBOX_ROOT, args=process.argv.slice(2), command=args[0]+(['registry','harness','pack','requests'].includes(args[0])?' '+args[1]:'');
 const ref='a'.repeat(64), now=new Date().toISOString();
 appendFileSync(join(root,'calls.log'),command+'\\n');
if(args.includes('--expect') && args[args.indexOf('--expect')+1]!==ref){console.log(JSON.stringify({schema_version:1,command,ok:false,plan:[],actions:[],errors:[{code:'failed',message:'Plan changed'}],warnings:[],data:null}));process.exitCode=1;}
else if(command==='doctor'){ console.log(JSON.stringify({schema_version:1,command,ok:false,plan:[],actions:[],errors:[{code:'doctor-registry',message:'Registry unreadable'}],warnings:[],data:{checks:[{id:'registry',status:'fail',message:'Registry unreadable',hint:'Repair registry'}]}}));process.exitCode=1;}
else {
 if(command==='registry report')writeFileSync(join(root,'registry/install-status.json'),JSON.stringify({generated:now,skills:[{name:'demo',lifecycle:'active',description:'Fixture description',author:'example',path:'skills/active/demo'}]}));
const audit={started:now,generated:now,install_targets:[],skills:[],storage_groups:[{id:'agents',label:'Shared fixture',members:['codex','pi'],destination:'fixture'}],harnesses:{per_skill_counts:{}}};
if(command==='harness audit'&&!args.includes('--skill'))writeFileSync(join(root,'registry/harness-audit.json'),JSON.stringify(audit));
 const data=command==='registry report'?{wrote:'registry/install-status.json'}:command==='harness audit'?audit:command==='pack list'?{packs:[],revision:ref}:command==='search'?{results:[{name:'demo',description:'Fixture',score:2}]}:command==='duplicate-audit'?{scanned:1,exact:[],shared_sources:[]}:process.env.TEST_NO_REF?{}:{plan_ref:ref};
 console.log(JSON.stringify({schema_version:1,command,ok:true,plan:[{type:'preview',target:'demo',scan:{findings:[],hash:'fixture-hash'},destination:join(root,'harness','demo'),shared_with:['codex','opencode']}],actions:[],errors:[],warnings:[],data}));}`)
  await mkdir(path.join(root, 'registry'), { recursive: true })
  await writeFile(path.join(root, 'registry/skills.yaml'), 'product: pitbox\nskills: []\n')
  const home = path.join(root, 'home')
  await mkdir(home)
  for (const [key, value] of Object.entries({ PITBOX_ROOT: root, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), CLAUDE_CONFIG_DIR: path.join(home, '.claude') })) vi.stubEnv(key, value)
  vi.stubGlobal('createError', ({ statusCode, statusMessage }: { statusCode: number; statusMessage: string }) => Object.assign(new Error(statusMessage), { statusCode }))
  vi.resetModules()
  api = await import('../server/utils/pitbox')
})
afterAll(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); if (root) await rm(root, { recursive: true, force: true }) })

describe('local HTTP to CLI boundary (synthetic workspace)', () => {
  it('returns doctor failure checks for the health card despite the CLI exit code', async () => {
    expect((await api.runSkillctl(['doctor', '--json'], 30000)).data?.checks).toEqual([{ id: 'registry', status: 'fail', message: 'Registry unreadable', hint: 'Repair registry' }])
  })
  it('builds target-scoped manage preview pairs and adopt-all argv, rejecting extra keys', async () => {
    expect((await api.actionArgs({ kind: 'manageInstall', names: ['demo'], targets: ['pi'] })).args).toEqual(['sync-all', '--skills', 'demo', '--target', 'pi'])
    expect((await api.actionArgs({ kind: 'manageRemove', names: ['demo'], targets: ['agents'] })).args).toEqual(['deactivate-selected', '--skills', 'demo', '--harness', 'agents'])
    expect(await api.actionArgs({ kind: 'adoptAll' })).toMatchObject({ args: ['adopt', '--all'], legacy: true })
    // Tags: one reviewed provenance plan per call; malformed maps never reach the CLI.
    expect(await api.actionArgs({ kind: 'editLabels', labels: { demo: ['review', 'team a'] } })).toMatchObject({ args: ['provenance', 'set', '--labels-map', '{"demo":["review","team a"]}'], legacy: false })
    for (const labels of [{}, { demo: 'x' }, { demo: ['a,b'] }, { demo: ['--yes'] }, { '../x': ['a'] }]) await expect(api.actionArgs({ kind: 'editLabels', labels })).rejects.toMatchObject({ statusCode: 400 })
    await expect(api.actionArgs({ kind: 'adoptAll', yes: true })).rejects.toMatchObject({ statusCode: 400 })
    await expect(api.actionArgs({ kind: 'manageInstall', names: ['demo'], targets: ['unknown'] })).rejects.toMatchObject({ statusCode: 400 })
  })
  it('AC9 turns a remove intent into exact remove argv and rejects flags, paths and extra keys', async () => {
    expect(await api.actionArgs({ kind: 'remove', names: ['demo', 'other'] })).toMatchObject({ args: ['remove', 'demo', 'other'], legacy: false })
    for (const names of [[], ['--yes'], ['../demo'], ['demo', 'demo'], 'demo']) await expect(api.actionArgs({ kind: 'remove', names })).rejects.toMatchObject({ statusCode: expect.any(Number) })
    await expect(api.actionArgs({ kind: 'remove', names: ['demo'], source: 'acme/tools' })).rejects.toMatchObject({ statusCode: 400 })
  })
  it('validates replacement argv and diff boundary inputs', async () => {
    expect((await api.actionArgs({ kind: 'replaceDivergent', name: 'demo', target: 'agents' })).args).toEqual(['sync', 'demo', '--target', 'agents', '--replace-divergent']);
    for (const input of [{name:'../demo',target:'agents'}, {name:'demo',target:'unknown'}, {name:'demo',path:'/unaudited'}, {name:'demo',target:'agents',path:'/unaudited'}]) await expect(api.readCopyDiff(input)).rejects.toMatchObject({statusCode:400});
    await expect(api.actionArgs({kind:'replaceDivergent',name:'demo',target:'unknown'})).rejects.toMatchObject({statusCode:400});
    api.refreshAfterAction('replaceDivergent');
  })
  it('omits all-blank answers and keeps answer positions', async () => {
    expect((await api.actionArgs({ kind: 'requestDecision', id: 'prop-demo', decision: 'approve', answers: [''] })).args).toEqual(['requests', 'approve', 'prop-demo'])
    expect((await api.actionArgs({ kind: 'requestDecision', id: 'prop-demo', decision: 'approve', answers: ['  ', 'Use the project defaults'] })).args).toEqual(['requests', 'approve', 'prop-demo', '--answers', 'No answer,Use the project defaults'])
  })
  it('AC12/S1/S3: maps Pack export and publish to strict argv, private unless public is explicit', async () => {
    expect((await api.actionArgs({ kind: 'packExport', name: 'team', repo: 'example/team-tools' })).args).toEqual(['pack', 'export', 'team', '--repo', 'example/team-tools'])
    expect((await api.actionArgs({ kind: 'packPublish', name: 'team', repo: 'example/team-tools', visibility: 'private' })).args).toEqual(['pack', 'publish', 'team', '--repo', 'example/team-tools'])
    expect((await api.actionArgs({ kind: 'packPublish', name: 'team', repo: 'example/team-tools', visibility: 'public' })).args).toEqual(['pack', 'publish', 'team', '--repo', 'example/team-tools', '--public'])
    for (const intent of [
      { kind: 'packPublish', name: 'team', repo: 'example/team-tools' },
      { kind: 'packPublish', name: 'team', repo: 'example/team-tools', visibility: 'PUBLIC' },
      { kind: 'packPublish', name: 'team', repo: 'example/team-tools', visibility: 'private', yes: true },
      { kind: 'packExport', name: 'team', repo: 'example/team-tools', visibility: 'public' },
      { kind: 'packExport', name: '--yes', repo: 'example/team-tools' },
      ...['example/x;touch y', '$(id)/x', 'example/..', 'example/x.git', '--public', 'example', 'a/b c'].map(repo => ({ kind: 'packPublish', name: 'team', repo, visibility: 'private' }))
    ]) await expect(api.actionArgs(intent)).rejects.toMatchObject({ statusCode: 400 })
  })
  it('passes a validated optional ingest Skill as a separate argv entry', async () => {
    expect((await api.actionArgs({ kind: 'ingest', source: 'https://github.com/example/repo', skill: 'media-use' })).args).toEqual(['ingest-from', 'https://github.com/example/repo', '--skill', 'media-use'])
    for (const skill of ['--yes', '../demo', 'Bad Name', 1]) await expect(api.actionArgs({ kind: 'ingest', source: 'https://github.com/example/repo', skill })).rejects.toMatchObject({ statusCode: 400 })
  })
  it('explains missing uploaded files and pasted local paths without a staging directory error', async () => {
    await rm(path.join(root, 'ingest/raw'), { recursive: true })
    try {
      await expect(api.rawSource('ingest/raw/missing.zip')).rejects.toThrow('Staged file unavailable')
      await expect(api.rawSource('C:\\downloads\\demo.skill')).rejects.toThrow('Paste a GitHub or skills.sh link')
      await expect(api.rawSource('/tmp/demo.skill')).rejects.toThrow('Paste a GitHub or skills.sh link')
    } finally { await mkdir(path.join(root, 'ingest/raw')); await writeFile(path.join(root, 'ingest/raw/demo.zip'), 'ZIP fixture') }
  })
  it('coalesces warm registry and audit reads instead of rescanning on every navigation', async () => {
    const count = async (command: string) => (await readFile(path.join(root, 'calls.log'), 'utf8').catch(() => '')).split('\n').filter(line => line === command).length
    const registryBefore = await count('registry report')
    await api.registry()
    expect(vi.mocked(spawn).mock.calls[0]?.[1]?.[0]).toBe(path.join(api.PACKAGE_ROOT, 'scripts', 'skillctl.mjs'))
    await api.registry()
    expect((await count('registry report')) - registryBefore).toBe(1)
    await api.registry(true)
    expect((await count('registry report')) - registryBefore).toBe(2)
    const auditBefore = await count('harness audit')
    const audit = await api.audit()
    expect(audit.storage_groups).toMatchObject([{ id: 'agents', members: ['codex', 'pi'] }])
    await api.audit()
    expect((await count('harness audit')) - auditBefore).toBe(1)
    await api.audit(true)
    expect((await count('harness audit')) - auditBefore).toBe(2)
  })
  it('builds each needed projection once per new server and caches subsequent reads', async () => {
    await api.registry(true)
    await api.audit(true)
    const before = (await readFile(path.join(root, 'calls.log'), 'utf8')).split('\n').length
    vi.resetModules()
    const restarted = await import('../server/utils/pitbox')
    expect((await restarted.registry()).skills[0].name).toBe('demo')
    expect((await restarted.audit()).skills).toEqual([])
    expect((await readFile(path.join(root, 'calls.log'), 'utf8')).split('\n').length).toBe(before + 2)
    await Promise.all([restarted.registry(), restarted.registry(), restarted.audit(), restarted.audit()])
    expect((await readFile(path.join(root, 'calls.log'), 'utf8')).split('\n').length).toBe(before + 2)
  })
  it('flags projections older than five minutes as stale and fresh ones as current', async () => {
    vi.resetModules()
    const current = await import('../server/utils/pitbox')
    expect((await current.registry()).stale).toBe(false)
    expect((await current.audit()).stale).toBe(false)
    const old = new Date(Date.now() - 10 * 60_000).toISOString()
    await writeFile(path.join(root, 'registry/install-status.json'), JSON.stringify({ generated: old, skills: [{ name: 'demo', description: 'd', author: 'a', path: 'skills/active/demo' }] }))
    await writeFile(path.join(root, 'registry/harness-audit.json'), JSON.stringify({ started: old, generated: old, install_targets: [], skills: [], harnesses: { per_skill_counts: {} } }))
    expect((await current.registry()).stale).toBe(true)
    expect((await current.audit()).stale).toBe(true)
    expect((await current.registry(true)).stale).toBe(false)
    expect((await current.audit(true)).stale).toBe(false)
  })
  it('loads a newly generated projection rather than returning an old snapshot', async () => {
    expect((await api.registry()).skills[0].name).toBe('demo')
    expect((await api.audit()).skills).toEqual([])
  })
  it('exposes only the workspace basename and a skill count in the registry payload', async () => {
    const payload = await api.registry()
    expect(payload.workspace?.name).toBe(path.basename(root))
    expect(payload.workspace?.name).not.toMatch(/[A-Za-z]:[\\/]/)
    expect(typeof payload.workspace?.skillCount).toBe('number')
    expect(payload.workspace!.skillCount).toBeGreaterThanOrEqual(0)
  })
  it('rejects free flags, duplicate selection, and malformed decisions before invoking CLI', async () => {
    await expect(api.actionArgs({ kind: 'sync', names: ['demo', 'demo'], targets: ['codex'] })).rejects.toThrow()
    await expect(api.actionArgs({ kind: 'activate', name: '--yes' })).rejects.toThrow()
    await expect(api.actionArgs({ kind: 'requestDecision', id: '../other', decision: 'approve' })).rejects.toThrow()
    await expect(api.actionArgs({ kind: 'requestDecision', id: '--yes', decision: 'approve' })).rejects.toThrow()
    await expect(api.actionArgs({ kind: 'packCreate', name: 'demo', members: ['demo'], extra: true })).rejects.toThrow()
    expect((await api.actionArgs({ kind: 'sync', names: ['demo', 'other'], targets: ['codex'] })).args).toEqual(['sync-all', '--skills', 'demo,other', '--target', 'codex'])
    expect(await api.actionArgs({ kind: 'unsync', name: 'demo', target: 'claude-code' })).toMatchObject({ args: ['deactivate', 'demo', '--harness', 'claude-code'], legacy: true })
    await expect(api.actionArgs({ kind: 'unsync', name: 'demo', target: '--yes' })).rejects.toThrow()
  })
  it('confines raw sources and canonical documents', async () => {
    expect(await api.rawSource('ingest/raw/demo.zip')).toBe(path.join(root, 'ingest/raw/demo.zip'))
    await expect(api.rawSource('ingest/raw/../escape.zip')).rejects.toThrow()
    await expect(api.rawSource('http://127.0.0.1/private')).rejects.toThrow()
    await expect(api.skillText({ name: 'demo', path: '../../private' })).rejects.toThrow()
    expect(await api.skillText({ name: 'demo', path: 'skills/active/demo' })).toContain('<script>')
    try {
      await symlink(path.join(root, 'skills/active/demo/SKILL.md'), path.join(root, 'ingest/raw/alias.skill'))
      await expect(api.rawSource('alias.skill')).rejects.toThrow()
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error }
  })
  it('only adopts a selected path still present in the fresh audit', async () => {
    const source = path.join(root, 'external', 'demo')
    await writeFile(path.join(root, 'registry/harness-audit.json'), JSON.stringify({ generated: new Date().toISOString(), skills: [{ name: 'demo', status: 'ungoverned', realpaths: [source], kind: {}, present: [] }] }))
    // The synthetic audit refresh must return this current, audited installation.
    const cli = path.join(root, 'scripts/skillctl.mjs')
    const original = await readFile(cli, 'utf8')
    await writeFile(cli, original.replace('skills:[],storage_groups:', `skills:[{name:'demo',status:'ungoverned',realpaths:[${JSON.stringify(source)}],kind:{},present:[]}],storage_groups:`))
    try {
      expect((await api.actionArgs({ kind: 'adopt', name: 'demo', path: source })).args).toEqual(['adopt', '--path', source])
      await expect(api.actionArgs({ kind: 'adopt', name: 'demo', path: path.join(root, 'private') })).rejects.toThrow('audited')
      await expect(api.actionArgs({ kind: 'adopt', name: 'other', path: source })).rejects.toThrow('audited')
    } finally { await writeFile(cli, original); await api.audit(true) }
  })
  it('keeps only a governed Skill copy from a fresh audited realpath', async () => {
    const source = path.join(root, 'installed', 'demo')
    await mkdir(source, { recursive: true })
    const cli = path.join(root, 'scripts/skillctl.mjs')
    const original = await readFile(cli, 'utf8')
    const row = { name: 'demo', status: 'divergent', registry: { lifecycle: 'active' }, realpaths: [source], kind: {}, present: [] }
    await writeFile(cli, original.replace('skills:[],storage_groups:', 'skills:[' + JSON.stringify(row) + '],storage_groups:'))
    try {
      expect(await api.actionArgs({ kind: 'keepInstalled', name: 'demo', path: source })).toMatchObject({ args: ['update', 'demo', '--from', source, '--no-sync'], legacy: false })
      for (const intent of [
        { kind: 'keepInstalled', name: 'demo', path: path.join(root, 'private') },
        { kind: 'keepInstalled', name: 'other', path: source },
        { kind: 'keepInstalled', name: 'demo', path: source, force: true }
      ]) await expect(api.actionArgs(intent)).rejects.toMatchObject({ statusCode: 400 })
      const alias = path.join(root, 'alias')
      await symlink(source, alias, process.platform === 'win32' ? 'junction' : 'dir')
      await writeFile(cli, original.replace('skills:[],storage_groups:', 'skills:[' + JSON.stringify({ ...row, realpaths: [alias] }) + '],storage_groups:'))
      await expect(api.actionArgs({ kind: 'keepInstalled', name: 'demo', path: alias })).rejects.toThrow('realpath')
    } finally { await writeFile(cli, original); await api.audit(true) }
  })
  it('provides a read-only duplicate report through the local API', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => key === 'host' ? '127.0.0.1:3690' : undefined)
    const read = (await import('../server/api/duplicate-audit.get')).default
    expect(await read({ node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any)).toMatchObject({ scanned: 1, exact: [], shared_sources: [] })
  })
  it('rejects foreign origins and non-loopback peers', () => {
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: '127.0.0.1:3690', origin: 'http://evil.test', 'content-type': 'application/json', 'content-length': '32' })[key as 'host'])
    expect(() => api.localOnly({ node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any, true)).toThrow()
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: 'evil.test', 'content-type': 'application/json', 'content-length': '32' })[key as 'host'])
    expect(() => api.localOnly({ node: { req: { socket: { remoteAddress: '10.0.0.1' } } } } as any, true)).toThrow()
  })
  it('fails closed on a preview without a CLI plan ref and rejects stale execution', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: '127.0.0.1:3690', origin: 'http://127.0.0.1:3690', 'content-type': 'application/json', 'content-length': '32' })[key as 'host'])
    vi.stubGlobal('readBody', async () => ({ intent: { kind: 'activate', name: 'demo' } }))
    const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
    const preview = (await import('../server/api/actions/preview.post')).default
    process.env.TEST_NO_REF = '1'
    await expect(preview(event)).rejects.toThrow('CLI returned no verifiable plan')
    delete process.env.TEST_NO_REF
    const planned = await preview(event)
    expect(planned.plan_ref).toBe('a'.repeat(64))
    expect(planned.plan[0]).toMatchObject({ scan: { findings: [], hash: 'fixture-hash' }, destination: path.join(root, 'harness', 'demo'), shared_with: ['codex', 'opencode'] })
    vi.stubGlobal('readBody', async () => ({ intent: { kind: 'activate', name: 'demo' }, plan_ref: 'b'.repeat(64) }))
    const execute = (await import('../server/api/actions/execute.post')).default
    await expect(execute(event)).rejects.toMatchObject({ statusCode: 409 })
  })
  it('answers malformed action bodies with 400 instead of 500', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: '127.0.0.1:3690', origin: 'http://127.0.0.1:3690', 'content-type': 'application/json', 'content-length': '80' })[key as 'host'])
    const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
    const execute = (await import('../server/api/actions/execute.post')).default
    const preview = (await import('../server/api/actions/preview.post')).default
    const intent = { kind: 'activate', name: 'demo' }
    for (const body of [null, 'text', 42, [intent], { intent, plan_ref: ['a'.repeat(64)] }, { intent, plan_ref: 7 }, { intent }]) {
      vi.stubGlobal('readBody', async () => body)
      await expect(execute(event)).rejects.toMatchObject({ statusCode: 400 })
    }
    vi.stubGlobal('readBody', async () => ({ intent, extra: true }))
    await expect(preview(event)).rejects.toMatchObject({ statusCode: 400 })
  })
  it('lists uploaded files even when one vanishes between readdir and stat', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: '127.0.0.1:3690' })[key as 'host'])
    await writeFile(path.join(root, 'ingest/raw/gone.zip'), 'x')
    const { promises: fsPromises } = await import('node:fs')
    const realStat = fsPromises.stat.bind(fsPromises)
    const spy = vi.spyOn(fsPromises, 'stat').mockImplementation((async (file: string) => {
      if (String(file).endsWith('gone.zip')) throw Object.assign(new Error('gone'), { code: 'ENOENT' })
      return realStat(file)
    }) as typeof fsPromises.stat)
    try {
      const ingest = (await import('../server/api/ingest.get')).default
      const result = await ingest({ node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any)
      expect(result.raw.map(item => item.name)).toEqual(['demo.zip'])
    } finally { spy.mockRestore(); await rm(path.join(root, 'ingest/raw/gone.zip'), { force: true }) }
  })
  it('derives imported upload links from staged and active manifest provenance after restart', async () => {
    const dir = path.join(root, 'skills/active/demo')
    await writeFile(path.join(dir, 'skill.yaml'), `name: demo\nprovenance_meta:\n  origin_url: ${JSON.stringify(path.join(root, 'ingest/raw/demo.zip'))}\n`)
    try {
      expect(await api.importedUploads([{ name: 'demo', lifecycle: 'active', path: 'skills/active/demo' }])).toEqual({ 'demo.zip': ['demo'] })
      expect(await api.importedUploads([{ name: 'demo', lifecycle: 'inbox', path: 'skills/active/demo' }])).toEqual({ 'demo.zip': ['demo'] })
      await expect(api.actionArgs({ kind: 'ingest', source: 'ingest/raw/demo.zip' })).rejects.toThrow('Already in your workspace as demo')
      expect(await api.importedUploads([{ name: 'demo', lifecycle: 'deprecated', path: 'skills/active/demo' }])).toEqual({})
      expect(await api.importedUploads([{ name: 'demo', lifecycle: 'active', path: '../../private' }])).toEqual({})
      await writeFile(path.join(dir, 'skill.yaml'), 'name: demo\nprovenance_meta:\n  origin_url: /somewhere-else/demo.zip\n')
      expect(await api.importedUploads([{ name: 'demo', lifecycle: 'active', path: 'skills/active/demo' }])).toEqual({})
    } finally { await rm(path.join(dir, 'skill.yaml'), { force: true }) }
  })
  it('returns a verified action receipt without waiting for full projection rebuilds', async () => {
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: '127.0.0.1:3690', origin: 'http://127.0.0.1:3690', 'content-type': 'application/json', 'content-length': '80' })[key as 'host'])
    vi.stubGlobal('readBody', async () => ({ intent: { kind: 'activate', name: 'demo' }, plan_ref: 'a'.repeat(64) }))
    const event = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } } as any
    const current = await import('../server/utils/pitbox')
    await current.registry(true)
    await current.audit(true)
    const count = async (command: string) => (await readFile(path.join(root, 'calls.log'), 'utf8')).split('\n').filter(line => line === command).length
    const before = await count('registry report')
    const execute = (await import('../server/api/actions/execute.post')).default
    expect((await execute(event)).errors).toEqual([])
    expect(await count('registry report')).toBe(before)
    await current.registry()
    expect(await count('registry report')).toBe(before + 1)
  })
})
