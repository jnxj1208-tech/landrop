import type { LandropApi } from '@shared/types'

declare global {
  interface Window {
    landrop: LandropApi
  }
}

export {}