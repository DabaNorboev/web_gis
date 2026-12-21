---
status: current
updated: 2026-12-21
verified: not verified
---

# Подготовка воздуха и спутниковых данных

[К основному документу](testing.md)

## Python runtime: воздух

CI-job `python-runtime` проверяет воздух со стандартной библиотекой Python 3 на Linux:

```bash
python3 -B -m unittest discover -s tests/air
```

Воздух использует синтетический транспорт, временные каталоги/SQLite и закреплённые fixtures из `tests/Fixtures/air`. Рабочие данные, внешние API, Docker, БД и routing-сервисы не нужны; `-B` запрещает запись bytecode. Ошибка unittest завершает соответствующий CI-шаг с ошибкой. Вызов `publish-fixture` из PHP проверяет интеграцию, но не заменяет Python suites. Каталоги acceptance/experiments целиком не запускаются.

## Спутниковая офлайн-подготовка А9.1

CI-job `osm-preparation` запускает **весь** `tests/etl`: OSM/PBF и спутниковые fixtures в одном `docker/etl`-образе. Базовый Python закреплён digest; `docker/etl/requirements.txt` фиксирует все Python-зависимости и hashes колёс CPython 3.12/Linux x86_64, включая numpy/rasterio/affine/shapely/Pillow и их зависимости. Существующие OSM pins не изменяются; ignored `data/reports/.../python-libs` не нужны. Сборка получает пакеты по сети; тестовый контейнер сети не имеет:

```bash
docker build -t web-gis-osm-etl:ci docker/etl
docker run --rm --network=none --memory=1g --cpus=2 \
  --user "$(id -u):$(id -g)" -v "$PWD:/work:ro" \
  web-gis-osm-etl:ci python -m unittest discover -s tests/etl -v
```

CI-job `documentation-and-environment` выполняет `python3 -B scripts/check-docs`, регрессии `python3 -B -m unittest discover -s tests/docs -v` и `python3 -B -m unittest discover -s tests/environment -v`. Последние требуют Docker Compose CLI и POSIX shell, но не Docker daemon/БД/volumes: чистые временные конфигурации проверяют базовый режим без satellite-данных, persisted dev/build, read-only mounts и `create_host_path: false`; настоящий PHP startup-script со stub финального server exec проверяет выбор профиля PHP-FPM, полноту четырёх параметров и формат pins. Compose config не проверяет существование каталогов: реальный отказ bind отдельно проверяется с daemon. Никакая из этих команд не запускает рабочий стек. Выбор Laravel manifest при существующем hot и устаревшем config проверяет `docker compose exec -T php php vendor/bin/phpunit tests/Feature/FrontendAssetsModeTest.php` (synthetic manifest/hot во временном каталоге, без БД).

При изменении запуска дополнительно проверить изолированный стек без ignored-конфигурации/спутников и рабочих volumes: HTTP `UNAVAILABLE / SATELLITE_NOT_CONFIGURED`, dev/build и restart Node, отказ несуществующего явного bind без создания каталога. Затем в разрешённом локальном экземпляре — HTML и каждый опубликованный asset, спутниковый POST и PNG, сохранность POI и прежней сборки; режимы/команды — в [runbook](runbook-local.md#выбор-frontend-assets). Config-тесты не заменяют эти HTTP-проверки. Не запускать миграции/импорты ради smoke; одноразовая БД стенда изолируется от рабочей.

Синтетические GeoTIFF/XML/proof только во временном каталоге: offset/формула, DN1/nodata/SCL/приоритеты, нечётное смещение nearest 20→10 м, сетки, прозрачность, полигональное покрытие, hashes и отказ перезаписи/изменённых входов. Для native-вырезок проверяются оконный proof/scope/origin, полная JP2-сетка, DN-кодировка и точность XML-времени. Для индекса — чтение записанного рецепта независимо от форматирования входа, обязательные файлы, hashes, версии, общий extent, дубликаты и запрет перезаписи. Дополнительно проверяются все float32-границы легенды и соседние значения, scope оконного покрытия, полные знаменатели кругов внутри/на краю/снаружи, различие scene/prepared/usable, null без пригодных данных и допустимый нулевой NDVI. Это не реальные Sentinel-данные. Реальная проверка — отдельный запуск команды выпуска в **новый** каталог по закреплённым входам: hashes и identity, полное окно JP2/COG и независимая формула NDVI, повторное открытие outputs, время и размер. Нужны ignored-входы; отсутствие — блокер, не замена fixtures. Приложение, сеть, рабочая БД и public/build не используются.

## Изоляция спутникового ETL и загрузчик

Окружение и обёртка — в [основных инструкциях подготовки](data/satellite.md#окружение-и-запуск-подготовки). Целевой прогон **только fixtures**, без mounts experiments и data/reports, без исследовательского PYTHONPATH и внешней сети (локальный HTTP-сервер работает на loopback внутри контейнера):

```bash
docker run --rm --network=none --memory=1g --cpus=2 \
  --user "$(id -u):$(id -g)" \
  -v "$PWD/scripts:/work/scripts:ro" \
  -v "$PWD/tests/etl:/work/tests/etl:ro" \
  -v "$PWD/config/satellite:/work/config/satellite:ro" \
  -e PYTHONPATH= -e PYTHONNOUSERSITE=1 -e OPENBLAS_NUM_THREADS=1 \
  web-gis-osm-etl:ci python -B -m unittest discover -s tests/etl -p '*satellite*.py' -v
```

`test_satellite_fetch.py` проверяет локальные GET/HEAD/Range, отказ полного fallback, budgets, неполный HTTP-ответ, запрет перезаписи, size/hash и источник повторно используемого raw, повтор acquisition без новых запросов. `test_satellite_city.py` отдельно проверяет pinned `reuse_inputs` source/size/hash. Журнал ошибок не содержит текста сетевого исключения. Остальные спутниковые fixtures проверяют численные значения, маски, подбор, review, индексы, runtime и доставку на синтетических данных. Отсутствие рабочих импортов из experiments проверяется адресно в `scripts/satellite_city.py`, `scripts/satellite_fetch.py` и `scripts/*satellite*.py`; исключение исторических `python-libs` из списка артефактов подбора остаётся допустимым.

Этот прогон не является реальным воспроизведением Sentinel-выпусков и не подтверждает радиометрию шести дат в новом окружении. Реальное воспроизведение требует сохранённых pinned входов и отдельного разрешённого запуска в новые outputs; существующие выпуски и индексы ради fixtures не пересоздаются.

## Городской спутниковый выпуск А9.5

В изолированном runtime [городского контракта](data/satellite.md#первый-городской-выпуск-а95-schema-3): `scripts/satellite-python tests/etl/test_satellite_city.py -v` (synthetic GeoTIFF/XML, временные каталоги) и после изменения dispatch индекса `scripts/satellite-python tests/etl/test_satellite_index.py -v` для прежнего формата. Проверяются инвариантность к размеру блока, нечётная привязка SCL, геометрический overlap без выбора по качеству, единое происхождение каналов, target вместо bbox, неизвестная кодировка/смешанный проход/изменённый вход, неполный manifest и круги. Работа с fixtures не подтверждает реальную радиометрию.

Реальный прогон — новый каталог, собственные JP2/XML каждого продукта и потоковая проверка записанного выпуска через `--stage review`. `/usr/bin/time -f 'elapsed_seconds=%e max_RSS_KiB=%M'` измеряет внешний wall/RSS, внутренние metrics — обработку и Linux `getrusage` после импорта. Круги, стык, облачные исключения и изображения проверяются отдельно. Никакая команда не запускает API/БД и не активирует набор. Успешные неизменённые старые выпуски повторно не готовятся.

А9.6 дополнительно: `scripts/satellite-python tests/etl/test_select_satellite_city.py -v` проверяет год/сезонные окна, tileInfo identity старых STAC и отказ частичных HTTP-входов; городской набор проверяет шесть явных manifest и pinned reuse source/size/hash. Сохранённые выпуски 2026 повторно не готовятся; для нового индекса проверяются их assets/hashes и совместимость.
