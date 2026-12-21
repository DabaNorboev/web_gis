---
status: current
updated: 2026-12-21
verified: not verified
---

# Приёмка анализа места и источников

[К основному документу](testing.md)

## Повторная проверка анализа места

Для изменения интерфейса выбрать затронутые сценарии по [матрице](testing.md#выбор-по-изменению). Проверять [карту и панель](frontend-structure.md#карты-и-адаптивность) в обеих темах. Для 3D-зданий использовать штатный последовательный режим Playwright.

- **Карта.** Сменить выпуск между выбором станции и получением истории, в том числе дважды. Проверить отсутствие циклов и поздних ответов для прежней станции. На ширинах 320, 360, 390 и 768 px открыть меню в каждом положении панели и проверить попадание нажатий по ссылкам атрибуции. Пройти переходы «Что рядом» → NDVI → «Воздух» с ручным включением и отключением слоёв. При отказе подложки найти адрес и запустить новый анализ. Повтор загрузки карты должен сохранить камеру и результаты.
- **Выбор объекта.** Выбрать аптеку из группы, парк и станцию, затем вернуться к кругу. Маркер объекта отличается от центра анализа. Адрес, радиус и данные места не меняются при просмотре объекта. Контур парка не обозначается как вход.
- **Инфраструктура.** Проверить четыре категории, отсутствие объекта, отказ источника и неполное покрытие. Статистика зданий и сравнение мест не входят в сценарий.
- **Воздух.** Проверить начало включительно и конец исключительно для разных окон истории и карты, отсутствие архива и смену версии. Переключить 48 часов, до 7 дней и 30 дней, проверить нули, пропуски и синхронизацию выбранного часа с картой. Переключение вида на уже полученной истории не вызывает повторную загрузку. Повторить смену выпуска при открытой истории.
- **Снимок и NDVI.** Выбрать дату, проверить снимок, NDVI и легенду. Изменить радиус и убедиться, что слой снят до нового выбора даты. Проверить отсутствие подходящих сцен и поздний ответ.


## Acceptance и отчётность

Отчёт: команда, область/окружение, результат, пропуски/ограничения. Mocked browser не подтверждает GIS, старый протокол — текущую публикацию, localhost — физический телефон/screen reader. Lint/ссылки не проверяют поведение.

`home-mobile-navigation.spec.mjs` проверяет пустые настройки/восстановление, профиль до поездок, явную загрузку и частичный отказ, поздний ответ при редактировании, независимые позиции экранов, приоритет и потребление возврата, удаление цели, один MapLibre/отсутствие неявного fit/POST, breakpoint в обе стороны и интерфейсы. Последовательный visual case утверждает фактические 1440×900, 1280×720, 1280×560, 390×844, 320×740, 390×480; снимает три экрана и диалог, проверяет Tab/Escape, CSS zoom 200% в Chromium и reflow 640×360 для desktop 1280×720 при увеличении. Это не физические touch/экранная клавиатура или screen reader. Запускать вместе с home-workspace/trips/orientations/result-matrix/map-overview и interface-switch; снимки через outputPath не перезаписывают прежние свидетельства.

### Аптеки А8

[Аптечный контракт](data/osm-pharmacy.md): `test_prepare_osm_pharmacy.py` вместе с grocery проверяет полный geometry/scope и блокирующую диагностику relations. `PharmacyPoiTest` — только защищённая web_gis_test: независимые снимки/отказы/поздний rollback, ноль/partial, геометрия 200/1000, aliases и выбор категории для одного OSM ID. Опциональный `A8_PHARMACY_FILE` включает реальный локальный набор; `A8_PHARMACY_QA_DIR` пишет JSON только в новый каталог с fopen x, повторно туда не писать. Транзакции откатываются. `pharmacy-real-response.test.mjs` с этим QA-каталогом проверяет реальный TS runtime; `place-analysis-pharmacy.spec.mjs` — изолированные browser fixtures карты/списка и READY/UNAVAILABLE/ERROR. Рабочую БД, активный grocery и public/build эти проверки не меняют; рабочую активацию не подтверждают.

### Официальные остановки А8

[Контракт](data/transport-import.md#остановки-в-анализе-места-а8). `OfficialStopPoiTest` использует защищённую web_gis_test и откатывает транзакции, включает config-флаг только в тестах. Покрывает 200/1000, одноимённые разные ID, snapshot/source/coverage, честную неполноту негеокодированных записей и независимые отказы. Реальный CSV выбирается явно через `A8_OFFICIAL_STOPS_FILE`; `A8_OFFICIAL_STOPS_QA_DIR` пишет ответы/сверку только в новый каталог (fopen x; повторно не перезаписывать). `official-stops-real-response.test.mjs` с этим QA-каталогом проверяет настоящий TS runtime. `place-analysis-official-stops.spec.mjs` — browser fixtures карты/списка, источника/версии, нуля/PARTIAL/ошибки и других категорий. Существующие `OfficialStopsImportTest`/`TransportAnalysisTest` сохраняются; рабочая активация/API этими тестами не подтверждаются.

### Парки А8

[Проверки и эффекты](data/osm-parks.md#проверки-и-допуск): `ParkPoiTest` — web_gis_test, `A8_PARK_FILE` — реальный вход, `A8_PARK_QA_DIR` — только новый QA. ETL: `test_prepare_osm_parks.py`; runtime: `parks-real-response.test.mjs`; browser: `place-analysis-parks.spec.mjs`. Рабочая активация/public/build не меняются.


### Спутниковый HTTP и доставка А10.2

Fixtures (SQLite, временные каталоги; без рабочего импорта):

```bash
docker compose exec -T php php vendor/bin/phpunit tests/Feature/SatelliteProviderApiTest.php tests/Feature/SatelliteTileTest.php tests/Feature/PlaceAnalysisApiTest.php
# Закреплённый ETL-образ — как у подготовки satellite.
scripts/satellite-python tests/etl/test_prepare_satellite_delivery.py -v
```

Для проверки контракта PHP и TS задать `SATELLITE_API_FIXTURES_FILE` с путём к новому файлу в доступном обоим тестовым контейнерам временном каталоге. `SatelliteProviderApiTest` сохраняет тела пяти синтетических HTTP-ответов. `node --test tests/frontend/place-analysis-real-response.test.mjs` с тем же путём прогоняет их через клиентский валидатор и проверяет отказ при повреждённом URL тайла. `tests/browser/place-analysis-satellite.spec.mjs` проверяет состояния блока, доступность слоя и сохранение выбранного POI на offline-стенде.

Реальные PNG отдельно: `scripts/satellite-python tests/Satellite/check_delivery.py --delivery <delivery> --sha256 <delivery-pin> --index data/satellite/krasnoyarsk-2024-2026-city-v1.json --output <новый-файл.json>`. Проверяются все hashes/типы/alpha/палитра, независимые inverse-projected центры z13 и соответствие manifest даты; ETL/радиометрия заново не проверяются.

Реальный HTTP: `php tests/Satellite/check_http_satellite.php` в одноразовом `docker compose run --rm --no-deps -T ... php` с mounts `-v <runtime>:/satellite/runtime:ro -v <delivery>:/satellite/delivery:ro`; явно передать `APP_ENV=testing`, `APP_DEBUG=false`, `DB_CONNECTION=pgsql`, `DB_DATABASE=web_gis_test`, `DB_URL=`, `CACHE_STORE=array`, `SESSION_DRIVER=array`, четыре SATELLITE-переменные из [активации](data/satellite.md#доставка-и-активация-а102). Задать новые `SATELLITE_HTTP_REPORT` и `SATELLITE_HTTP_METRICS` в writable каталоге свидетельств. Harness проверяет существующие PostGIS guards/read-only mounts и запускает PHP HTTP server только на loopback:18765, затем останавливает его. Круги 200/1000 м, облака июня, край и пробелы внутри города сверяются с reader, PNG запрашиваются по выданным URL. Запросы с центром за сервисной границей возвращают 422 без блоков. Отчёты содержат synthetic case labels, ресурсы и coverage, без личных координат/тел запросов. Метрики PHP/RSS/rchar тестовые; Nginx/FPM/UI не проверяются.

Reader А10.1 проверяется отдельно при изменении чтения; HTTP-задача не требует повторения всего набора:

```bash
php vendor/bin/phpunit tests/Unit/SatelliteCatalogReaderTest.php
scripts/satellite-python tests/etl/test_prepare_satellite_runtime.py RuntimeTest -v
# В php-контейнере, только существующие guards web_gis_test:
SATELLITE_RUNTIME_SHA256=<pin> php vendor/bin/phpunit -c phpunit.postgis.xml tests/Satellite/SatelliteCircleProjectionTest.php
# Python-зависимости А9, новый output; читает releases и пишет свидетельства:
scripts/satellite-python tests/Satellite/check_real_satellite.py --runtime <runtime> --sha256 <pin> --output <новый-каталог>
```

### Плановое обновление и локальная история воздуха А12

Python использует подставной транспорт и временные каталоги. PHPUnit запускается в окружении с Python 3 и PDO SQLite, использует `sqlite::memory:` и свои временные деревья. Для проверки настоящих PHP-ответов в TypeScript нужен новый временный каталог, видимый из PHP и Node. При локальном PHP и Node в Compose путь PHP начинается с корня checkout, путь Node с `/var/www/html`.

```bash
python3 -B tests/air/test_import_snapshot.py -v
python3 -B tests/air/test_refresh.py -v
air_exchange=$(mktemp -d storage/framework/testing/air-a12.XXXXXX)
APP_CONFIG_CACHE="$PWD/$air_exchange/config.php" DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL= CACHE_STORE=array \
  AIR_API_TEST_EXCHANGE="$PWD/$air_exchange" php vendor/bin/phpunit --do-not-cache-result \
  tests/Feature/AirRefreshScheduleTest.php tests/Feature/AirSnapshotApiTest.php tests/Feature/PlaceAnalysisApiTest.php
docker compose exec -T --user node -e AIR_API_TEST_EXCHANGE="/var/www/html/$air_exchange" node \
  node --test tests/frontend/place-analysis-api.test.mjs tests/frontend/place-analysis-real-response.test.mjs tests/frontend/place-analysis-state.test.mjs tests/frontend/place-analysis-point-address.test.mjs
docker compose exec -T --user node node npm run typecheck
scripts/check-docs
git diff --check
```

На А11 сверяются 504 значения и исходных времён трёх станций, 10 нулей. Синтетика проверяет ноль, пустое значение, отсутствующую строку, неизвестные QC, время и CRS, повреждение, повтор, исправление, срок хранения, один активный процесс и сохранение истории при ошибке публикации. До и после сбоя ответы POI и satellite независимы, их providers подставлены в этом наборе. Управляемые часы проверяют включение, UTC-выражение и границу окна той же команды. Проверка не запускает рабочее расписание и не использует PostGIS. Для представления сводки есть сценарий выбора станции в `tests/browser/place-analysis-api.spec.mjs` с временной сборкой.

Регрессия publisher проверяет пропуск более старого окна даже при пропусках наблюдений в активном выпуске. После пропуска сохраняются версия, время последнего успеха, строки истории и просроченный выпуск. Следующее более новое окно успешно публикуется и запускает обычную уборку. PHPUnit проверяет сообщение Artisan о пропуске.

В том же прогоне проверяются общий час и дневная история. Для «30 дней» целевой тест выполняется в `AirSnapshotApiTest`; в Playwright используйте `place-analysis-api.spec.mjs --grep "daily history"`. PHP проверяет ноль, оба вида пропусков, окно, неверный параметр, смену версии и повреждённый выпуск. Файл `snapshot-hours.json` в `AIR_API_TEST_EXCHANGE` передаёт два реальных ответа PHP в TypeScript. Chromium с фикстурами проверяет выбор мышью, касанием и клавиатурой, состояние загрузки, поздний ответ старого выпуска, ручное обновление при 409 и сохранение места, радиуса, охвата карты и даты спутника.

22.11.2026 в локальной ветке прошли 26 Python-тестов воздуха, 173 стандартных PHP-теста (один пропущен), 251 frontend-тест (пять пропущены), typecheck и сборка во временный каталог. Прошли 84 браузерных проверки анализа и спутника и дополнительный сценарий выбора часа при 320×500. В HTTP-ядре Laravel с архивом А12 на чтение проверены первый и последний часы. По восемь значений совпали с историями соответствующих станций.

### Станции и график PM2.5 И3

`tests/browser/place-analysis-api.spec.mjs` проверяет выбор станций клавиатурой, ноль, два вида пропусков и доступ к таблице на экране 320×500. В тестах на смену станции и версии подставной транспорт игнорирует отмену и доставляет старый ответ после нового графика. При первом 409 проверяется однократное обновление сводки, при повторном — переход к ручному повтору с сохранением периода и положения карточки. Отдельно проверяются повтор GET при отказе ряда и сохранение готовых POI и спутникового наблюдения. Для проверки закреплённого А11 передать браузерному стенду `AIR_API_TEST_EXCHANGE` из прогона А12 выше. Сценарий использует сводку и три ряда из PHP. Он проверяет скрытие станций на вкладке «Растительность» и их появление на вкладке «Воздух», сверяет положение всех маркеров, включая станцию за кругом, проверяет один и тот же ID и версию при выборе с карты и из списка, сохранность POI и спутника, 168 часов, фактический период и числовой ноль. В синтетическом сценарии со сменой станции поздний ответ приходит после выбора другой станции на карте. Станция с неизвестными координатами участвует только в списке. Проверка диапазонов сверяет 48 последних часов окна и полный архив, полноту, последнее числовое значение (в том числе ноль перед пропусками), ряд без чисел и оба вида пропусков. На десктопе и ширине 320 px она переносит карточку между панелями, проверяет отсутствие горизонтальной прокрутки, сохранение станции и диапазона, отсутствие повторного GET.
