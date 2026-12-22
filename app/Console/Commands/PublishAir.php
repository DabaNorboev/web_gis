<?php

namespace App\Console\Commands;

use App\Services\Air\AirPublication;
use App\Services\Publication\PublicationFailure;
use Illuminate\Console\Command;
use Throwable;

final class PublishAir extends Command
{
    protected $signature = 'air:publish {--sha256=}';

    protected $description = 'Опубликовать проверенный выпуск воздуха и историю в PostgreSQL';

    public function handle(AirPublication $publisher): int
    {
        $pin = $this->option('sha256');
        if (! config('placelens.postgres_publications') || ! is_string($pin) || ! preg_match('/^[a-f0-9]{64}$/D', $pin)) {
            $this->error('PUBLICATION_CONFIG — проверьте режим PostgreSQL и параметры SHA-256.');

            return self::INVALID;
        }

        try {
            $publisher->publish($pin);
        } catch (Throwable $error) {
            $this->error(PublicationFailure::diagnostic($error));

            return self::FAILURE;
        }
        $this->info('Опубликован выпуск воздуха '.$pin);

        return self::SUCCESS;
    }
}
