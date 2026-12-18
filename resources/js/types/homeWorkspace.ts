import type { SideKey } from '@/utils/comparison'

export type HomeMapContext = { kind: 'profile'; side: SideKey } | { kind: 'point' }
