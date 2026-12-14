import { h } from 'vue'

export const panelOptions = {
    errorComponent: () => h('p', { role: 'alert' }, 'Не удалось загрузить раздел. Обновите страницу.'),
    onError(_error: Error, retry: () => void, fail: () => void, attempts: number) {
        if (attempts === 1) retry()
        else fail()
    },
}
