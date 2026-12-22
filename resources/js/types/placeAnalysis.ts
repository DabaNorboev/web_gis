import type { LocalAddressDisplay } from './address'
import type { GeocodedPlace } from './geocoding'
import type { Point, Polygon, MultiPolygon } from 'geojson'

export type AnalysisBlockKey = 'poi' | 'satellite' | 'air'
type CorePoiCategory = 'grocery' | 'pharmacy' | 'official_stop' | 'park'
type OptionalPoiCategory = 'school' | 'kindergarten' | 'post_office' | 'library' | 'playground'
    | 'food' | 'finance' | 'medical' | 'sport' | 'culture' | 'mfc'
export type PoiCategory = CorePoiCategory | OptionalPoiCategory
type PoiCategories<T> = Record<CorePoiCategory, T> & Partial<Record<OptionalPoiCategory, T>>
export interface AnalysisPoint { lon: number; lat: number }
export type AnalysisPlace = { kind: 'address'; address_id: string } | ({ kind: 'point' } & AnalysisPoint) | { kind: 'address'; selection_token: string }
export interface StationSelection { selected_ids: string[]; radius_m: number }
export interface NdviOptions { date_b: string; catalog_sha256: string; epsilon: number; threshold: number }
export interface NdviClasses { cells: string; groups: { area_m2: number | null; fraction: number | null }[] }
export type NdviCorners = [[number, number], [number, number], [number, number], [number, number]]
export interface NdviPair extends NdviOptions {
    date_a: string
    width: number
    height: number
    coordinates: NdviCorners
    common_pixels: number
    changes: NdviClasses
    zones: NdviClasses
}
export interface PlaceAnalysisInput {
    ndvi_pair?: NdviOptions
    analysis_version?: 2
    expected_place?: GeocodedPlace
    place: AnalysisPlace
    radius_m?: number
    date?: string
    stations?: Partial<StationSelection>
    blocks?: AnalysisBlockKey[]
}
export interface AnalysisRequest {
    ndvi_pair?: NdviOptions
    analysis_version?: 2
    expected_place?: GeocodedPlace
    place: AnalysisPlace
    radius_m: number
    date: string | null
    stations: StationSelection
    blocks: AnalysisBlockKey[]
}
export interface AnalysisAddress {
    id: string; label: string; display?: LocalAddressDisplay
    object: AnalysisPoint & { id: string; geometry: Point | Polygon | MultiPolygon; point_method: 'osm_node' | 'point_on_surface'; object_type: 'building' | 'address_point' | 'address_area'; levels: string | null }
    bounds: [number, number, number, number]
    source: string; dataset_import_id: number; observed_at: string | null; source_updated_at: string | null; reason: string
}
export interface AnalysisCoverage {
    status: 'COVERED' | 'PARTIAL' | 'OUTSIDE_SERVICE_AREA' | 'UNKNOWN'
    reason: string; available_radius_m: number | null
    by_category?: PoiCategories<AnalysisCoverage>
}
export interface AnalysisCompleteness {
    status: 'COMPLETE' | 'PARTIAL' | 'UNKNOWN'; reason: string
    by_category?: PoiCategories<AnalysisCompleteness>
}
export interface AnalysisPoi {
    diningDetails?: string
    source_version?: string | null
    source_url?: string | null
    limitations?: string | null
    subtype?: string
    container_id?: string | null
    identity_note?: string | null
    id: string; category: PoiCategory; name: string | null; address: string | null
    geometry: Point | Polygon | MultiPolygon; point: AnalysisPoint; distance_m: number
    access: string | null; source: string; dataset_import_id: number | null
    observed_at: string | null; source_updated_at: string | null
}
export interface PoiData {
    official_stop_summary?: { found_count: number | null; source_without_coordinates: number | null; excluded_outside_scope?: number }
    items: AnalysisPoi[]
    count: number | null
    counts_by_category: PoiCategories<number | null>
    dataset_by_category?: PoiCategories<number | null>
}
export interface SatelliteScene {
    scene_id: string; product_uri: string; tile: string; platform: string; baseline: string; datatake: string
    acquired_at_catalog: string; acquired_at_granule: string
}
export interface SatelliteWarning { code: string; message: string }
export interface SatelliteReleaseRef {
    date: string; release_id: string; manifest_sha256: string
    scenes: SatelliteScene[]; warnings: SatelliteWarning[]; limitations: string[]
}
export interface SatelliteCoverage {
    ndvi_band_pixels?: number[]
    circle_pixels: number; source_footprint_pixels: number; prepared_pixels: number
    outside_rectangle_pixels: number; inside_rectangle_outside_target_pixels: number
    geographic_pixels: number; usable_pixels: number
    source_footprint_fraction: number; prepared_fraction: number; geographic_fraction: number; usable_fraction: number
    reason_counts: Record<string, number>; source_pixels: Record<string, number>
    scope: string
}
export interface SatelliteRelease extends SatelliteReleaseRef {
    status: 'READY' | 'UNAVAILABLE'
    reason: string | null
    coverage: SatelliteCoverage | null
    mean_ndvi: number | null
    mean_ndvi_reason: string | null
}
export interface SatelliteLegendClass { min: number; max: number; color: string; label: string }
export interface SatelliteLegend {
    version: string; units: string; intervals: string
    unknown: { color: string; label: string }
    classes: SatelliteLegendClass[]
}
export type SatelliteLayerKey = 'true-color' | 'ndvi'
export interface SatelliteRasterSource {
    type: 'raster'
    tiles: string[]
    bounds: [number, number, number, number]
    tileSize: number
    minzoom: number
    maxzoom: number
    scheme: 'xyz'
    attribution: string
}
export interface SatelliteSelected {
    date: string | null
    status: 'READY' | 'UNAVAILABLE'
    reason: string | null
    coverage: SatelliteCoverage | null
    mean_ndvi: number | null
    mean_ndvi_reason: string | null
    layers: Partial<Record<SatelliteLayerKey, SatelliteRasterSource>> | null
    release_id?: string
    manifest_sha256?: string
    scenes?: SatelliteScene[]
    warnings?: SatelliteWarning[]
    limitations?: string[]
}
export interface SatelliteDateComparison {
    earlier: string
    later: string
    common_pixels: number
    common_fraction: number
    earlier_mean_ndvi: number | null
    later_mean_ndvi: number | null
    delta_ndvi: number | null
}
export interface SatelliteData {
    ndvi_pair?: NdviPair
    status: 'READY'
    reason: null
    catalog_sha256: string
    source_index_sha256: string
    method_version: string
    mask_version: string
    legend_version: string
    available_dates: SatelliteReleaseRef[]
    recommended?: { date: string; layers: SatelliteSelected['layers'] }
    date_comparisons?: SatelliteDateComparison[]
    ndvi_rasters?: { date: string; raster: SatelliteRasterSource }[]
    releases: SatelliteRelease[]
    delivery_status: 'READY' | 'UNAVAILABLE'
    legend: SatelliteLegend
    selected: SatelliteSelected
}
export interface AirObservation {
    observed_at_raw: string
    observed_at_utc: null
    value: number | null
    row_present: boolean
    missing_reason: 'SOURCE_ROW_MISSING' | 'SOURCE_VALUE_NULL_OR_ABSENT' | 'SOURCE_FIELD_MISSING' | 'SOURCE_VALUE_NULL' | null
    qc: 'UNKNOWN'
    qc_reason: 'SOURCE_QC_NOT_PROVIDED' | 'SOURCE_ROW_MISSING'
}
export interface AirSnapshotRef {
    snapshot_version: string
    window_raw: { begin_inclusive: string; end_exclusive: string }
    last_success_at: string
    last_observed_at_raw: string | null
    timezone: null
    utc_offset: null
    time_reason: 'SOURCE_TIMEZONE_UNCONFIRMED'
    freshness: 'UNKNOWN'
    scope: 'STATION_OBSERVATIONS'
    indicator: 'pm2_5'
    unit: 'µg/m³'
    aggregation: 'hourly'
}
export type AnalysisStation = {
    id: string
    name: string
    source: 'air.krasn.ru/project/9'
    group: 'selected' | 'unlocated'
    selected: boolean
    status: 'UNKNOWN'
    recent_rows?: AirObservation[]
    latest: AirObservation | null
    history: {
        status: 'AVAILABLE' | 'UNAVAILABLE'
        first_observed_at_raw: string | null
        last_observed_at_raw: string | null
        row_count: number
        null_values: number
        missing_hour_bins: number
        reason: 'SOURCE_ROW_MISSING' | null
    }
} & (
    | { lon?: null; lat?: null; crs?: null; coordinate_reason?: 'SOURCE_DATUM_CRS_UNCONFIRMED'; distance_m: null }
    | {
        lon: number
        distance_m: number | null
        lat: number
        crs: 'EPSG:4326'
    } & (
        | { coordinate_reason: 'A11_OPERATOR_MAP_INTERPRETATION'; coordinate_provenance: { raw_file: 'raw/air-project9-api.json'; source_id: string } }
        | { coordinate_reason: 'A12_PILOT_OPERATOR_MAP_INTERPRETATION'; coordinate_provenance: { raw_file: 'raw/project.json'; source_id: string } }
    )
)
export interface AirData extends AirSnapshotRef {
    last_numeric_observed_at_raw?: string | null
    stations: AnalysisStation[]
    missing_selected_ids: string[]
    counts: { selected: number; unlocated: number }
}
export interface AirStationHistoryRequest {
    snapshot_version: string
    station_id: string
}
export type AirRange = 'recent' | 'archive' | 'month' | 'daily'
export type AirHourlyRequest = AirStationHistoryRequest & { archiveEnd?: string }
export interface AirStationHistory extends AirSnapshotRef {
    station_id: string
    source: 'air.krasn.ru/project/9'
    rows: AirObservation[]
    pm10_rows?: AirObservation[]
}
export interface AirDailyReading {
    hours: number
    value: number | null
}
export interface AirDailyHistory extends AirStationHistoryRequest {
    source: 'air.krasn.ru/project/9'
    aggregation: 'daily'
    unit: 'µg/m³'
    minimum_hours: 18
    days: { day: string; pm2_5: AirDailyReading; pm10: AirDailyReading }[]
}
export interface AirSnapshotHourRequest {
    snapshot_version: string
    observed_at_raw: string
    station_ids: string[]
}
export interface AirSnapshotHour extends AirSnapshotRef {
    observed_at_raw: string
    source: 'air.krasn.ru/project/9'
    rows: (AirObservation & { station_id: string })[]
}
export interface DiningPlace extends AnalysisPoint {
    id: number; name: string; kind: string; cuisine: string; price: number; distance_m: number
}
export interface DiningData {
    snapshot: number; version: string; coverage: AnalysisCoverage['status']; completeness: 'UNKNOWN'
    observed_at: null; places: DiningPlace[]
}
export type DiningResult = { status: 'READY'; data: DiningData } | { status: 'ERROR' | 'UNAVAILABLE'; data: null }
export interface BlockData { poi: PoiData; satellite: SatelliteData; air: AirData }
export type AnalysisBlock<K extends AnalysisBlockKey = AnalysisBlockKey> = {
    dining?: DiningResult
    availability_by_category?: PoiCategories<{ status: 'READY' | 'UNAVAILABLE' | 'ERROR'; code: string | null; message: string }>
    method_version?: string
    calculated_at: string; coverage: AnalysisCoverage | null; completeness: AnalysisCompleteness | null
} & ({ status: 'READY'; code: null; message: string | null; data: BlockData[K] }
    | { status: 'UNAVAILABLE' | 'ERROR'; code: string; message: string; data: null })
export interface PlaceAnalysisResponse {
    analysis_version: 1 | 2
    place: { kind: 'address' | 'point'; label: string | null; address: AnalysisAddress | null; point: AnalysisPoint } | GeocodedPlace
    radius_m: number; date: string | null; station_selection: StationSelection
    analysis_area: Polygon; analysis_bounds: [number, number, number, number]; calculated_at: string
    blocks: Partial<{ [K in AnalysisBlockKey]: AnalysisBlock<K> }>
}
