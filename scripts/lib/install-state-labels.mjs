export const INSTALL_STATE_LABELS={
  linked:'Same folder as General agents',
  in_sync:'In sync',
  older_copy:'Older copy installed',
  differs:'Differs from workspace',
  changed:'Changed outside Pitbox',
  diverged:'Diverged from workspace',
  broken:'Broken link',
  invalid:'Invalid Skill folder',
  foreign:'Not in workspace',
  missing:'Not installed yet',
  not_installed:'Not installed'
};

export function partialCoverageLabel(coverage){
  if(coverage&&coverage.installed>0&&coverage.installed<coverage.total){
    return `In ${coverage.installed} of ${coverage.total} folders`;
  }
  return '';
}
