<?php

namespace App\Console\Commands;

use App\Services\Local\LocalDatasets;
use App\Services\Osm\Import\PreparedOsmBatch;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

class RefreshOsm extends Command
{
    protected $signature = 'osm:refresh {sha256} {--database=} {--check : Run the full import and roll back}';

    protected $description = 'Activate groceries, pharmacies and parks together from a prepared regional PBF';

    public function handle(LocalDatasets $local, PreparedOsmBatch $batch): int
    {
        $digest = $this->argument('sha256');
        if (! app()->environment(['local', 'testing']) || ! preg_match('/^[a-f0-9]{64}$/D', $digest)) {
            $this->error('Expected a local environment and a regional PBF SHA-256.');

            return self::FAILURE;
        }
        try {
            $database = $local->database();
            if ($database !== $this->option('database') || (app()->environment('testing') && $database !== 'web_gis_test')) {
                throw new RuntimeException('Confirm the connected database with --database=NAME.');
            }
            $root = base_path('data/osm/'.$digest);
            $boundary = resource_path('gis/krasnoyarsk-boundary.geojson');
            $files = $batch->verify($root, $digest, $boundary, FetchOsm::URL);
            DB::beginTransaction();
            try {
                foreach ($files as $name => $input) {
                    $this->activate($local, $name, $boundary, $input);
                }
                if ($this->option('check')) {
                    DB::rollBack();
                    $this->info('Checked only. Changes rolled back.');
                } else {
                    DB::commit();
                    $this->info('OSM snapshots active.');
                }
            } catch (Throwable $error) {
                DB::rollBack();
                throw $error;
            }
        } catch (Throwable $error) {
            $this->error($error->getMessage());

            return self::FAILURE;
        }

        return self::SUCCESS;
    }

    private function activate(LocalDatasets $local, string $name, string $boundary, array $input): void
    {
        $dataset = config('placelens.datasets.'.$name);
        ['file' => $file, 'checksum' => $checksum, 'version' => $version] = $input;
        $lock = DB::selectOne('SELECT pg_try_advisory_xact_lock(hashtextextended(?,0)) AS acquired', ['web_gis:OpenStreetMap:'.$name]);
        if (! $lock->acquired) {
            throw new RuntimeException("Another $name import is running.");
        }
        $active = $local->active($name, $dataset);
        if ($active && strtotime($active->source_version) > strtotime($version)) {
            throw new RuntimeException("Refusing an older $name snapshot.");
        }
        $result = $this->callSilent($dataset['command'], [
            'file' => $file, '--boundary' => $boundary,
            '--expected-sha256' => $checksum,
        ]);
        $current = $local->active($name, $dataset);
        if ($result !== self::SUCCESS || $current?->checksum_sha256 !== $checksum) {
            throw new RuntimeException("Cannot activate $name. Check ".$dataset['command']." with the selected input.");
        }
        $this->line("$name $version ($current->row_count)");
    }
}
