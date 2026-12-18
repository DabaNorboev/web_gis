<!DOCTYPE html>
<html lang="ru">
    <head>
        <meta charset="utf-8">
        <meta name="referrer" content="no-referrer">
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
        <meta name="theme-color" content="#2d6450">
        <meta name="description" content="PlaceLens — окружение дома и история территории в Красноярске.">
        <title>PlaceLens — узнайте место ближе</title>
        @fonts
        @vite(['resources/css/app.css', 'resources/js/app.js'])
    </head>
    <body>
        <div id="app">
            <p class="p-4 [@media(scripting:none)]:hidden" role="status">Загружаем PlaceLens…</p>
        </div>
        <noscript>Для просмотра интерактивной карты PlaceLens включите JavaScript.</noscript>
    </body>
</html>
