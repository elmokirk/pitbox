import {cliScanDisplay} from './scan-report.mjs';
/**
 * @typedef {Object} PlanItem What WILL happen (dry-run preview item).
 * @property {string} type
 * @property {string} target
 * @property {string} detail
 *
 * @typedef {Object} ActionItem What WAS done.
 * @property {string} type
 * @property {string} target
 * @property {string} detail
 * @property {*} result
 *
 * @typedef {Object} ErrorItem Fail-closed signal; presence forces ok=false.
 * @property {string} code
 * @property {string} message
 * @property {string} [hint]
 *
 * @typedef {Object} WarningItem Non-fatal finding, e.g. type 'collision' | 'deprecation' | 'drift'.
 * @property {string} type
 * @property {string} message
 * @property {string} [hint]
 *
 * @typedef {Object} SuggestionItem Structured data, never prose-only; pretty text is UX-layer.
 * @property {string} type
 * @property {string} target
 * @property {*} payload
 *
 * @typedef {Object} Envelope
 * @property {number} schema_version
 * @property {string} command
 * @property {string} generated_at ISO-8601 UTC
 * @property {boolean} ok
 * @property {PlanItem[]} plan
 * @property {ActionItem[]} actions
 * @property {ErrorItem[]} errors
 * @property {WarningItem[]} warnings
 * @property {SuggestionItem[]} suggestions
 * @property {*} data Command-specific payload
 *
 * @typedef {{write:(chunk:string)=>unknown,isTTY?:boolean}} EmitterStream
 */

const SCHEMA_VERSION = 1;
let cliOutput = value=>value;
let cliRender = (_value,display)=>({value:display()});
let cliReceipt = ()=>undefined;

export function configureCliOutput(format,render,receipt){
  cliOutput=format;
  if(render)cliRender=render;
  if(receipt)cliReceipt=receipt;
}

export function recordCliResult(value){
  return cliReceipt(value,()=>cliOutput(value));
}
/**
 * @param {Object} [fields]
 * @param {string} fields.command
 * @param {PlanItem[]} [fields.plan]
 * @param {ActionItem[]} [fields.actions]
 * @param {ErrorItem[]} [fields.errors]
 * @param {WarningItem[]} [fields.warnings]
 * @param {SuggestionItem[]} [fields.suggestions]
 * @param {*} [fields.data]
 * @param {boolean|null} [fields.ok] Pre-computed verdict; anything but null/true counts as false
 * @returns {Envelope}
 * @throws {Error} on unknown keys, non-array list fields, or non-string command
 */
export function envelope({
  command,
  plan = [],
  actions = [],
  errors = [],
  warnings = [],
  suggestions = [],
  data = null,
  ok = null,
  ...unknown
} = {}) {
  const extra = Object.keys(unknown);
  if (extra.length)
    throw new Error(`json-envelope: unknown key(s): ${extra.join(", ")}`);
  if (typeof command !== "string")
    throw new Error("json-envelope: command must be a string");
  for (const [k, v] of Object.entries({
    plan,
    actions,
    errors,
    warnings,
    suggestions,
  })) {
    if (!Array.isArray(v))
      throw new Error(`json-envelope: ${k} must be an array`);
  }
  // fail-closed: explicit ok=false survives even without recorded errors
  const okOut = errors.length === 0 && (ok === null || ok === true);
  return {
    schema_version: SCHEMA_VERSION,
    command,
    generated_at: new Date().toISOString(),
    ok: okOut,
    plan,
    actions,
    errors,
    warnings,
    suggestions,
    data,
  };
}

/**
 * @param {Envelope} env
 * @param {Object} [opts]
 * @param {EmitterStream} [opts.stream=process.stdout]
 */
export function emit(env, { stream = process.stdout, stored = false } = {}) {
  const {value,compact}=stored?{value:cliOutput(env),compact:true}:cliRender(env,()=>cliOutput(cliScanDisplay(env)),recordCliResult(env));
  const json = JSON.stringify(value, null, !compact&&stream.isTTY ? 2 : 0);
  if (stream === process.stdout) {
    console.log(json);
  } else {
    stream.write(json + "\n");
  }
}
