<?php

namespace App\Console\Commands;

use App\Services\Publication\PublicationFailure;
use App\Services\Satellite\SatellitePublication;
use Illuminate\Console\Command;
use Throwable;

final class PublishSatellite extends Command
{
    protected $signature = 'satellite:publish {--sha256=} {--delivery-sha256=} {--from= : Каталог с runtime и delivery для новой версии}';

    protected $description = 'Проверить размещённый комплект и опубликовать его версию в PostgreSQL';

    public function handle(SatellitePublication $publisher): int
    {
        $hash = $this->option('sha256');
        $pin = $this->option('delivery-sha256');
        if (! config('placelens.postgres_publications') || ! is_string($hash) || ! is_string($pin)
            || ! preg_match('/^[a-f0-9]{64}$/D', $hash) || ! preg_match('/^[a-f0-9]{64}$/D', $pin)) {
            $this->error('PUBLICATION_CONFIG — проверьте режим PostgreSQL и параметры SHA-256.');

            return self::INVALID;
        }

        try {
            $publisher->publish($hash, $pin, $this->option('from'));
        } catch (Throwable $error) {
            $this->error(PublicationFailure::diagnostic($error));

            return self::FAILURE;
        }
        $this->info('Опубликован спутниковый комплект '.$pin);

        return self::SUCCESS;
    }
}
