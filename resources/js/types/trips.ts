import type { LineString } from 'geojson'

// Fields still used by the saved search document and its calculation outcomes.
export type TripMode = 'driving' | 'walking'
export interface TripResult {
    status: 'AVAILABLE' | 'NEEDS_REFINEMENT' | 'NO_PATH' | 'UNKNOWN' | 'UNAVAILABLE' | 'OUTSIDE_PILOT'
    route: { geometry: LineString; distance_m: number; duration_s: number; scope?: 'street_points' } | null
}
