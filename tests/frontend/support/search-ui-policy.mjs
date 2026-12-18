export const forbiddenUiWords = [
    'owner', 'composable', 'backend', 'frontend', 'API', 'runtime', 'payload',
    'candidateId', 'placeId', 'schemaVersion', 'IndexedDB', 'localStorage',
    'undefined', 'NaN', 'UNKNOWN', 'null', 'бэкенд', 'фронтенд',
]

export function assertUiText(text) {
    for (const word of forbiddenUiWords) {
        const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        if (new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(text)) throw Error(`Technical word in UI: ${word}`)
    }
}
