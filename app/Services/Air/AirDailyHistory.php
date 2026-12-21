<?php

namespace App\Services\Air;

use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;
use PDO;
use PDOException;
use Throwable;

class AirDailyHistory
{
    public const MINIMUM_HOURS = 18;

    public function read(string $version, string $station, string $source, string $endRaw, bool $hourly): ?array
    {
        if (! config('placelens.postgres_publications')) {
            return $this->readLocal($version, $station, $source, $endRaw, $hourly);
        }
        try {
            $body = DB::table('air_station_archives')->where(['version' => $version, 'station_id' => $station])
                ->value($hourly ? 'series' : 'days');
            if ($source !== AirProvider::SOURCE || ! is_string($body)) {
                return null;
            }
            $data = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
            if (! $hourly) {
                return $data;
            }
            $end = (new DateTimeImmutable($endRaw, new DateTimeZone('UTC')))->setTime(0, 0);

            return ['begin' => $end->modify('-30 days'), 'end' => $end, 'series' => $data];
        } catch (Throwable) {
            return null;
        }
    }

    public function readLocal(string $version, string $station, string $source, string $endRaw, bool $hourly): ?array
    {
        $path = config('air.root').'/hourly-history.sqlite3';
        if (! in_array('sqlite', PDO::getAvailableDrivers(), true) || is_link($path) || ! is_file($path) || ! is_readable($path)) {
            return null;
        }

        // Use the source's calendar dates without asserting a timezone for its observations.
        $end = (new DateTimeImmutable($endRaw, new DateTimeZone('UTC')))->setTime(0, 0);
        $start = $end->modify('-30 days');
        try {
            $archive = new PDO('sqlite:'.$path, options: [
                PDO::SQLITE_ATTR_OPEN_FLAGS => PDO::SQLITE_OPEN_READONLY,
                PDO::ATTR_TIMEOUT => 1,
            ]);
            $archive->beginTransaction();
            $pin = $archive->query('SELECT end_exclusive, snapshot_version FROM archive_state WHERE id = 1')->fetch(PDO::FETCH_ASSOC);
            if ($pin === false || $pin['snapshot_version'] !== $version || $pin['end_exclusive'] !== $endRaw) {
                return null;
            }
            $params = ['source' => $source, 'station' => $station,
                'start' => $start->format('Y-m-d H:i:s'), 'end' => $end->format('Y-m-d H:i:s')];
            if ($hourly) {
                $query = $archive->prepare(<<<'SQL'
                    SELECT observed_at_raw, indicator, value, field_present FROM observations
                    WHERE source = :source AND station_id = :station
                      AND observed_at_raw >= :start AND observed_at_raw < :end
                    SQL);
                $query->execute($params);
                $series = [];
                foreach ($query as $row) {
                    $value = $row['value'];
                    if ($value !== null && (! is_numeric($value) || ! is_finite((float) $value)
                        || ! $row['field_present'] || ($row['indicator'] === 'pm10' && $value < 0))) {
                        return null;
                    }
                    $series[$row['indicator']][$row['observed_at_raw']] = $row;
                }
                $archive->commit();

                return ['begin' => $start, 'end' => $end, 'series' => $series];
            }
            $query = $archive->prepare(<<<'SQL'
                SELECT substr(observed_at_raw, 1, 10) AS day, indicator, count(value) AS hours, avg(value) AS mean
                FROM observations
                WHERE source = :source AND station_id = :station
                  AND observed_at_raw >= :start AND observed_at_raw < :end
                GROUP BY day, indicator
                SQL);
            $query->execute($params);
            $readings = [];
            foreach ($query->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $hours = (int) $row['hours'];
                $value = $row['mean'] === null ? null : (float) $row['mean'];
                if ($hours > 24 || ($hours >= self::MINIMUM_HOURS && ($value === null || ! is_finite($value)))) {
                    return null;
                }
                $readings[$row['indicator']][$row['day']] = [
                    'hours' => $hours,
                    'value' => $hours >= self::MINIMUM_HOURS ? $value : null,
                ];
            }
            $archive->commit();
        } catch (PDOException) {
            return null;
        }

        $days = [];
        for ($day = $start; $day < $end; $day = $day->modify('+1 day')) {
            $date = $day->format('Y-m-d');
            $days[] = [
                'day' => $date,
                'pm2_5' => $readings['pm2_5'][$date] ?? ['hours' => 0, 'value' => null],
                'pm10' => $readings['pm10'][$date] ?? ['hours' => 0, 'value' => null],
            ];
        }

        return $days;
    }
}
