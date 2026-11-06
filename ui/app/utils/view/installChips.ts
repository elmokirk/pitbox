import type { AuditSkill } from '#shared/types/pitbox'
import { isLinkedTarget } from '../harnessStorage'
import { brandFor } from '../agentBrands'
import { INSTALLATION_STATES, installationState, installationDescription } from '../installationHealth'
import type { InstallationState } from '../installationHealth'

export type InstallChipState = InstallationState | 'unknown'
export interface InstallChip { harness: string; state: InstallChipState; text: string }

/** Logo states explained in the sidebar status legend, in display order. */
export const INSTALL_CHIP_LEGEND = Object.values(INSTALLATION_STATES).filter(state => state.key !== 'linked').map(state => ({ state: state.key, text: state.label }))

/** One logo per install target for a skill; without an audit row every target is unknown. */
export function installChips(audit: AuditSkill | undefined, harnesses: string[]): InstallChip[] {
  return harnesses.filter(harness => !isLinkedTarget(audit, harness)).map((harness) => {
    if (!audit) return { harness, state: 'unknown', text: `${brandFor(harness).label}: Unknown / unchecked` }
    const state = installationState(audit, harness).key
    return { harness, state, text: `${brandFor(harness).label}: ${installationDescription(audit, harness)}` }
  })
}
