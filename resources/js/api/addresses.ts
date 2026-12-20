import type { AddressSearchResponse } from '@/types/address'

export async function searchAddresses(query: string, signal: AbortSignal): Promise<AddressSearchResponse> {
    const response = await fetch('/api/v1/place-analysis/address-search', {
        method: 'POST', signal, cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ q: query }),
    })
    if (!response.ok) throw new Error(`Address search: HTTP ${response.status}`)
    return response.json()
}
