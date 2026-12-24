import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import type { AnalysisPoint, PlaceSelection } from '@/place-analysis'
import type { AnalysisAddress } from '@/types/placeAnalysis'
import type { GeocodingSelection } from '@/types/geocoding'
import { geocodingAddressLabel, localAddressLabel } from '@/utils/addressLabels'
import { useAnalysisPointAddress } from './useAnalysisPointAddress'
import { useAnalysisRequests } from './useAnalysisRequests'
import { usePointDraft } from './usePointDraft'
import type { usePlaceAnalysis } from './usePlaceAnalysis'

export const cityCenter = { lon: 92.85, lat: 56.01 }

export function usePrimarySelection(analysis: ReturnType<typeof usePlaceAnalysis>, vegetation: Ref<boolean>, actions: {
    resolveAddress: (address: AnalysisAddress) => void
    clearAddress: () => void
    started: () => void
    radiusChanged: () => void
    newPlaceRadius?: () => number
}) {
    const place = ref<PlaceSelection>({ id: null, label: 'Выберите место', ...cityCenter })
    const hasSelection = ref(false)
    const requests = useAnalysisRequests(analysis, place, hasSelection, vegetation)
    const draft = usePointDraft(place)
    const { pendingPoint, drafting, clearPointDraft, cancelSelectionCheck } = draft
    const replacingSelection = computed(() => hasSelection.value && drafting.value)
    const hasFreePoint = computed(() => hasSelection.value && !place.value.id)
    const referencePoint = computed(() => pendingPoint.value
        ?? (hasFreePoint.value ? { lon: place.value.lon, lat: place.value.lat } : null))
    const pointReference = useAnalysisPointAddress(referencePoint, actions.resolveAddress)
    const { candidates, status } = pointReference
    const firstPointLandmark = shallowRef<string | null>(null)
    const showPointReference = computed(() => hasFreePoint.value
        && (candidates.value.length > 0 || status.value === 'loading' || status.value === 'error'))
    const addressLabel = ref('')
    const analysisPlaceLabel = computed(() => {
        const address = requests.geocodingSelection.value?.place.address
        if (address) return geocodingAddressLabel(address.components, address.precision.level)
        return place.value.id ? addressLabel.value : place.value.label
    })

    function pointLandmark(point: AnalysisPoint) {
        const referenced = referencePoint.value
        if (referenced?.lon !== point.lon || referenced.lat !== point.lat) return null
        const [candidate] = candidates.value
        return candidate && candidates.value.length === 1 ? localAddressLabel(candidate.label, candidate.display) : null
    }
    watch([candidates, status], () => {
        if (status.value === 'ready' && !pendingPoint.value && hasFreePoint.value) firstPointLandmark.value = pointLandmark(place.value)
    })

    function commitRadius() {
        const { radius, nextRadius } = requests
        radius.value = nextRadius.value
        if (pendingPoint.value) void draft.refreshPreview(nextRadius.value)
        else if (!draft.pickMode.value && !draft.moveMode.value && requests.applyRadius()) actions.radiusChanged()
    }

    function commit(next: PlaceSelection, label = '', landmark: string | null = null) {
        if (actions.newPlaceRadius && !draft.moveMode.value && !pendingPoint.value) requests.radius.value = actions.newPlaceRadius()
        addressLabel.value = label
        // Finish a map drag before notifying synchronous place watchers.
        if (next.id === null) clearPointDraft()
        place.value = next
        firstPointLandmark.value = landmark
        hasSelection.value = true
        if (next.id !== null) clearPointDraft()
        if (requests.start()) actions.started()
    }

    function acceptGeocodingSelection(value: GeocodingSelection) {
        cancelSelectionCheck()
        const { renewed, radiusChanged } = requests.acceptAuthorization(value, !!pendingPoint.value)
        if (radiusChanged) actions.radiusChanged()
        if (!renewed) commit({ id: value.selection_id, label: value.place.label, ...value.place.point }, value.place.label)
    }

    function clearAddress() {
        actions.clearAddress()
        requests.clearGeocodingSelection()
    }

    function acceptLocalAddress(address: AnalysisAddress, accepted?: () => void) {
        return draft.validateSelection(address.object, () => {
            clearAddress()
            commit({ id: address.id, label: address.label, lon: address.object.lon, lat: address.object.lat },
                localAddressLabel(address.label, address.display))
            accepted?.()
        })
    }

    function commitPoint(point: AnalysisPoint) {
        const landmark = pointLandmark(point)
        pointReference.cancelTransition()
        clearAddress()
        commit({ id: null, label: 'Точка на карте', lon: point.lon, lat: point.lat }, '', landmark)
    }

    return {
        place, hasSelection, requests, draft, replacingSelection, hasFreePoint, analysisPlaceLabel,
        referencePoint, pointReference, showPointReference, firstPointLandmark, pointLandmark,
        acceptLocalAddress, acceptGeocodingSelection, commitPoint, commitRadius,
    }
}
