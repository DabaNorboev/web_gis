---
status: current
updated: 2026-12-21
verified: not verified
---

# Локальный запуск геокодирования

[К основному документу](runbook-local.md)

## PHP runtime с c-ares

`docker/php/Dockerfile.cares` — отдельный кандидат для внешнего геокодирования; штатный `Dockerfile` и Compose пока используют прежний runtime. Основа — официальный PHP 8.4.27 FPM / Alpine 3.24.4, закреплённый digest; пакетный libcurl 8.23.0 / c-ares 1.34.9, без собственной сборки curl. Composer также закреплён digest. Переход glibc → musl требует [проверок runtime](testing.md#внешний-поиск-г3); набор расширений сохраняется, полные ICU-данные и Python 3 для `air:refresh` установлены явно. Сборка проверяет стандартные модули Python (`fcntl`, `sqlite3`, `ssl`, `urllib.request`) от пользователя `www`; дополнительные pip-пакеты не нужны. DNS/transfer-бюджеты и runtime guard приложения не меняются.

Сборка кандидата с новым тегом:

```bash
candidate="placelens-php:cares-$(date +%Y%m%d%H%M%S)"
docker build -f docker/php/Dockerfile.cares \
  --build-arg UID="$(id -u)" --build-arg GID="$(id -g)" \
  -t "$candidate" docker/php
python3 -B tests/environment/check_geocoding_runtime.py --image "$candidate"
```

Приёмка 2026-11-15: отдельная сборка с использованием Docker cache дала `sha256:cb05e153e4987a356a4a5f90b279ade9580671dbad440251093cf4735351005d` (`linux/amd64`). PHP `curl_version()` подтвердил libcurl 8.23.0 / c-ares 1.34.9 / OpenSSL 3.5.9; PHP 8.4.27. CLI/backend/state/FPM прошли; результаты и границы — [testing](testing.md#внешний-поиск-г3). Локальная активация выполнена через явный override: [Г5](#локальное-геокодирование-г5); основной Compose сохраняет прежний default runtime.

Повторную сборку делать с новым тегом, сохраняя принятый image ID. APK-репозитории обновляются: digest фиксирует основу, но не все будущие пакеты `apk add`; manifest стенда фиксирует фактический состав. Для использования ровно проверенного runtime сохранять готовый образ по его ID (`docker image save` при переносе), а новую сборку принимать заново. Не заменять версии PHP/curl/c-ares или digest без проверки PHP `curl_version()` и стенда.

13.12.2026 в локальном override активирован образ ниже. Проверены `/up`, анализ двух точек и Artisan с Python на временном выпуске. Рабочий каталог воздуха в PHP доступен только для чтения.

Стенд 05.12.2026 проверил группы air/CLI/backend/state/FPM на кандидате `sha256:a18ae5aeab955a767fdff48b80da85db6b6eaea76676f851e2b2d2362a2e8ec5`.

```yaml
image: placelens-php:cares-env01-20261204
build: !reset null
```

Убедиться, что tag указывает на принятый image ID, сохранить локальную конфигурацию/сведения о текущем образе по правилам существующей активации ниже, затем:

```bash
docker compose config --quiet
docker compose up -d --no-deps --no-build --wait --wait-timeout 90 php nginx
docker compose exec php php -r 'echo PHP_VERSION,"\n"; $v=curl_version(); echo $v["version"]," / c-ares ",$v["ares"],"\n"; exit(empty($v["ares"]) || !($v["features"] & CURL_VERSION_ASYNCHDNS));'
docker compose exec -T --user www php python3 -B scripts/air/refresh.py --help
```

`--no-build` активирует именно принятый образ; Compose сохраняет текущие environment/mounts/command/healthcheck, Nginx пересоздаётся при замене PHP, чтобы обновить адрес FPM. Перед этим отдельно проверить и согласовать текущее содержимое `docker/nginx/nginx.conf`: пересоздание прочитает в том числе подготовленные правки Г3. Проверить `/up` и независимый анализ точки в текущем окружении. Переключение runtime не настраивает ключ/`GEOCODING_ENABLED`, не применяет миграции и не разрешает реальный Geoapify; эти шаги остаются отдельной активацией внешнего поиска.

## Локальное геокодирование Г5

Локальная активация 2026-11-15: http://localhost/analysis, Geoapify Free, image `sha256:cb05e153e4987a356a4a5f90b279ade9580671dbad440251093cf4735351005d`, PHP 8.4.27 / libcurl 8.23.0 / c-ares 1.34.9 через рабочий FPM, www UID/GID 1000. Применена только миграция `2026_11_15_000001_create_geocoding_state` к установленной рабочей БД `db`; Nginx использует privacy-конфигурацию. Assets — manifest/build, Vite не используется, `public/hot` сохранён. Основной Compose и `.env` не менялись.

Выделенный приватный helper `data/local/geocoding-g5/compose.py` читает только `GEOAPIFY_API_KEY` из разрешённого владельцем файла, передаёт значение окружению Compose и PHP и применяет только явно заданный override `data/local/geocoding-g5/compose.yml`. Другие ключи не загружаются; ключ не записан в override, сборку или свидетельства. Приватный каталог не переносится с Git checkout. На ноутбуке с двумя датами используется [локальная конфигурация для обычного Compose](runbook-local.md#локальные-спутники-рабочая-активация). Для другого экземпляра с актуальными путями и pins в `.env` исходная команда Г5 выглядит так:

```bash
python3 data/local/geocoding-g5/compose.py up -d --no-deps --no-build --wait --wait-timeout 90 php node nginx
```

Обычный запуск на ноутбуке использует отдельный локальный override с теми же настройками Г5. Исходный helper по-прежнему читает ключ из приватного файла при каждом запуске. Проверять Compose через `docker compose config --quiet`. Полный вывод конфигурации или окружения контейнера может содержать ключ.

Владелец подтвердил тариф Free и разрешил до 20 внешних обращений на эту приёмку. [Официальные тарифы](https://www.geoapify.com/pricing/) допускают 3000 credits/сутки и 5 requests/s; [условия](https://www.geoapify.com/terms-and-conditions/) и [геокодирование](https://www.geoapify.com/geocoding-api/) допускают хранение результатов с требуемой атрибуцией. Внутренние 2000 попыток/сутки и интервал стартов 500 мс сохранены; остаток общего бюджета аккаунта отдельно не подтверждён. UI показывает Geoapify и OpenStreetMap attribution; наблюдение/точность не выдумываются.

Резервная копия перед активацией: `data/backups/geocoding-g5-2026-11-15-01/`; конкретный возврат — её `RETURN.md` и `rollback.compose.yml`. Сохранены конфигурация/`.env`, прежняя `public/build`, `public/hot`, исходный diff/untracked и полный pg_dump; SHA-256 и читаемость архивов/оглавления дампа проверены, восстановление не репетировалось. Не применять полный архив поверх checkout или полный дамп поверх живой БД. При возврате только PHP/node/nginx переключаются на прежний runtime/dev; геокодирование отключается, новые таблицы сохраняются, остальные данные и исходники не откатываются. Спутниковые mounts/pins и количества POI проверены неизменными.

Рабочие проверки и ограничения на момент активации — [Г5 testing](testing.md#локальная-проверка-г5). Приёмка экрана с двумя режимами описана в [Г6.4](runbook-local.md#локальная-активация-г64).
