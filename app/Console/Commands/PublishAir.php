<?php

namespace App\Console\Commands;

use App\Services\Air\AirPublication;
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
            return self::INVALID;
        }

        try {
            $publisher->publish($pin);
        } catch (Throwable) {
            $this->error('Не удалось проверить или опубликовать наблюдения.');

            return self::FAILURE;
        }
        $this->info('Опубликован выпуск воздуха '.$pin);

        return self::SUCCESS;
    }
}
