<?php

namespace App\Services\Air;

use App\Services\Analysis\BlockProvider;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use DateTimeZone;
use JsonException;
use RuntimeException;

class AirProvider implements BlockProvider
{
    private const SOURCE = 'air.krasn.ru/project/9';

    private const A11_POSITIONS = [
        '3846' => [92.910795, 56.024966],
        '3858' => [92.97329, 56.01204],
        '4228' => [92.943622, 56.022003],
    ];

    private const A12_ADDITIONAL_POSITIONS = [
        '3837' => [92.762222, 55.986571],
        '3841' => [92.886663, 56.032797],
        '3847' => [92.70456, 56.07743],
        '3849' => [93.0148, 56.0878],
        '3851' => [92.854022, 55.976276],
        '3853' => [92.76537, 56.0293],
        '3854' => [92.677273, 55.978387],
        '3855' => [92.86059, 56.02562],
        '3856' => [93.084937, 56.081751],
        '3859' => [92.958275, 55.994686],
        '3915' => [92.843109, 56.066574],
        '4324' => [92.82215, 55.99284],
        '4325' => [92.871068, 56.018823],
    ];

    public function __construct(private AirStationDistances $distances, private AirSnapshotFiles $snapshots) {}

    public function isConnected(): bool
    {
        $root = config('air.root');

        return is_string($root) && str_starts_with($root, '/') && is_readable($root.'/active.json');
    }

    public function fetch(array $request, array $area): array
    {
        return $this->analyze($request['stations']['selected_ids'] ?? [], $area['center'], $request['stations']['radius_m'] ?? 5000);
    }

    public function analyze(array $selectedIds, array $point, int $radius = 5000): array
    {
        $release = $this->isConnected() ? $this->read() : null;
        $message = $release === null
            ? 'Проверенный локальный выпуск наблюдений недоступен.'
            : 'Полнота сети и актуальность наблюдений неизвестны.';
        $data = null;
        if ($release !== null) {
            $stations = [];
            foreach ($release['stations'] as $station) {
                $id = $station['station_id'];
                $coverage = $release['coverage'][$id];
                $selected = in_array($id, $selectedIds, true);
                $stations[] = [
                    'id' => $id, 'name' => $station['name'], 'source' => self::SOURCE,
                    'selected' => $selected,
                    'status' => 'UNKNOWN',
                    'history' => [
                        'status' => $coverage['row_count'] ? 'AVAILABLE' : 'UNAVAILABLE',
                        'first_observed_at_raw' => $coverage['first_observed_at_raw'],
                        'last_observed_at_raw' => $coverage['last_observed_at_raw'],
                        'row_count' => $coverage['row_count'], 'null_values' => $coverage['null_values'],
                        'missing_hour_bins' => $coverage['missing_hour_bins'],
                        'reason' => $coverage['row_count'] ? null : 'SOURCE_ROW_MISSING',
                    ],
                    'latest' => $release['latest'][$id] ?? null,
                ] + $this->mapPosition($station, $release['station_catalog']);
            }
            $stations = $this->distances->nearestFirst($stations, $point);
            // Keep the full release for hourly validation. Only selected stations bypass the search radius.
            $nearest = null;
            $counts = ['selected' => 0, 'unlocated' => 0, 'nearest' => 0, 'other' => 0, 'outside' => 0];
            foreach ($stations as &$item) {
                $distance = $item['distance_m'];
                $item['group'] = match (true) {
                    $item['selected'] => 'selected',
                    $distance === null => 'unlocated',
                    $distance > $radius => 'outside',
                    $distance === ($nearest ??= $distance) => 'nearest',
                    default => 'other',
                };
                $counts[$item['group']]++;
            }
            unset($item);
            $ids = array_column($stations, 'id');
            $data = $this->metadata($release) + [
                'last_numeric_observed_at_raw' => $release['last_numeric_observed_at_raw'],
                'stations' => $stations, 'missing_selected_ids' => array_values(array_diff($selectedIds, $ids)),
                'counts' => $counts,
            ];
        }

        return [
            'status' => $data === null ? 'UNAVAILABLE' : 'READY',
            'code' => $data === null ? 'AIR_SOURCE_UNAVAILABLE' : null,
            'message' => $data === null ? $message : null,
            'data' => $data, 'coverage' => null, 'completeness' => ['status' => 'UNKNOWN', 'reason' => $message],
            'calculated_at' => CarbonImmutable::now('UTC')->toISOString(),
        ];
    }

    private function mapPosition(array $station, ?string $catalog): array
    {
        $id = $station['station_id'];
        $position = [$station['lon'] ?? null, $station['lat'] ?? null];
        $positions = $catalog === 'raw/project.json'
            ? self::A11_POSITIONS + self::A12_ADDITIONAL_POSITIONS
            : self::A11_POSITIONS;
        if ($catalog !== null && $position === ($positions[$id] ?? null)
            && ($station['source'] ?? null) === self::SOURCE
            && ($station['coordinate_source'] ?? null) === $catalog
            && ($station['coordinate_source_id'] ?? null) === (int) $id) {
            return [
                'lon' => $position[0], 'lat' => $position[1], 'crs' => 'EPSG:4326',
                'coordinate_reason' => $catalog === 'raw/project.json'
                    ? 'A12_PILOT_OPERATOR_MAP_INTERPRETATION'
                    : 'A11_OPERATOR_MAP_INTERPRETATION',
                'coordinate_provenance' => ['raw_file' => $catalog, 'source_id' => $id],
            ];
        }

        return ['lon' => null, 'lat' => null, 'crs' => null, 'coordinate_reason' => 'SOURCE_DATUM_CRS_UNCONFIRMED'];
    }

    public function history(string $version, string $id): array
    {
        $release = $this->read($version, $id);
        if ($release === null) {
            return ['code' => 'AIR_SOURCE_UNAVAILABLE'];
        }
        if ($release['snapshot_version'] !== $version) {
            return ['code' => 'AIR_SNAPSHOT_CHANGED'];
        }
        if (! isset($release['coverage'][$id])) {
            return ['code' => 'AIR_STATION_NOT_FOUND'];
        }

        $rows = [];
        $window = $release['window_raw'];
        $end = $this->sourceHour($window['end_exclusive']);
        for ($hour = $this->sourceHour($window['begin_inclusive']); $hour < $end; $hour = $hour->modify('+1 hour')) {
            $time = $hour->format('Y-m-d H:i:s');
            $rows[] = $release['series'][$time] ?? $this->observation($time, null, false);
        }

        $data = $this->metadata($release) + ['station_id' => $id, 'source' => self::SOURCE, 'rows' => $rows];
        $pm10 = $this->pm10Rows($release['pm10_source'], $id, $rows);

        return $pm10 === null ? $data : $data + ['pm10_rows' => $pm10];
    }

    public function archiveHistory(string $version, string $id, AirDailyHistory $archive, bool $hourly): array
    {
        $release = $this->read($version);
        if ($release === null) {
            return ['code' => 'AIR_SOURCE_UNAVAILABLE'];
        }
        if ($release['snapshot_version'] !== $version) {
            return ['code' => 'AIR_SNAPSHOT_CHANGED'];
        }
        if (! isset($release['coverage'][$id])) {
            return ['code' => 'AIR_STATION_NOT_FOUND'];
        }
        $data = $archive->read($version, $id, self::SOURCE, $release['window_raw']['end_exclusive'], $hourly);
        if ($data === null) {
            return ['code' => 'AIR_ARCHIVE_UNAVAILABLE'];
        }
        if ($hourly) {
            $result = $this->metadata($release) + ['station_id' => $id, 'source' => self::SOURCE];
            $result['window_raw'] = ['begin_inclusive' => $data['begin']->format('Y-m-d H:i:s'),
                'end_exclusive' => $data['end']->format('Y-m-d H:i:s')];
            $result['last_observed_at_raw'] = null;
            for ($hour = $data['begin']; $hour < $data['end']; $hour = $hour->modify('+1 hour')) {
                $time = $hour->format('Y-m-d H:i:s');
                foreach (['pm2_5' => 'rows', 'pm10' => 'pm10_rows'] as $indicator => $key) {
                    $row = $data['series'][$indicator][$time] ?? null;
                    $value = $row['value'] ?? null;
                    $item = $this->observation($time, $value === null ? null : (float) $value, $row !== null);
                    if ($row !== null && $value === null) {
                        $item['missing_reason'] = $row['field_present'] ? 'SOURCE_VALUE_NULL' : 'SOURCE_FIELD_MISSING';
                    }
                    if ($indicator === 'pm2_5' && $row !== null) {
                        $result['last_observed_at_raw'] = $time;
                    }
                    $result[$key][] = $item;
                }
            }

            return $result;
        }

        return [
            'snapshot_version' => $version, 'station_id' => $id, 'source' => self::SOURCE,
            'aggregation' => 'daily', 'unit' => 'µg/m³', 'minimum_hours' => AirDailyHistory::MINIMUM_HOURS,
            'days' => $data,
        ];
    }

    private function pm10Rows(?string $body, string $id, array $primary): ?array
    {
        if ($body === null) {
            return null;
        }

        try {
            $payload = $this->json($body);
            $sourceRows = $payload['data'] ?? null;
            if (! is_array($sourceRows) || ! array_is_list($sourceRows) || ($payload['status']['code'] ?? null) !== 1) {
                return null;
            }
            $readings = [];
            $numeric = false;
            foreach ($sourceRows as $row) {
                if (! is_array($row) || ! is_int($row['site'] ?? null) || (string) $row['site'] !== $id) {
                    continue;
                }
                $time = $row['time'] ?? null;
                $value = $row['pm10'] ?? null;
                if (! is_string($time)
                    || ($value !== null && ((! is_int($value) && ! is_float($value)) || ! is_finite($value) || $value < 0))) {
                    return null;
                }
                $value = $value === null ? null : (float) $value;
                if (array_key_exists($time, $readings) && $readings[$time] !== $value) {
                    return null;
                }
                $readings[$time] = $value;
                $numeric = $numeric || $value !== null;
            }
            if (! $numeric) {
                return null;
            }

            $rows = [];
            foreach ($primary as $row) {
                $time = $row['observed_at_raw'];
                $present = array_key_exists($time, $readings);
                if ($present !== $row['row_present']) {
                    return null;
                }
                $rows[] = $this->observation($time, $readings[$time] ?? null, $present);
                unset($readings[$time]);
            }

            return $readings === [] ? $rows : null;
        } catch (JsonException|RuntimeException) {
            return null;
        }
    }

    public function hour(string $version, mixed $literal): array
    {
        if (! is_string($literal) || ! preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:00:00\z/', $literal)) {
            return ['code' => 'AIR_INVALID_HOUR'];
        }

        try {
            $this->sourceHour($literal);
        } catch (RuntimeException) {
            return ['code' => 'AIR_INVALID_HOUR'];
        }

        $release = $this->read($version, observedHour: $literal);
        if ($release === null) {
            return ['code' => 'AIR_SOURCE_UNAVAILABLE'];
        }
        if ($release['snapshot_version'] !== $version) {
            return ['code' => 'AIR_SNAPSHOT_CHANGED'];
        }
        $window = $release['window_raw'];
        if ($literal < $window['begin_inclusive'] || $literal >= $window['end_exclusive']) {
            return ['code' => 'AIR_HOUR_OUTSIDE_WINDOW'];
        }

        $rows = [];
        foreach ($release['stations'] as $station) {
            $id = $station['station_id'];
            $rows[] = ['station_id' => $id] + ($release['series'][$id] ?? $this->observation($literal, null, false));
        }

        return $this->metadata($release) + ['observed_at_raw' => $literal, 'source' => self::SOURCE, 'rows' => $rows];
    }

    private function metadata(array $release): array
    {
        return [
            'snapshot_version' => $release['snapshot_version'], 'window_raw' => $release['window_raw'],
            'last_success_at' => $release['last_success_at'], 'last_observed_at_raw' => $release['last_observed_at_raw'],
            'timezone' => null, 'utc_offset' => null, 'time_reason' => 'SOURCE_TIMEZONE_UNCONFIRMED',
            'freshness' => 'UNKNOWN', 'scope' => 'STATION_OBSERVATIONS',
            'indicator' => 'pm2_5', 'unit' => 'µg/m³', 'aggregation' => 'hourly',
        ];
    }

    private function observation(string $time, int|float|null $value, bool $present): array
    {
        return [
            'observed_at_raw' => $time, 'observed_at_utc' => null, 'value' => $value, 'row_present' => $present,
            'missing_reason' => $present ? ($value === null ? 'SOURCE_VALUE_NULL_OR_ABSENT' : null) : 'SOURCE_ROW_MISSING',
            'qc' => 'UNKNOWN', 'qc_reason' => $present ? 'SOURCE_QC_NOT_PROVIDED' : 'SOURCE_ROW_MISSING',
        ];
    }

    private function read(?string $version = null, ?string $stationId = null, ?string $observedHour = null): ?array
    {
        $release = $this->snapshots->read($version, $stationId !== null);
        if ($release === null || ! isset($release['products'])) {
            return $release;
        }
        $metadata = $release['products'];
        unset($release['products']);

        try {
            $window = $release['window_raw'];
            $hours = ($this->sourceHour($window['end_exclusive'])->getTimestamp() - $this->sourceHour($window['begin_inclusive'])->getTimestamp()) / 3600;
            if ($hours < 1 || $hours > 168) {
                return null;
            }
            $stations = $this->json($metadata['stations.json']);
            $coverage = array_column($this->json($metadata['coverage.json']), null, 'station_id');
            $observationTimes = array_filter(array_column($coverage, 'last_observed_at_raw'), 'is_string');
            if ($release['last_observed_at_raw'] !== ($observationTimes === [] ? null : max($observationTimes))) {
                return null;
            }
            $latest = $series = [];
            $lastNumeric = null;
            foreach (explode("\n", rtrim($metadata['observations.jsonl'], "\n")) as $line) {
                if ($line === '') {
                    continue;
                }
                $raw = $this->json($line);
                $id = $raw['station_id'];
                if ($stationId !== null && $stationId !== $id) {
                    continue;
                }
                $time = $raw['observed_at_raw'];
                if ($observedHour !== null) {
                    if ($time === $observedHour) {
                        $series[$id] = $this->observation($time, $raw['value'], true);
                    }

                    continue;
                }
                $row = $this->observation($time, $raw['value'], true);
                $latest[$id] = $row; // A11 sorts observations by station and literal hour.
                if ($version === null && $row['value'] !== null && ($lastNumeric === null || $time > $lastNumeric)) {
                    $lastNumeric = $time;
                }
                if ($stationId !== null) {
                    $series[$time] = $row;
                }
            }

            return $release + [
                'last_numeric_observed_at_raw' => $lastNumeric,
                'stations' => $stations, 'coverage' => $coverage, 'latest' => $latest, 'series' => $series,
            ];
        } catch (JsonException|RuntimeException) {
            return null;
        }
    }

    private function sourceHour(string $literal): DateTimeImmutable
    {
        // Use a zone without DST only for calendar arithmetic. The source literal is never converted.
        $hour = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $literal, new DateTimeZone('UTC'));
        if ($hour === false || $hour->format('Y-m-d H:00:00') !== $literal) {
            throw new RuntimeException('Invalid air snapshot window.');
        }

        return $hour;
    }

    private function json(string $body): array
    {
        $value = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
        if (! is_array($value)) {
            throw new RuntimeException('Invalid air snapshot JSON.');
        }

        return $value;
    }
}
