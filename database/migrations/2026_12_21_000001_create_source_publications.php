<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('source_releases', function (Blueprint $table) {
            $table->string('source', 16);
            $table->char('version', 64);
            $table->json('metadata');
            $table->timestampTz('created_at')->useCurrent();
            $table->primary(['source', 'version']);
        });

        Schema::create('source_publications', function (Blueprint $table) {
            $table->string('source', 16)->primary();
            $table->char('version', 64);
            $table->timestampTz('published_at')->useCurrent();
            $table->foreign(['source', 'version'])->references(['source', 'version'])->on('source_releases');
        });

        Schema::create('satellite_tile_index', function (Blueprint $table) {
            $table->string('source', 16)->default('satellite');
            $table->char('version', 64);
            $table->string('tile', 64);
            $table->integer('bytes');
            $table->char('sha256', 64);
            $table->primary(['version', 'tile']);
            $table->foreign(['source', 'version'])->references(['source', 'version'])->on('source_releases');
        });

        Schema::create('air_station_archives', function (Blueprint $table) {
            $table->string('source', 16)->default('air');
            $table->char('version', 64);
            $table->string('station_id', 16);
            $table->json('days');
            $table->json('series');
            $table->primary(['version', 'station_id']);
            $table->foreign(['source', 'version'])->references(['source', 'version'])->on('source_releases');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('air_station_archives');
        Schema::dropIfExists('satellite_tile_index');
        Schema::dropIfExists('source_publications');
        Schema::dropIfExists('source_releases');
    }
};
