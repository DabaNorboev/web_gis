<?php

namespace App\Services\Air;

use App\Services\Publication\PublicationFailure;
use App\Services\Publication\SourceReleases;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Process;
use Throwable;

final class AirPublication
{
    public function __construct(private AirSnapshotFiles $snapshots, private AirDailyHistory $archive) {}

    public function read(?string $version, bool $includePm10): ?array
    {
        if (! config('placelens.postgres_publications')) {
            return $this->snapshots->read($version, $includePm10);
        }
        try {
            $release = SourceReleases::active('air');
            if (! $release || $release['version'] !== $release['snapshot_version']) {
                return null;
            }
            if ($version !== null && $version !== $release['version']) {
                return ['snapshot_version' => $release['version']];
            }
            unset($release['version']);
            if (! $includePm10) {
                $release['pm10_source'] = null;
            }

            return $release;
        } catch (Throwable) {
            return null;
        }
    }

    public function publish(?string $expectedPin = null): void
    {
        $current = SourceReleases::active('air');
        $release = $this->snapshots->read(null, true);
        $pin = $release['snapshot_version'] ?? null;
        if (! $pin || ($expectedPin !== null && $expectedPin !== $pin)) {
            throw new PublicationFailure('Invalid air release.');
        }
        $end = $release['window_raw']['end_exclusive'];
        if ($current && $end < $current['window_raw']['end_exclusive']) {
            throw new PublicationFailure('Older air release.');
        }

        $folder = config('air.root').'/releases/'.$pin;
        try {
            Process::timeout(30)->run(['python3', '-B', base_path('scripts/air/verify-release.py'), $folder, $pin])->throw();
        } catch (Throwable $error) {
            throw new PublicationFailure('Air verification failed.', previous: $error);
        }
        $archives = [];
        $hasArchive = is_file(config('air.root').'/hourly-history.sqlite3');
        foreach ($release['stations'] as $station) {
            if (! $hasArchive) {
                break;
            }
            $id = $station['station_id'];
            $days = $this->archive->readLocal($pin, $id, AirProvider::SOURCE, $end, false);
            $hours = $this->archive->readLocal($pin, $id, AirProvider::SOURCE, $end, true);
            if ($days === null || $hours === null) {
                throw new PublicationFailure('Archive does not match the candidate.');
            }
            $archives[$id] = ['days' => $days, 'series' => $hours['series']];
        }
        if (($this->snapshots->read($pin, false)['snapshot_version'] ?? null) !== $pin) {
            throw new PublicationFailure('Air candidate changed.');
        }
        SourceReleases::publish('air', $current['version'] ?? null, $pin, $release, function () use ($pin, $archives) {
            foreach ($archives as $station => $archive) {
                DB::table('air_station_archives')->updateOrInsert(['version' => $pin, 'station_id' => $station], [
                    'days' => json_encode($archive['days'], JSON_THROW_ON_ERROR),
                    'series' => json_encode($archive['series'], JSON_THROW_ON_ERROR),
                ]);
            }
        });
    }
}
