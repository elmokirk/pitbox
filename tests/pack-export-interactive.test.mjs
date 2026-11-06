import {expect,it,vi} from 'vitest';
import {promptPackExport} from '../scripts/commands/pack-export.mjs';
it('prompts for missing fields before confirmation',async()=>{
  const text=vi.fn().mockResolvedValueOnce('team/skills').mockImplementationOnce(async options=>options.defaultValue);
  const confirm=vi.fn().mockResolvedValue(true);
  const prompt={text,confirm,isCancel:()=>false};
  const opts=await promptPackExport('example',{}, {tty:true,prompt});
  expect(opts.repo).toBe('team/skills');
  expect(opts.out).toBe('./example-pack');
  expect(text.mock.calls[1][0].defaultValue).toBe('./example-pack');
  expect(confirm).not.toHaveBeenCalled();
  expect(await opts.confirmPreview()).toBe(true);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({initialValue:false}));
});
it('never prompts for JSON, non-TTY, check or explicit apply and keeps provided flags',async()=>{
  const prompt={text:vi.fn()};
  for(const [opts,tty] of [[{},false],[{json:true},true],[{check:true},true],[{yes:true},true],[{repo:'team/skills',out:'./export'},true]])expect(await promptPackExport('example',opts,{tty,prompt})).toEqual(opts);
  expect(prompt.text).not.toHaveBeenCalled();
});
it('cancels without applying when a prompt is dismissed',async()=>{
  await expect(promptPackExport('example',{}, {tty:true,prompt:{text:async()=>Symbol.for('cancel'),isCancel:()=>true}})).rejects.toThrow('cancelled');
});
