<?php

namespace App\Services\Analysis;

use Illuminate\Support\Facades\Log;
use JsonException;
use PDOException;
use Throwable;

final class AnalysisFailure
{
    public static function record(string $operation, Throwable $error): void
    {
        $state = $error instanceof PDOException ? (string) ($error->errorInfo[0] ?? $error->getCode()) : '';
        $category = match (true) {
            $state === '57014' => 'query_cancelled',
            $state === '55P03' => 'lock_unavailable',
            str_starts_with($state, '42') => 'sql_or_schema',
            $error instanceof PDOException => 'database',
            $error instanceof JsonException => 'invalid_json',
            default => 'internal',
        };
        Log::error('Analysis operation failed.', ['operation' => $operation, 'category' => $category]);
    }
}
