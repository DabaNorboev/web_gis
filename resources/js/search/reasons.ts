export type ReasonAction = 'none' | 'retry' | 'refine' | 'inspect'
export interface ReasonPresentation { explanation: string; action: ReasonAction; actionLabel: string | null }
// Deliberately independent of the backend catalogue: completeness is enforced by a test.
export const reasonRegistry: Readonly<Record<string, Readonly<ReasonPresentation>>> = (() => {
    const entries: Record<string, Readonly<ReasonPresentation>> = {}
    const labels = { none: null, retry: 'Повторить', refine: 'Уточнить', inspect: 'Подробнее' }
    function add(namespace: string, codes: string[], explanation: string, action: ReasonAction) {
        for (const code of codes) {
            const key = `${namespace}.${code}`
            if (Object.hasOwn(entries, key)) throw new Error('Duplicate reason registration')
            entries[key] = Object.freeze({ explanation, action, actionLabel: labels[action] })
        }
    }
    add('resolver', ['ADDRESS_NOT_FOUND'], 'Объект отсутствует в активном адресном снимке. Старые координаты не подставляются; выберите объект явно.', 'refine')
    add('resolver', ['ADDRESS_SOURCE_UNAVAILABLE'], 'Адресный набор временно недоступен. Это отличается от отсутствующего объекта.', 'retry')
    add('environment', ['BLOCK_CALCULATION_FAILED'], 'Этот блок окружения не рассчитан из-за ошибки. Остальные блоки доступны независимо.', 'retry')
    add('environment', ['LAYER_CALCULATION_FAILED'], 'Геометрия этого слоя недоступна. Готовые показатели окружения сохранены.', 'retry')
    add('http', ['INVALID_REQUEST'], 'Параметры запроса не прошли проверку. Исправьте ввод перед следующим расчётом.', 'refine')
    add('http', ['RATE_LIMITED'], 'Достигнут предел запросов. Повторите вручную после разрешённого срока; автоповтора нет.', 'retry')
    add('http', ['SERVICE_UNAVAILABLE'], 'Сервис временно недоступен. Независимые готовые результаты сохраняются.', 'retry')
    add('http', ['REQUEST_FAILED'], 'Запрос не выполнен. Подробности ответа не раскрываются.', 'retry')
    return Object.freeze(entries)
})()
export function explainReason(namespace: string, code: string): Readonly<ReasonPresentation> {
    const value = reasonRegistry[`${namespace}.${code}`]
    if (!value) return Object.freeze({ explanation: 'Причина не распознана этой версией. Результат не подтверждён; положение проблемы неизвестно.', action: 'inspect', actionLabel: 'Подробнее' })
    return value
}

export function explainRequestFailure(namespace: 'resolver' | 'environment', failure: {
    kind: 'http' | 'network' | 'timeout' | 'cancelled' | 'invalid_response'; status: number | null; code: string | null
}): Readonly<ReasonPresentation> {
    if (failure.kind === 'http') {
        if (failure.code !== null) return explainReason(Object.hasOwn(reasonRegistry, `http.${failure.code}`) ? 'http' : namespace, failure.code)
        const code = failure.status === 422 ? 'INVALID_REQUEST' : failure.status === 429 ? 'RATE_LIMITED'
            : failure.status !== null && failure.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED'
        return explainReason('http', code)
    }
    if (failure.kind === 'cancelled') return Object.freeze({ explanation: 'Запрос отменён. Это не отказ сервиса.', action: 'none', actionLabel: null })
    const explanation = failure.kind === 'timeout' ? 'Запрос не завершился за отведённое время.'
        : failure.kind === 'network' ? 'Не удалось связаться с сервисом.' : 'Ответ не соответствует ожидаемому контракту и не принят.'
    return Object.freeze({ explanation, action: 'retry', actionLabel: 'Повторить' })
}
