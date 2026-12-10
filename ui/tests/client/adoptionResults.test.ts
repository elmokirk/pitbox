import { expect, it } from 'vitest'
import { adoptionRows, adoptionBuckets } from '../../app/utils/adoptionResults'
it('aggregates bundle High findings and keeps every Skill in one bucket even for a blocked plan', () => {
 const rows = adoptionRows([{ target: 'Bundle', members: [{ name: 'Risky', scan: { summary: { high: 1 } } }] }, { target: 'Clean' }], [{ name: 'Other', reason: 'not-selected' }])
 expect(rows[0]!.reason).toContain('Risky')
 expect(rows[0]!.status).toBe('Blocked')
 expect(Object.values(adoptionBuckets(rows)).reduce((a,b) => a+b,0)).toBe(3)
 expect(adoptionBuckets(rows)['Will be added']).toBe(1)
})

it('counts 400 units once when two High rows block the plan', () => {
 const source = Array.from({length:390},(_,i) => ({target:`sample-${i}`,scan:{summary:{high:i<2?1:0}}}))
 const skipped = Array.from({length:10},(_,i) => ({name:`left-${i}`,reason:'not-selected'}))
 const buckets=adoptionBuckets(adoptionRows(source,skipped))
 expect(buckets['Will be added']).toBe(388)
 expect(buckets.Blocked).toBe(2)
 expect(Object.values(buckets).reduce((sum,count)=>sum+count,0)).toBe(400)
})

it('does not count the same nested finding again when the root scan includes it', () => {
 const finding={severity:'high',rule:'shell',line:1,message:'unsafe command'}
 const rows=adoptionRows([{target:'bundle',scan:{summary:{high:1},findings:[{...finding,file:'members/member/SKILL.md'}]},members:[{name:'member',scan:{summary:{high:1},findings:[{...finding,file:'SKILL.md'}]}}]}],[])
 expect(rows[0]!.summary.high).toBe(1)
 expect(rows[0]!.findings).toHaveLength(1)
 expect(rows[0]!.reason).toBe('Shell command')
})

it('groups repeated findings and preserves every line in the affected member', () => {
 const finding={severity:'high',rule:'shell-pipe',message:'curl example | sh',file:'SKILL.md'}
 const row=adoptionRows([{target:'bundle',members:[{name:'risk-member',scan:{summary:{high:4},findings:Array.from({length:4},(_,line)=>({...finding,line}))}}]}],[])[0]!
 expect(row.reason).toBe('Remote script piped to a shell')
 expect(row.summary.high).toBe(4)
 expect(row.findings).toHaveLength(1)
 expect(row.findings[0]).toMatchObject({
   member:'risk-member',
   locations:[0,1,2,3].map(line=>({file:'SKILL.md',line})),
 })
})
