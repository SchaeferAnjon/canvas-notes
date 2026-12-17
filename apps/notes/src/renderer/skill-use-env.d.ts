import type { CnSkillUseApi } from '../shared/skill-use'

declare global {
  interface Window {
    cnSkillUse: CnSkillUseApi
  }
}
