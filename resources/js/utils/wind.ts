import type { CurrentWeather } from '@/api/weather'

export const windCompass = [
    ['С', 'севера'], ['СВ', 'северо-востока'], ['В', 'востока'], ['ЮВ', 'юго-востока'],
    ['Ю', 'юга'], ['ЮЗ', 'юго-запада'], ['З', 'запада'], ['СЗ', 'северо-запада'],
] as const

const speedFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export function windReading({ wind_speed_m_s: speed, wind_direction_deg: direction }: CurrentWeather): string {
    if (speed === null) return 'Скорость ветра неизвестна'
    if (speed === 0) return 'Штиль'
    const from = direction === null ? 'направление неизвестно' : `с ${windCompass[Math.floor((direction + 22.5) / 45) % 8][1]}`
    return `${speedFormat.format(speed)} м/с · ${from}`
}
