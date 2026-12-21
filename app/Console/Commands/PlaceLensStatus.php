<?php

namespace App\Console\Commands;

use App\Services\Air\AirPublication;
use App\Services\Analysis\SatelliteProvider;
use App\Services\Local\LocalDatasets;
use App\Services\Publication\SourceReleases;
use Illuminate\Console\Command;
use Throwable;

class PlaceLensStatus extends Command
{
    protected $signature = 'placelens:status';

    protected $description = 'Inspect local source versions without downloading or importing data';

    public function handle(LocalDatasets $local, AirPublication $air, SatelliteProvider $satellite): int
    {
        $rows = [];
        $ready = true;
        try {
            $this->info('PostGIS: '.$local->database());
            if (config('placelens.postgres_publications')) {
                foreach (['satellite', 'air'] as $source) {
                    $version = SourceReleases::version($source);
                    $this->info("PostgreSQL {$source}: ".($version ?? 'not published'));
                    $ready = $ready && $version !== null;
                }
            }
            foreach (config('placelens.datasets') as $name => $dataset) {
                $import = $local->active($name, $dataset);
                $flag = $dataset['flag'] ?? null;
                $status = match (true) {
                    ! $import => 'missing: placelens:setup',
                    $flag && ! config('place_analysis.'.$flag) => 'disabled: PLACE_ANALYSIS_'.strtoupper($flag),
                    default => 'active',
                };
                $ready = $ready && $status === 'active';
                $rows[] = [$name, $status, $import ? ($import->source_version ?: substr($import->checksum_sha256, 0, 12)) : '-', $import?->row_count ?? '-'];
            }
        } catch (Throwable) {
            $this->error('Check PostGIS and migrations.');
            $ready = false;
        }
        try {
            $version = $air->read(null, false)['snapshot_version'] ?? null;
            $rows[] = ['air', $version ? 'snapshot' : 'configure air:refresh', $version ? substr($version, 0, 12) : '-', '-'];
        } catch (Throwable) {
            $rows[] = ['air', 'check snapshot', '-', '-'];
        }
        // Public city-centre probe, not a coverage claim for the whole city.
        $block = $satellite->analyze(['lon' => 92.85, 'lat' => 56.01], 200, null);
        $data = $block['data'];
        $rows[] = ['satellite', $block['code'] ?? $block['status'], implode(', ', array_column($data['available_dates'] ?? [], 'date')) ?: '-', '-'];
        $rows[] = ['tiles', $data['delivery_status'] ?? 'not checked', '-', '-'];
        $this->table(['Source', 'Status', 'Version / usable dates', 'Rows'], $rows);

        return $ready ? self::SUCCESS : self::FAILURE;
    }
}
