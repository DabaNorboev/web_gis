import type { ComparisonSide } from '@/composables/usePlaceComparison'
import type { PlaceComparisonSummary } from '@/utils/placeComparisonSummary'
import type { AnalysisBlockKey, SatelliteData } from '@/types/placeAnalysis'

export interface ComparisonPlace {
    label: string | null
    radius: number | null
    summary: PlaceComparisonSummary | null
    catalog: SatelliteData | null
    coordinates: string | null
    retryable: readonly AnalysisBlockKey[]
}

export interface ComparisonColumn extends ComparisonPlace {
    side: ComparisonSide
    index: number
    letter: string
    name: string
}

export type ComparisonResultColumn = Pick<ComparisonColumn, 'summary' | 'side' | 'index' | 'letter' | 'retryable'>
