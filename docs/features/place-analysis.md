---
status: current
updated: 2026-12-22
verified: code
---

# Анализ одного места: контракт API

API А7 реализован: POST `/api/v1/place-analysis`, адрес/точка, 200–1000 м, эхо/серверный круг и независимые блоки. POI — §5; спутники — §6; воздух — §7.

**Г3 активирован на Г5:** адрес v2 с selection_token; [контракт](address-search.md#подтверждение-и-передача-в-анализ), [проверки](../testing.md#локальная-проверка-г5). V1 для точки/OSM-ID сохранён. V2 не вызывает Geoapify и не создаёт OSM object; [Г6](address-search.md#план-два-режима-поиска-г6) возвращает локальный поиск в UI.

Экран — `/`; прежние UI URL перенаправляются на него. Демо удалено; недоступные блоки без синтетических данных. Хранение/обмен/reload остаются открытым решением владельца. Прежние profile (300/500 м) и transport API сохранены.

## 1. Решение о совместимости

Профиль привязан к адресу, радиусам 300/500 м и шести блокам. Отдельный `POST /api/v1/place-analysis` принимает адрес или точку без адресного ID, радиус 200–1000 м, дату и выбор станций. Координаты и списки передаются в JSON-теле. Ответы не кэшируются.

Выбор проходит [проверку территории](coverage.md#проверка-территории-выбора). Для блоков используются локальные данные (§5–7).

## 2. Вход

`POST /api/v1/place-analysis`, `Content-Type: application/json`, `Accept: application/json`.

```json
{"place":{"kind":"point","lon":92.9,"lat":56.0},"radius_m":500,"date":"2026-08-12","stations":{"selected_ids":["synthetic-station-1"],"radius_m":5000},"blocks":["poi","satellite","air"]}
```

| Поле | Правило |
|---|---|
| `place.kind` | Обязательно `address` или `point`. Ровно один способ выбора; смешение полей — 422. |
| `place.address_id` | Только для `address`: точный `osm:node:…`, `osm:way:…` или `osm:relation:…` из активного снимка. `address:<hash>` и выдуманный ID не принимаются. Некорректный/исчезнувший ID — 404 `ADDRESS_NOT_FOUND`; недоступный набор — 503 `ADDRESS_SOURCE_UNAVAILABLE`. |
| `place.lon`, `place.lat` | Только для `point`: оба конечных числа; lon ∈ [−180, 180], lat ∈ [−90, 90]. Точка не получает адресный ID, подпись или ID группы. |
| `radius_m` | Необязательное целое 200–1000 включительно, по умолчанию 500. Дробное, `null`, строка и значения вне диапазона — 422. Шаг UI определяет А6; API принимает любое целое в диапазоне. |
| `date` | Необязательная календарная дата `YYYY-MM-DD`. Формат — 422; доступность — предметное состояние блока. Без даты возвращается каталог подготовленных дат без выбранного слоя. |
| `stations` | Необязательный JSON-объект. Пустой объект допустим. Пустые и пробельные строки вместо необязательных полей запроса отклоняются с 422. |
| `stations.selected_ids` | Необязательный список до 20 уникальных строк 1–64 символа. Неизвестный по формату ID не ломает анализ и попадает в `missing_selected_ids`. |
| `stations.radius_m` | Необязательное целое 1000–20000, по умолчанию 5000. Параметр совместимости. Возвращается в `station_selection`, не фильтрует станции на сервере и не меняет круг анализа. |
| `blocks` | Необязательный уникальный непустой список `poi`, `satellite`, `air`; по умолчанию все. Не реализованный блок — `UNAVAILABLE` с причиной; незапрошенный отсутствует. |

Некорректный ввод — HTTP 422 без частичного анализа. Лимит — 60 запросов/мин на IP, включая отдельные запросы блоков; 429 содержит `Retry-After`, автоматического повтора нет.

### 2.1. Приватность нового POST

- Клиент: фиксированный POST JSON, `cache: no-store`/`referrerPolicy: no-referrer`; ввод из query не принимается, API stateless. В журналах/ошибках нет тела, координат, адресных/станционных ID.
- Middleware до FormRequest/сервиса: фактическое тело ≤8 KiB, не только Content-Length; иначе 413, не-JSON — 415. Валидация/разбор JSON не возвращают ввод; throttle хранит только счётчики.
- Laravel `report`: новый путь, включая ошибки до/после контроллера; фиксированное сообщение, тип исключения и известный ключ блока. Без exception message/object, stack arguments, SQL/bindings, URL/тела; то же для блочных catch.
- `render`: предметные 4xx сохраняются, неожиданный отказ — безопасный 503 `SERVICE_UNAVAILABLE`, включая debug. `respond`: `Cache-Control: no-store` и `Referrer-Policy: no-referrer` на всех ответах пути, включая 404/405/413/415/422/429/5xx.
- Nginx: отдельный location, `client_max_body_size 8k`, `client_body_buffer_size 16k`, без spool принятых тел. Сохранить `zend.exception_ignore_args=1`, safe access log с фиксированным классом `place_analysis` вместо URI/query/Referer/body и отключённый request error log. Оба заголовка — `always`, без дублей upstream; 413/502/504 безопасны до Laravel, в том числе без Content-Length.

Серверные защиты реализованы в Laravel/Nginx; файлы и регрессии — §11. Ответы Nginx до PHP сохраняют HTTP 413/502/504 с фиксированным JSON-кодом; Laravel отдаёт безопасный 503 при неожиданном отказе. Изменённый Nginx config требует штатного применения в целевом окружении; этот срез не перезапускает рабочий Nginx.

## 3. Общий ответ

| Поле | Значение |
|---|---|
| `analysis_version` | `1`. Не меняет `profile_version` адресного профиля. |
| `place.kind` | `address` или `point`. Для адреса заполнены `label` и `address`; для точки `label: null`, `address: null`, координаты — ровно введённые. Приблизительная подпись UI не является идентичностью. |
| `place.address` | Адресная часть resolver: `id`, `label`, `object` (`id`, `lon`, `lat`, `geometry`, `point_method`, `object_type`, `levels`), `bounds`, `source`, `dataset_import_id`, `observed_at`, `source_updated_at`, `reason`. Точка контура не вход. |
| `place.point` | Точка анализа: для адреса — `object.lon/lat`, для точки — ввод. EPSG:4326. |
| `radius_m` | Эхо принятого радиуса. |
| `analysis_area` | Обязательный GeoJSON Polygon круга `place.point`/`radius_m`, EPSG:4326, `lon, lat`; строится сервером через существующий `AnalysisArea::forPoint` (PostGIS geography). |
| `analysis_bounds` | Обязательный bbox этого контура `[west, south, east, north]`, EPSG:4326; не bounds адресного объекта. |
| `date` | Эхо `date` или `null`. |
| `station_selection` | Эхо `selected_ids` и `radius_m`. |
| `calculated_at` | Время сборки ответа, UTC ISO-8601. Не дата наблюдения. |
| `blocks` | Только запрошенные `poi`, `satellite`, `air`. |

В каждом HTTP 200 круг полный, без обрезки источниками: поля сохраняются при `PARTIAL`/`UNKNOWN`/`OUTSIDE_SERVICE_AREA` и всех `UNAVAILABLE`. Клиент рисует серверный контур, не рассчитывает замену. Отказ resolver/круга — без частичного тела (§8).

Эхо проверяется относительно **отправленного запроса**, актуальность — по §8. Defaults: `radius_m=500`, `date=null`, `stations.selected_ids=[]`, `stations.radius_m=5000`, `blocks` — все три. Ответ называет `stations` полем `station_selection`; ID сравниваются как множество. Точка: `kind=point`, `address/label=null`, `place.point` точно повторяет ввод. Адрес: `kind=address`, `place.address.id=place.address.object.id` равно отправленному `place.address_id`; `place.point` равна `object.lon/lat` resolver, не прежним UI-координатам/подписи. Чужое эхо/состав блоков отклоняются даже при HTTP 200.

## 4. Конверт блока

| Поле | Значение |
|---|---|
| `status` | `READY` — расчёт завершён и `data` присутствует; `ERROR` — неожиданный отказ, `data: null`, код `BLOCK_CALCULATION_FAILED`; `UNAVAILABLE` — блок/источник/дата недоступны по предметной причине, `data: null`, отдельный код. HTTP остаётся 200. |
| `code` | `null` у `READY`; иначе стабильный код причины, не выведенный из текста исключения. |
| `message` | Короткое безопасное объяснение без SQL, путей, координат и личных данных. |
| `calculated_at` | Время расчёта блока, UTC ISO-8601. |
| `coverage` | Географическое покрытие радиуса активным набором источника; не доказывает полноту источника. |
| `completeness` | Полнота сведений источника по категории/области; `COMPLETE` только при зафиксированном основании, по умолчанию `UNKNOWN`. |
| `data` | Результат или `null` у `ERROR`/`UNAVAILABLE`. Пустой список при `READY` — не ошибка. |

`PARTIAL` не является статусом расчёта. Частичный результат — `READY` с `coverage.status: PARTIAL` и/или `completeness.status: PARTIAL`; агрегаты при этом `null`. Это отделяет успешность расчёта от неполноты данных.

### 4.1. Покрытие, полнота и ноль

| Поле / состояние | Смысл |
|---|---|
| `coverage.status: COVERED` | Активная область отбора покрывает весь радиус. |
| `coverage.status: PARTIAL` | Точка в сервисе, но область отбора обрезает радиус. |
| `coverage.status: OUTSIDE_SERVICE_AREA` | Точка вне сервисной территории; значения `null`/`UNAVAILABLE`. |
| `coverage.status: UNKNOWN` | Нет активного снимка или подтверждённой области отбора. |
| `coverage.available_radius_m` | Подтверждённый радиус, м, или `null`; радиус покрыт только при `available_radius_m >= radius_m`. |
| `completeness.status` | `COMPLETE` — полнота подтверждена основанием; `PARTIAL` — известны пропуски/дубли/неразрешённые сведения; `UNKNOWN` — полнота не установлена. Для OSM и станций по умолчанию `UNKNOWN`. |
| `coverage.reason`, `completeness.reason` | Конкретная причина; общий текст её не заменяет. |

| Ситуация | Ответ | Что нельзя утверждать |
|---|---|---|
| Полный запрос, объектов нет | `READY`, `COVERED`, `items: []`, `count: 0`, полнота обычно `UNKNOWN` | «Объектов нет на местности». Верно: «в используемом наборе найдено 0». |
| Радиус обрезан | `READY`, `PARTIAL`, найденные элементы видны, агрегаты `null` | Полный подсчёт или ноль. |
| Источник отсутствует | `READY` с `coverage: UNKNOWN` для категории или `UNAVAILABLE` для блока, значения `null` | Ноль и «объектов нет». |
| Неожиданный отказ | `ERROR`, `data: null`, `BLOCK_CALCULATION_FAILED` | Частичный успех блока. |
| Блок не реализован | `UNAVAILABLE`, `BLOCK_NOT_AVAILABLE` | Пустой набор или ноль. |

### 4.2. Даты, единицы и `null`

- `calculated_at`, `acquired_at` и известные `source_updated_at` — UTC ISO-8601 с `Z`.
- `observed_at` — дата/время наблюдения источника. Если часовой пояс не подтверждён, время остаётся исходной строкой, а `timezone: null`; подстановка UTC/местного времени запрещена.
- `distance_m` — метры по прямой geography до геометрии; не маршрут, не подход и не вход.
- `valid_fraction`, `masked_fraction`, `nodata_fraction`, `scene_fraction` — доли 0–1, не проценты растительности.
- NDVI безразмерен; `cloud_cover_percent` — проценты 0–100 из метаданных; PM2.5 — `µg/m³`.
- `null` — неизвестность/отсутствие результата, не ноль. Причина — в `quality.reason`, `coverage.reason`, `completeness.reason` или `message`.

## 5. Блок `poi`

| Ключ | Что входит | Источник |
|---|---|---|
| `grocery` | Супермаркеты и небольшие магазины общего продуктового ассортимента | Подготовленный OSM-снимок |
| `pharmacy` | Розничные аптеки | Подготовленный OSM-снимок |
| `official_stop` | Официальные остановочные точки | Отдельный официальный набор, не OSM |
| `park` | Парки и скверы | OSM |
| `school`, `kindergarten` | Школы и детские сады | [OSM](../data/osm-education.md) |
| `post_office`, `library`, `playground`, `food`, `finance` | Почта, библиотеки, площадки, питание, банки и банкоматы | [OSM](../data/osm-infrastructure.md) |
| `medical`, `sport`, `culture` | Медучреждения, спорт и культурные центры | [OSM](../data/osm-infrastructure.md) |

Стабильный ID: `osm:node|way|relation:<id>` для OSM; `official-stop:<source_id>` для остановки. Это не адресный ID, не ID группы, не имя и не позиция в ответе. Один объект показывается один раз; совпадение названия/адреса не объединяет объекты.

| Поле объекта | Значение |
|---|---|
| `id` | Стабильный ID выше. |
| `category` | Ключ из таблицы выше. |
| `name`, `address` | Подпись/адрес источника или `null`; не идентичность и не создаются из координат. |
| `geometry` | GeoJSON Point/Polygon/MultiPolygon, EPSG:4326. |
| `point` | Координата метки/списка; для площадного — внутренняя точка, не вход. |
| `distance_m` | Прямое расстояние до `geometry`, м; 0 внутри контура. |
| `source_version`, `source_url`, `limitations` | Необязательные версия, HTTPS-паспорт и ограничения источника; строки или null. |
| `identity_note` | Необязательное пояснение возможного дубля или `null`; без догадки об общей identity. Пояснение относится к категории возвращённого объекта. |
| `access` | Исходный `access`/аналог парка или `null`; не подтверждение общественного доступа. |
| `source`, `dataset_import_id` | `OpenStreetMap`/`official-stops` и ID активного снимка или `null`. |
| `observed_at`, `source_updated_at` | Дата наблюдения и дата версии источника или `null`; дата импорта их не заменяет. |

Элементы упорядочены по `distance_m`, затем `id`; порядок не рейтинг. Расстояние до территории не является расстоянием до входа.

- [poi-v5-infrastructure](../data/osm-infrastructure.md#контракт-v5) требует 14 категорий и уникальные пары `id, category`.
- `method_version` обязателен. `poi-v4-geography-source-geometry-education` добавляет обе категории образования во все разрезы. Иначе [v3/v2/retail](../data/osm-parks.md).
- Обязательны `coverage.by_category` (`status`, `reason`, `available_radius_m`) и `completeness.by_category` (`status`, `reason`). Сводный `coverage.status` — `OUTSIDE_SERVICE_AREA`, если все категории вне сервиса; иначе `PARTIAL`, если есть `PARTIAL` или `OUTSIDE_SERVICE_AREA`; иначе `UNKNOWN`, если есть `UNKNOWN`; иначе `COVERED`. Сводная полнота — `PARTIAL`, если есть `PARTIAL`; иначе `UNKNOWN`, если есть `UNKNOWN`; `COMPLETE` только если все `COMPLETE`.
- [`availability_by_category`](../data/osm-pharmacy.md) содержит `{status: READY|UNAVAILABLE|ERROR, code: null|string, message: string}` для каждой категории.
- `data.items` — найденные объекты, при `PARTIAL` список неполный.
- `data.dataset_by_category` — ID снимков даже при пустой выдаче, `null` без снимка. Оба разреза доступности и снимков необязательны до v5.
- `counts_by_category` равен `null` для категории с `coverage != COVERED` или `completeness == PARTIAL`, иначе это число объектов в наборе. `data.count` считает уникальные ID, при любом неизвестном количестве возвращает `null`.
- `data.official_stop_summary` — `found_count`, `source_without_coordinates` (≥0|null) и `excluded_outside_scope?` (≥0, не больше source_without_coordinates): отбор круга, исходные и исключённые негеокодированные записи. [Семантика](../data/transport-import.md#подпись-найденного-количества).
- `count: 0` при `COVERED` — «в используемом наборе найдено 0»; при `UNKNOWN` полноте это не «объектов нет».
- Отсутствие/отказ источника даёт категории UNKNOWN/count=null, сохраняя остальные. Без готовых категорий блок `ERROR` при ошибке, иначе `UNAVAILABLE / POI_SNAPSHOTS_UNAVAILABLE`. Другие блоки независимы.
- Площади, доли круга и рейтинг здесь не возвращаются. Парк/сквер не равен растительной территории.

[Общепит и цены](dining.md).

## 6. Блок `satellite`

NDVI и разница между датами не показывают процент растительности и не доказывают её изменение. Нет runtime/pin — `UNAVAILABLE/SATELLITE_NOT_CONFIGURED`, недоверенный каталог — `UNAVAILABLE/SATELLITE_CATALOG_UNTRUSTED`, отказ чтения — `ERROR/SATELLITE_READ_FAILED` (только `satellite`, с повтором блока). data=null при отказе; coverage/completeness всегда null. POI/air независимы; READY допускает [].

`data`: method/mask/legend versions, catalog/source-index hashes, legend, delivery_status и:

| Поле | Смысл |
|---|---|
| `available_dates` | Пригодные для круга date/release_id/manifest_sha256/scenes/warnings/limitations. |
| `releases[]` | Все даты с status/reason/coverage/mean_ndvi/mean_ndvi_reason, теми же provenance и ограничениями. |
| `coverage.ndvi_band_pixels` | Пять счётчиков пригодных пикселей по [диапазонам NDVI](../frontend-structure.md#спутниковые-слои-и-даты). Сумма равна `usable_pixels`. В старых ответах поле необязательно. |
| `scenes[]` | Все составляющие: scene_id/product_uri/tile/platform/baseline/datatake, acquired_at_catalog/acquired_at_granule UTC; общей выдуманной сцены нет. |
| `selected` | Запрошенная строка releases + `layers`. Нет даты — DATE_NOT_SELECTED; нет её в каталоге — DATE_NOT_IN_CATALOG; coverage/mean_ndvi=null с причиной. API не выбирает дату. Неверный формат — 422. |
| `layers` | MapLibre raster descriptors true-color/ndvi выбранной даты/выпуска. Допустимы при `NO_USABLE_NDVI` и `NO_GEOGRAPHIC_DATA` при наличии подготовленных пикселей и доставки. Без пикселей или доставки — null. |
| `recommended` | Только без даты при непустом `available_dates`. Последняя пригодная `date` и её `layers` либо `layers: null` без доставки. Показатели берутся из `releases` того же ответа. Эхо `date` остаётся null. |
| `ndvi_rasters[]` | Пары `date` и `raster` для доступных дат с доставкой NDVI. Шторке нужны оба слоя. Отказ доставки не отменяет расчёт. |
| [`ndvi_pair`](../data/ndvi-comparison.md) | Карты классов и площади для выбранной пары. |
| `date_comparisons[]` | До 15 уникальных пар доступных дат одного круга на общей сетке. `earlier` раньше `later`. При исчерпании бюджета сравнения массив пуст, результаты отдельных дат сохраняются. |

`common_pixels` — число пикселей, пригодных в обе даты. `common_fraction` — их доля от `circle_pixels`. Только по этим пикселям вычисляются `earlier_mean_ndvi`, `later_mean_ndvi` и `delta_ndvi` (позднее среднее минус раннее до округления). Без пересечения обе средние и разница равны `null`. При пересечении нулевая разница допустима. Отсутствие пары означает недоступность расчёта.

Автовыбор использует `recommended` без второго POST. Для старого ответа без рекомендации клиент запрашивает последнюю пригодную дату отдельно. [Выбор дат и шторка](../frontend-structure.md#спутниковые-слои-и-даты).

Знаменатель — круг native-центров 10 м EPSG:32646 через PostGIS, не точный geography-контур. `source_footprint_fraction` — объединение футпринтов, `prepared_fraction` — target, `geographic_fraction` — ненулевые исходные данные, `usable_fraction` — допустимый NDVI. Доли независимы от городских. Coverage: *_pixels, circle_pixels, outside_rectangle_pixels, inside_rectangle_outside_target_pixels, reason_counts/source_pixels. Overlap один раз; краевой пиксель неизвестен.

Ноль NDVI допустим. Нет подготовленных/географических/пригодных данных — UNAVAILABLE с NO_PREPARED_DATA/NO_GEOGRAPHIC_DATA/NO_USABLE_NDVI, среднее null с причиной. UI показывает причину, доступные слои или отдельный отказ доставки. Повреждение блока — SATELLITE_RELEASE_UNTRUSTED, coverage/среднее null; бюджет — READ_BUDGET_EXCEEDED. Остальные даты и статус каталога сохраняются.

`EARLY_SPRING_SNOW` для 07.05.2024: снег запада и ранняя фенология, не летнее состояние; [метаданные](../../config/satellite/catalog-metadata.json) закреплены по hash manifest. ndvi-fixed-v2 общая; отказ доставки сохраняет аналитику. Порча PNG проверяется при чтении.

POST сохраняет no-store/no-referrer и безопасные ошибки/логи. [Reader](../data/satellite.md#серверное-чтение-а101); [same-origin PNG XYZ, бюджеты, pins и отдельная активация](../data/satellite.md#доставка-и-активация-а102).

## 7. Блок `air`

[А12](../data/air.md#обновление-и-хранение-а12) читает локальный снимок станций КНЦ СО РАН / air.krasn.ru, проект 9. `coverage: null`, `completeness.status: UNKNOWN`. Если блокировка публикации длится дольше 50 мс, выпуск отсутствует или повреждён, блок возвращает `UNAVAILABLE/AIR_SOURCE_UNAVAILABLE` с `data: null`. POI и спутник независимы.

`data`: `snapshot_version` (SHA-256 готового manifest), `window_raw` (до 168 часов, `begin_inclusive` и `end_exclusive`), `last_success_at` (UTC), `last_observed_at_raw` (исходное время последней строки или `null`, включая строки с пустым значением). `last_numeric_observed_at_raw` — последний исходный час с числовым PM₂.₅ хотя бы у одной станции выпуска, включая ноль. Если числовых наблюдений нет, поле равно `null`. `timezone` и `utc_offset` равны `null`, `time_reason: SOURCE_TIMEZONE_UNCONFIRMED`. `freshness: UNKNOWN`, `scope: STATION_OBSERVATIONS`, `indicator: pm2_5`, `unit: µg/m³`, `aggregation: hourly`.

`stations`: `id`, `name`, `source: air.krasn.ru/project/9`, `status: UNKNOWN`. Проверенные позиции имеют `lon`, `lat`, `crs: EPSG:4326`, `coordinate_provenance: {raw_file, source_id}` и `coordinate_reason` для [А11](../data/air.md#основание-для-маркеров-и3) или [пилота А12](../data/air.md#пробный-выпуск-а12). Иначе координаты и CRS — `null` с `SOURCE_DATUM_CRS_UNCONFIRMED` или отсутствуют. `distance_m` — метры по прямой от точки анализа (PostGIS geography) или `null`. Сортировка по возрастанию, `null` в конце.

Группы `selected` и `unlocated`, `selected`, `counts` и `missing_selected_ids` отражают явный выбор ID. `history` содержит статус `AVAILABLE|UNAVAILABLE`, фактические `first_observed_at_raw` и `last_observed_at_raw`, `row_count`, `null_values`, `missing_hour_bins` и `reason`. `latest` — последняя строка или `null`.

Почасовые GET возвращают метаданные версии сводки, `source` и [часовые строки `rows`](../data/air.md#часовые-строки-http).

- `/api/v1/air/snapshots/{snapshot_version}/stations/{station_id}/history` — `station_id` и строка на каждый час окна. Неизвестная станция — `404 AIR_STATION_NOT_FOUND`. В коротком окне проверенный ряд PM₁₀ (`pm10_rows`) совпадает с основным по часам, присутствию строк, единице и агрегации. Сбой PM₁₀ сохраняет основной ряд.
- `/api/v1/air/snapshots/{snapshot_version}/hour?observed_at_raw=…` — исходный час и строка на каждую станцию. Неверный час — `422 AIR_INVALID_HOUR`, час вне окна — `422 AIR_HOUR_OUTSIDE_WINDOW`.

[Архив](../data/air.md#почасовой-архив-станции) — `?period=30d-hourly`, [средние](../data/air.md#дневная-история-http) — `?period=30d`.

При `409 AIR_SNAPSHOT_CHANGED` клиент [один раз обновляет сводку](../frontend-structure.md#станции-и-история-воздуха) для всех запросов. Повторный конфликт требует ручного обновления. Недоступный выпуск — `503 AIR_SOURCE_UNAVAILABLE`. GET используют `no-store` и `no-referrer`.

## 8. Независимость и поздние ответы

1. Подтверждение адреса/здания или точки запускает независимые POST к одному endpoint, каждый с `blocks:[один блок]`, своими `loading`/`error`/`retry`, AbortController/epoch/таймаутом. POI показывается по своему ответу, не ждёт air/satellite. Пакетный API сохранён, но один JSON не даёт поэтапной доставки и для независимой загрузки UI не используется.
2. Ошибка/повтор затрагивают только свой блок. Неожиданный отказ resolver/круга — 503 `SERVICE_UNAVAILABLE` данного запроса; предметные 404/503 адреса сохраняются. Бюджет А7: в транзакции resolver/круга `statement_timeout=2s`, `lock_timeout=500ms`; до трёх предметных SELECT (снимок адресов, объект, круг), без сетевых providers. Настройки локальны транзакции и снимаются при commit/rollback. Nginx: connect 2s, read 15s; read timeout ограничивает ожидание upstream, не гарантирует остановки PHP. Подключение к БД зависит от конфигурации соединения; общего wall-clock deadline PHP этот срез не добавляет. Клиент ждёт каждый блок не более 20s, различает timeout/cancel и не повторяет запрос при тайм-ауте. Бюджеты спутникового provider — §6, воздуха — в [описании хранения](../data/air.md#обновление-и-хранение-а12); abort fetch не гарантирует остановки сервера.
3. Каждый HTTP-запрос фиксирует свой снимок с версией данных и `calculated_at`. Смена координат того же адресного ID сбрасывает круг и зависимые результаты. При `ADDRESS_POINT_CHANGED` явный повтор любого блока заново запрашивает все включённые блоки этого места.
4. Место задаёт все блоки. Подтверждение радиуса обновляет POI и включённый спутник. До ответа POI прежний контур помечен. Дата меняет только спутник, станции — воздух. Поздний ответ воздуха не меняет контур. [Состояния](../frontend-structure.md#аналитическое-состояние).
5. Запуск, повтор и инвалидация меняют epoch только затронутого блока. Отмена сразу завершает ожидание на клиенте. Ответ принимается при совпадении эха (§3), epoch и зависимостей, поэтому А→Б→А отбрасывает старый ответ А. Смена даты с D1 на D2 сохраняет ожидающий POI с D1.
6. Хранение/обмен и восстановление после reload/Back/Forward не реализованы: решение владельца открыто. Новый ввод живёт только в памяти экрана; URL с координатами не создаётся, старые ссылки/records не мигрируются. Сервер результаты не хранит.
7. Сеть, таймаут, 429, 422, 404/503 адреса и предметные `ERROR`/`UNAVAILABLE` различаются в клиенте. Для этих отказов повтор ручной.

## 9. Совместимость

| Существующее | Что сохраняется |
|---|---|
| `GET /api/v1/addresses/{id}/profile` | Полный профиль, шесть блоков, 300/500, default 500, `scope=selected` v1, поля/ошибки. Новый контракт его не меняет. |
| `GET /api/v1/addresses/{id}` | Resolver, 404/503, `resolver_version: 1`, `selected_profile_version: 1`; новая capability не требуется. |
| `/api/v1/transport/analysis`, `/api/v1/trips/analyze`, `/api/v1/addresses/search`, `/api/v1/addresses/resolve-point` | Прежние методы, параметры, лимиты и ответы. Официальные остановки остаются отдельным источником. |
| URL `/?lon=…&lat=…&radius_m=300|500`, `/address/{id}?radius_m=300|500` | Старые страницы удалены; query/fragment не восстанавливаются, отдельные URL перенаправляются на `/`. В API `radius_m=1000` в старом профиле по-прежнему 422. |
| Типы `AddressProfile`, `SelectedAddressProfile`, `TransportAnalysis`, `SpatialCoverage` | Не ослабляются до optional-полей и не переиспользуются как новый контракт. Новые типы — отдельные. |
| Ссылки и результат | Ссылка не является снимком анализа. Новый URL/состояние определяет А7; сервер результаты не хранит. |

Расчёт использует только `POST /api/v1/place-analysis`; [адрес-ориентир точки](point-address.md#внешний-ориентир-г5) независим. Он не делает fallback на старый профиль при 404/422/503 и не отправляет 1000 м в старый endpoint. Если новый endpoint недоступен, UI показывает причину, старые серверные API сохраняются.

## 10. Синтетические примеры

Два вымышленных входа, не runtime:

```json
{"place":{"kind":"address","address_id":"osm:way:1"},"radius_m":300,"blocks":["poi"]}
```

```json
{"place":{"kind":"point","lon":92.9,"lat":56.0},"radius_m":500,"blocks":["poi"]}
```

Для точки ещё два POST — с `blocks:["satellite"]` и `blocks:["air"]`. Поля — §3–7, повторы — §8.

## 11. Файлы реализации и оставшаяся работа

### 11.1. Backend

Вход (§2–4) — `routes/api.php`, `LimitPlaceAnalysisRequest`, `PlaceAnalysisRequest`, `PlaceAnalysisController` и `PlaceAnalysisService`. Ограничения HTTP — `bootstrap/app.php` и `docker/nginx/nginx.conf`. Покрытие grocery проверяет `GroceryPoiProvider` через `DatasetCoverage`.

### 11.2. Frontend

В `resources/js` формат и эхо проверяет `api/placeAnalysis.ts`, запросами (§8) управляет `composables/usePlaceAnalysis.ts`. До выбора места метки нет. `PlaceAnalysisMap` получает серверный контур, bbox и описания слоёв TCI/NDVI. [Структура экрана](../frontend-structure.md).

### 11.3. Проверки

[Матрица и команды](../testing.md). В `tests/Feature` проверяются вход, ошибки и независимость блоков. В `tests/Integration/PlaceAnalysisTest.php` — круги 200 и 1000 м, тайм-аут SQL и восстановление настроек в `web_gis_test`. Защита Nginx — `tests/security/test_nginx_privacy.py`.

Клиентские контракты и поздние ответы — `tests/frontend/place-analysis-{api,state}.test.mjs`. Сценарии экрана, повторов и смены дат — `tests/browser/place-analysis*.spec.mjs`.

## 12. Ограничения и открытые вопросы

- **POI:** А8 принят владельцем. Польза проверяется отдельно.
- **Спутники.** Даты зависят от активного каталога. Сезон и условия съёмки влияют на разницу NDVI (§6).
- **А11/А12:** часовой пояс, QC, история оборудования/координат, полный ряд и стабильность ID. `timezone: null`/`qc: UNKNOWN` обязательны, пока это не подтверждено.
- **Хранение и восстановление:** ввод хранится в памяти страницы. Обмен, URL и восстановление после reload/Back/Forward требуют решения владельца. Сквозная приёмка текущего экрана зафиксирована в [А13](../plans/roadmap.md#а13-приёмка-текущего-экрана).
- **Производительность:** число дат/станций ограничивают А10/А12; тяжёлая raster/GIS-обработка в HTTP запрещена. 5 станций и 5 км — стартовые технические значения, не обещание полной сети.
- **Пользовательская польза** не подтверждена; контракт не является продуктовым доказательством.
