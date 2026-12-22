<?php

namespace App\Services\Air;

use App\Services\Publication\PublicationFailure;
use App\Services\Publication\SourceReleases;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

final class AirRollback
{
    public function versions(): iterable
    {
        return DB::table('source_releases as r')
            ->leftJoin('source_publications as p', fn ($join) => $join->on('r.source', 'p.source')->on('r.version', 'p.version'))
            ->where('r.source', 'air')->orderByDesc('r.created_at')
            ->selectRaw("r.version, r.created_at, p.version as active, r.metadata->'window_raw'->>'end_exclusive' as window_end")
            ->cursor();
    }

    public function restore(string $current, string $target): void
    {
        SourceReleases::activate('air', $current, $target, function () use ($current, $target) {
            $versions = DB::table('source_releases')->where('source', 'air')
                ->whereIn('version', [$current, $target])->lockForUpdate()->get()->keyBy('version');
            if ($current === $target || ! isset($versions[$target])
                || $versions[$target]->created_at > $versions[$current]->created_at) {
                throw new PublicationFailure('Invalid rollback.');
            }
            $release = json_decode($versions[$target]->metadata, true, 64, JSON_THROW_ON_ERROR);
            $end = $release['window_raw']['end_exclusive'] ?? null;
            if (($release['snapshot_version'] ?? null) !== $target || ! is_string($end)
                || $end > SourceReleases::active('air')['window_raw']['end_exclusive']
                || empty($release['stations']) || empty($release['coverage']) || ! is_array($release['observations'] ?? null)) {
                throw new PublicationFailure('Invalid rollback.');
            }
            $this->verifyArchives($target, $release['stations'], $end);
        });
    }

    private function verifyArchives(string $target, array $stations, string $end): void
    {
        $archives = DB::table('air_station_archives')->where('version', $target)->lockForUpdate()->get()->keyBy('station_id');
        $ids = array_column($stations, 'station_id');
        if (count($stations) !== count(array_unique($ids)) || count($stations) !== count($archives)) {
            throw new PublicationFailure('Archive does not match the candidate.');
        }
        $start = (new DateTimeImmutable($end))->modify('-30 days');
        $dates = array_map(fn ($offset) => $start->modify("+$offset days")->format('Y-m-d'), range(0, 29));
        foreach ($ids as $id) {
            $days = json_decode($archives[$id]->days ?? '[]', true, 64, JSON_THROW_ON_ERROR);
            $series = json_decode($archives[$id]->series ?? 'null', true, 64, JSON_THROW_ON_ERROR);
            if (! is_array($days) || count($days) !== 30 || array_column($days, 'day') !== $dates
                || ! is_array($series) || array_diff(array_keys($series), ['pm2_5', 'pm10'])) {
                throw new PublicationFailure('Archive does not match the candidate.');
            }
            foreach (['pm2_5', 'pm10'] as $indicator) {
                $this->verifyReadings($indicator, $series[$indicator] ?? [], $days);
            }
        }
    }

    private function verifyReadings(string $indicator, array $rows, array $days): void
    {
        // The archive is sparse. Count numeric samples only, including genuine zeroes.
        $samples = [];
        foreach ($rows as $time => $row) {
            $date = substr($time, 0, 10);
            $value = $row['value'] ?? null;
            if (($row['observed_at_raw'] ?? null) !== $time || ($row['indicator'] ?? null) !== $indicator
                || ! preg_match('/^.{10} (?:[01]\d|2[0-3]):00:00$/D', $time)
                || ! array_key_exists('value', $row) || ! isset($row['field_present'])
                || ($value !== null && (! is_numeric($value) || ! is_finite((float) $value)
                    || ! $row['field_present'] || ($indicator === 'pm10' && $value < 0)))) {
                throw new PublicationFailure('Archive does not match the candidate.');
            }
            $samples[$date] ??= [];
            if ($value !== null) {
                $samples[$date][] = (float) $value;
            }
        }
        foreach ($days as $day) {
            $values = $samples[$day['day']] ?? [];
            unset($samples[$day['day']]);
            $daily = $day[$indicator] ?? [];
            $count = count($values);
            $mean = $count >= AirDailyHistory::MINIMUM_HOURS ? array_sum($values) / $count : null;
            if (($daily['hours'] ?? null) !== $count || ! array_key_exists('value', $daily)
                || ($mean === null ? $daily['value'] !== null
                    : ! is_numeric($daily['value']) || abs($daily['value'] - $mean) > 1e-8 * max(1, abs($mean)))) {
                throw new PublicationFailure('Archive does not match the candidate.');
            }
        }
        if ($samples) {
            throw new PublicationFailure('Archive does not match the candidate.');
        }
    }
}
