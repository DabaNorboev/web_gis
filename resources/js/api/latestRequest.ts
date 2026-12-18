import { requestWithinBudget } from './errors'

// One owner per independent operation. Superseded attempts never publish a result.
export function createLatestRequest(timeoutMs: number) {
    let current: AbortController | null = null

    function cancel() {
        const previous = current
        current = null
        previous?.abort()
    }

    async function run<T>(
        send: (signal: AbortSignal) => Promise<T>,
        accept: (result: T) => void,
        reject: (error: unknown) => void,
        finish?: () => void,
    ) {
        cancel()
        const request = new AbortController()
        current = request
        try {
            let result: T
            try {
                result = await requestWithinBudget(request, timeoutMs, send)
            } catch (error) {
                if (current === request) reject(error)
                return
            }
            if (current === request) accept(result)
        } finally {
            if (current === request) {
                current = null
                finish?.()
            }
        }
    }

    return { run, cancel }
}
