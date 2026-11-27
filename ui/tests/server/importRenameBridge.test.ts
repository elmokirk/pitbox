import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createProcessOwner } from './processOwner'

vi.mock('node:child_process', async original => {
  const actual = await original<typeof import('node:child_process')>()
  return { ...actual, spawn: (binary: string, args: string[], options: any) => owner.spawn(() => actual.spawn(binary, args[0] === '-e' ? args : [path.join(root, 'import-cli.mjs'), ...args.slice(1)], options)) }
})
let owner: ReturnType<typeof createProcessOwner>
let root: string
let body: any
const event: any = { node: { req: { socket: { remoteAddress: '127.0.0.1' } } } }
const conflicts = { unit_count: 1, name_count: 1, items: [{ unit_name: 'new-library', name: 'existing-tool', role: 'member', existing_name: 'existing-tool' }], omitted: 0 }
beforeEach(() => {
  owner = createProcessOwner()
  vi.resetModules()
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pitbox-import-bridge-')))
  fs.mkdirSync(path.join(root, 'registry'))
  fs.writeFileSync(path.join(root, 'registry/skills.yaml'), 'product: pitbox\nskills: []\n')
  const home = path.join(root, 'home');fs.mkdirSync(home)
  for (const [key, value] of Object.entries({ PITBOX_ROOT: root, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), CLAUDE_CONFIG_DIR: path.join(home, '.claude') })) vi.stubEnv(key, value)
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('createError', (error: any) => Object.assign(new Error(error.statusMessage), error))
  vi.stubGlobal('getRequestHeader', (_: unknown, key: string) => ({ host: '127.0.0.1:4370', origin: 'http://127.0.0.1:4370', 'content-type': 'application/json', 'content-length': '200' })[key as 'host'])
  vi.stubGlobal('readBody', async () => body)
  fs.writeFileSync(path.join(root, 'import-cli.mjs'), `
    import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
    const root=process.env.PITBOX_ROOT,args=process.argv.slice(2),at=n=>path.join(root,n);
    fs.appendFileSync(at('calls'),JSON.stringify(args)+'\\n');
    const flags=args.indexOf('--require-plan'), identity=args.slice(0,flags), plan_ref=crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    const mode=fs.existsSync(at('mode'))?JSON.parse(fs.readFileSync(at('mode'),'utf8')):null;
    let result={schema_version:1,command:'ingest-from',ok:true,plan:[{type:'ingest',name:args[args.indexOf('--rename')+1],upstream_name:'upstream-tool',origin_url:'https://github.com/example/source',origin_ref:'fixture-commit'}],actions:[],warnings:[],errors:[],data:{plan_ref}};
    if(mode) result={...result,ok:!!mode.ok,errors:mode.ok?[]:[{code:mode.code,message:mode.code==='plan-changed'?'plan changed':'Fixture refusal'}],data:{plan_ref,conflicts:mode.conflicts,items:mode.items,secret:'must-not-cross-bridge',path:'C:/private/fixture'}};
    if(mode?.limited) { result.plan=[]; result.errors=[mode.items[0].error]; }
    if(mode?.partial) { result.plan=[{type:'stage',target:'healthy-skill'}]; result.errors=[mode.items[0].error]; if(args.includes('--yes')) result.actions=[{type:'stage',target:'healthy-skill'}]; }
    if(args.includes('--yes')&&args[args.indexOf('--expect')+1]!==plan_ref) result={...result,ok:false,errors:[{code:'plan-changed',message:'plan changed'}]};
    if(args.includes('--yes')&&result.ok) {result.actions=[{type:'ingest',result:'staged'}];fs.writeFileSync(at('receipt'),JSON.stringify(result.plan[0]));}
    console.log(JSON.stringify(result));process.exitCode=result.ok?0:1;
  `)
})
async function cleanup() {
  await owner.close()
  vi.unstubAllGlobals(); vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
}
afterEach(cleanup)
it('binds selection and full target name through preview/apply and retains upstream identity', async () => {
  const preview = (await import('../../server/api/actions/preview.post')).default
  const execute = (await import('../../server/api/actions/execute.post')).default
  const intent = { kind: 'ingest', source: 'https://github.com/example/source', skill: 'upstream-tool', rename: 'team-upstream-tool' }
  body = { intent };const plan = await owner.track(preview(event))
  expect(plan.intent).toEqual(intent)
  expect(plan.plan[0]).toMatchObject({ name: 'team-upstream-tool', upstream_name: 'upstream-tool', origin_url: intent.source, origin_ref: 'fixture-commit' })
  for (const changed of [{ ...intent, rename: 'other-name' }, { ...intent, skill: 'other-original' }]) {
    body = { intent: changed, plan_ref: plan.plan_ref }
    await expect(owner.track(execute(event))).rejects.toMatchObject({ statusCode: 409 })
    expect(fs.existsSync(path.join(root, 'receipt'))).toBe(false)
  }
  body = { intent, plan_ref: plan.plan_ref };await owner.track(execute(event))
  expect(JSON.parse(fs.readFileSync(path.join(root, 'receipt'), 'utf8'))).toMatchObject({ name: intent.rename, upstream_name: intent.skill, origin_url: intent.source })
  const calls = fs.readFileSync(path.join(root, 'calls'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  expect(calls[0]).toEqual(['ingest-from', intent.source, '--skill', intent.skill, '--rename', intent.rename, '--require-plan', '--json', '--severity', 'low'])
  expect(calls[3]).toContain('--yes')
})
it('rejects hostile, unknown, empty and non-string optional fields before spawning', async () => {
  const { actionArgs } = await import('../../server/utils/pitbox')
  const base = { kind: 'ingest', source: 'https://github.com/example/source' }
  for (const invalid of [ { extra: true }, { args: ['--force'] }, { skill: '../tool' }, { skill: '' }, { rename: '' }, { rename: '--force' }, { rename: 'bad--name' }, { rename: 'a'.repeat(129) }, { rename: '../tool' }, { rename: ['tool'] }, { rename: null }, { rename: 'tool\n' }, { skill: { name: 'tool' } } ]) {
    await expect(owner.track(actionArgs({ ...base, ...invalid }))).rejects.toMatchObject({ statusCode: 400 })
  }
  expect(fs.existsSync(path.join(root, 'calls'))).toBe(false)
})
it('allows a staged archive selection and rename without an unrelated registry scan', async () => {
  fs.mkdirSync(path.join(root, 'ingest/raw'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ingest/raw/source.zip'), 'synthetic archive; fake CLI owns parsing')
  const { actionArgs } = await import('../../server/utils/pitbox')
  expect((await owner.track(actionArgs({ kind: 'ingest', source: 'ingest/raw/source.zip', skill: 'upstream-tool', rename: 'team-tool' }))).args).toEqual(['ingest-from', fs.realpathSync.native(path.join(root, 'ingest/raw/source.zip')), '--skill', 'upstream-tool', '--rename', 'team-tool'])
  expect(fs.existsSync(path.join(root, 'calls'))).toBe(false)
})
it('forwards only bounded validated import conflicts and preserves Busy503 and plan409', async () => {
  const { runSkillctl } = await import('../../server/utils/pitbox')
  for (const [code, statusCode] of [['all-collided', 422], ['workspace-busy', 503], ['plan-changed', 409]] as const) {
    fs.writeFileSync(path.join(root, 'mode'), JSON.stringify({ code, conflicts: { ...conflicts, secret: 'must-not-cross-bridge', items: conflicts.items.map(item => ({ ...item, path: 'C:/private/fixture', secret: 'must-not-cross-bridge' })) } }))
    const error: any = await owner.track(runSkillctl(['ingest-from', 'https://github.com/example/source', '--json'])).catch(error => error)
    expect(error.statusCode).toBe(statusCode)
    expect(error.data?.conflicts).toEqual(code === 'all-collided' ? conflicts : undefined)
    expect(JSON.stringify(error.data)).not.toMatch(/secret|private|must-not-cross/)
  }
  for (const invalid of [{ ...conflicts, name_count: Infinity }, { ...conflicts, name_count: 1_000_001 }, { ...conflicts, omitted: 1 }, { ...conflicts, items: [{ ...conflicts.items[0], existing_name: '../secret' }] }, { ...conflicts, items: [{ ...conflicts.items[0], unit_name: 'C:/private/fixture' }] }, { ...conflicts, items: [{ ...conflicts.items[0], role: 'link' }] }, { ...conflicts, items: Array(21).fill(conflicts.items[0]) }]) {
    fs.writeFileSync(path.join(root, 'mode'), JSON.stringify({ code: 'all-collided', conflicts: invalid }))
    const error: any = await owner.track(runSkillctl(['ingest-from', 'https://github.com/example/source', '--json'])).catch(error => error)
    expect(error.data?.conflicts).toBeUndefined()
  }
})
it('includes safe conflict links beside a successful partial preview without forwarding other CLI data', async () => {
  fs.writeFileSync(path.join(root, 'mode'), JSON.stringify({ ok: true, conflicts: { ...conflicts, secret: 'must-not-cross-bridge' } }))
  body = { intent: { kind: 'ingest', source: 'https://github.com/example/source' } }
  const preview = (await import('../../server/api/actions/preview.post')).default
  const result = await owner.track(preview(event))
  expect(result.conflicts).toEqual(conflicts)
  expect(JSON.stringify(result)).not.toMatch(/secret|C:\/private|must-not-cross/)
})

it('cancels an owned child before removing its fixture', async () => {
  const child = spawn(process.execPath, ['-e', 'process.send("ready"); setInterval(() => {}, 1000)'], { cwd: root, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true })
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
  let settled = false
  const task = owner.track(closed.then(async () => {
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(process.env.PITBOX_ROOT).toBe(root)
    expect(fs.existsSync(root)).toBe(true)
    expect(() => spawn(process.execPath, ['-e', ''])).toThrow('CLI fixture is closing')
    settled = true
  }))
  try {
    await new Promise<void>((resolve, reject) => { child.once('message', () => resolve()); child.once('error', reject) })
    if (process.platform === 'win32') expect(() => fs.rmdirSync(root)).toThrow(expect.objectContaining({ code: 'EBUSY' }))
    await cleanup()
    await task
    expect(settled).toBe(true)
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
    expect(fs.existsSync(root)).toBe(false)
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await closed
  }
})

it('kills an aborted CLI child and bounds active processes to two', async () => {
 fs.writeFileSync(path.join(root,'import-cli.mjs'), `
 import fs from 'node:fs';import path from 'node:path';
 const dir=process.env.PITBOX_ROOT;fs.appendFileSync(path.join(dir,'started'),process.pid+'\\n');
 setInterval(()=>{},1000);
 `)
 const { runSkillctl }=await import('../../server/utils/pitbox')
 const controllers=Array.from({length:3},()=>new AbortController())
 const pending=controllers.map(c=>runSkillctl(['adopt','--all','--catalog','--json'],10000,false,c.signal).catch(e=>e))
 await vi.waitFor(()=>expect(fs.readFileSync(path.join(root,'started'),'utf8').trim().split('\n')).toHaveLength(2))
 controllers[2].abort();controllers[0].abort();controllers[1].abort()
 const results=await Promise.all(pending)
 expect(results.every(r=>r.statusCode===499)).toBe(true)
 expect(fs.readFileSync(path.join(root,'started'),'utf8').trim().split('\n')).toHaveLength(2)
},15000)

it('shares catalog discovery while cancelling only an abandoned subscriber', async () => {
 fs.writeFileSync(path.join(root,'import-cli.mjs'), `
 import fs from 'node:fs';import path from 'node:path';
 fs.appendFileSync(path.join(process.env.PITBOX_ROOT,'started'),'start\\n');
 setTimeout(()=>console.log(JSON.stringify({schema_version:1,command:'adopt --all',ok:true,plan:[],actions:[],warnings:[],errors:[],data:{catalog_version:1,complete:true,discovery_errors:[],units:[]}})),200);
 `)
 const { adoptionCatalog }=await import('../../server/utils/adoption')
 const controller=new AbortController()
 const abandoned=adoptionCatalog(controller.signal).catch(error=>error)
 const retained=adoptionCatalog()
 controller.abort()
 expect((await abandoned).statusCode).toBe(499)
 expect((await retained).units).toEqual([])
 expect(fs.readFileSync(path.join(root,'started'),'utf8')).toBe('start\n')
},15000)

it('starts fresh discovery for a joiner after all previous subscribers cancel', async () => {
 fs.writeFileSync(path.join(root,'import-cli.mjs'), `setTimeout(()=>console.log(JSON.stringify({schema_version:1,command:'adopt --all',ok:true,plan:[],actions:[],warnings:[],errors:[],data:{catalog_version:1,complete:true,discovery_errors:[{code:'invalid-frontmatter',message:'/private/source is broken'}],units:[]}})),50)`)
 const {adoptionCatalog}=await import('../../server/utils/adoption')
 const controller=new AbortController()
 const cancelled=adoptionCatalog(controller.signal).catch(error=>error)
 controller.abort()
 const fresh=adoptionCatalog()
 expect((await cancelled).statusCode).toBe(499)
 const result=await fresh
 expect(result.discovery_errors[0]).toEqual({code:'invalid-frontmatter',message:'Inspection incomplete; repair the source or leave this unit out.'})
},15000)

it('rejects malformed batch receipts before returning them through the action bridge', async () => {
  const { runSkillctl } = await import('../../server/utils/pitbox')
  for (const item of [
    { skill: 'sample-skill', status: 'failed', error: { code: 'failed', message: 'Check the source' } },
    { skill: 'sample-skill', status: 'FAILED', error: { code: 'failed', message: 'Check the source', hint: 'Preview intake again' } },
    { skill: '../untrusted', status: 'succeeded' }
  ]) {
    fs.writeFileSync(path.join(root, 'mode'), JSON.stringify({ ok: true, items: [item] }))
    await expect(owner.track(runSkillctl(['ingest-from', 'https://github.com/example/source', '--json'])))
      .rejects.toMatchObject({ statusCode: 502, data: { code: 'request-failed', message: 'Malformed batch receipt', hint: expect.stringMatching(/\S/) } })
  }
})

it('forwards a reviewed healthy intake item with its limited sibling through both actions', async () => {
  const failed = { skill: 'deep-skill', status: 'failed', error: {
    code: 'scan-limit', message: 'This Skill is too deep.', hint: 'Reduce its folder depth.'
  } }
  const intent = { kind: 'ingest', source: 'https://github.com/example/source' }
  const preview = (await import('../../server/api/actions/preview.post')).default
  const execute = (await import('../../server/api/actions/execute.post')).default
  fs.writeFileSync(path.join(root, 'mode'), JSON.stringify({ partial: true, items: [failed] }))
  body = { intent }
  const reviewed = await owner.track(preview(event))
  expect(reviewed).toMatchObject({ plan: [{ type: 'stage', target: 'healthy-skill' }], items: [failed] })
  const items = [{ skill: 'healthy-skill', status: 'succeeded' }, failed]
  fs.writeFileSync(path.join(root, 'mode'), JSON.stringify({ partial: true, items: [failed, items[0]] }))
  body = { intent, plan_ref: reviewed.plan_ref }
  await expect(owner.track(execute(event))).resolves.toMatchObject({
    actions: [{ type: 'stage', target: 'healthy-skill' }], errors: [failed.error], data: { items: [failed, items[0]] }
  })
})

it('refuses intake when its only Skill exceeds the scan limit and preserves the diagnostic', async () => {
  const failed = { skill: 'deep-skill', status: 'failed', error: {
    skill: 'deep-skill', code: 'scan-limit', message: 'This Skill exceeds the folder depth limit.', hint: 'Reduce its folder depth and review again.'
  } }
  const intent = { kind: 'ingest', source: 'https://github.com/example/source' }
  const preview = (await import('../../server/api/actions/preview.post')).default
  fs.writeFileSync(path.join(root, 'mode'), JSON.stringify({ limited: true, items: [failed] }))
  body = { intent }
  const error = await owner.track(preview(event)).catch(cause => cause)
  expect(error).toMatchObject({ statusCode: 422, data: { items: [failed], errors: [failed.error] } })
  expect(error.data).not.toHaveProperty('plan_ref')
  expect(error.data).not.toHaveProperty('plan')
  expect(error.data).not.toHaveProperty('actions')
})
