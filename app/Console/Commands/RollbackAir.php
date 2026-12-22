<?php

namespace App\Console\Commands;

use App\Services\Air\AirRollback;
use App\Services\Publication\PublicationFailure;
use Illuminate\Console\Command;
use Throwable;

final class RollbackAir extends Command
{
    protected $signature = 'air:rollback {--list} {--current=} {--to=}';

    protected $description = 'Показать версии воздуха или вернуть предыдущий выпуск PostgreSQL после остановки планировщика';

    public function handle(AirRollback $rollback): int
    {
        if (! config('placelens.postgres_publications')) {
            $this->error('PUBLICATION_CONFIG — требуется режим PostgreSQL.');

            return self::INVALID;
        }
        try {
            if ($this->option('list')) {
                foreach ($rollback->versions() as $row) {
                    $this->line(($row->active ? '* ' : '  ').$row->version.'  '.$row->window_end.'  '.$row->created_at);
                }

                return self::SUCCESS;
            }
            $current = $this->option('current');
            $target = $this->option('to');
            if (! preg_match('/^[a-f0-9]{64}$/D', (string) $current) || ! preg_match('/^[a-f0-9]{64}$/D', (string) $target)) {
                $this->error('AIR_TARGET — укажите --current и --to из air:rollback --list.');

                return self::INVALID;
            }
            $this->warn('До завершения проверки держите air-scheduler остановленным. Обновление заменит выбранный выпуск.');
            $rollback->restore($current, $target);
        } catch (Throwable $error) {
            $this->error(PublicationFailure::diagnostic($error));

            return self::FAILURE;
        }
        $this->info('Восстановлен выпуск воздуха '.$target);

        return self::SUCCESS;
    }
}
