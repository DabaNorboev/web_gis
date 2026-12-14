---
status: current
updated: 2026-12-11
verified: not verified
---

# Контракты функций

Каждая функция имеет основное место для поведения, API и ограничений. Карта модулей — [frontend](../frontend-structure.md), продуктовые границы — [product](../product.md).

## Текущее поведение

| Правило | Основной документ |
|---|---|
| Главная: анализ адреса или точки, POI, спутник и станции | [place-analysis](place-analysis.md) |
| Поиск, группа и явный выбор объекта | [address-search](address-search.md) |
| Точные коды нового поиска, объяснения и допустимые действия | [search-task-reasons](search-task-reasons.md); [формат и локализация](local-routing-diagnostics-contract.md) |
| Свободная точка и локальная адресная подпись | [point-analysis](point-analysis.md) / [point-address](point-address.md) |
| Владельцы состояния и связи модулей | [frontend-structure](../frontend-structure.md); границы стека — [architecture](../architecture.md) |
| Площади OSM и независимые категории | [area-analysis](area-analysis.md) |
| Территория и покрытие данных | [coverage](coverage.md) |
| Текущий ветер и температура, городская роза ветров и положение станции | [weather](weather.md) |

## Сохранённые API и совместимость

| Правило | Основной документ |
|---|---|
| Профиль, сравнение и сохранённые записи | [address-profile](address-profile.md), [address-comparison](address-comparison.md) |
| Источник и GeoJSON слоёв профиля | [остановки](map-stops-layer.md), [площади](map-area-layers.md), [линии](map-linear-layers.md) |

Исторические [контракты поездок](trips.md), [пеший backend](walking-backend.md), [выбор улицы](car-street-choice.md), [диагностика](local-routing-diagnostics-contract.md) и [ограничения приватности](trip-privacy.md) не описывают действующие функции.
