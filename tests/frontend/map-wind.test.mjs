import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { effectScope, ref } from 'vue'
import { loadModule } from './support/vue-component.mjs'

const currentWeather = {
    reference: { lon: 92.85, lat: 56.01 }, valid_at: '2026-12-04T00:00:00Z',
    temperature_c: -5, wind_speed_m_s: 4, wind_direction_deg: 0,
}
const windRose = {
    start_date: '2026-11-04', end_date: '2026-12-03', timezone: 'Asia/Krasnoyarsk', model: 'ECMWF IFS',
    expected_hours: 720, missing_hours: 0, calm_hours: 720, calm_share: 1,
    sectors: Array.from({ length: 8 }, (_, index) => ({ direction_deg: 45 * index, hours: 0, share: 0 })),
}

function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const requests = []
    const transport = loadModule(new URL('../../resources/js/api/errors.ts', import.meta.url), {}, {
        fetch: (url, { signal }) => new Promise(resolve => requests.push({ url, signal, resolve })),
    })
    const weather = loadModule(new URL('../../resources/js/api/weather.ts', import.meta.url), { '@/api/errors': transport })
    const { useMapWind } = loadModule(new URL('../../resources/js/composables/useMapWind.ts', import.meta.url), {
        '@/api/errors': transport, '@/api/weather': weather,
    })
    const enabled = ref(false)
    const link = ref(null)
    const scope = effectScope()
    t.after(() => scope.stop())
    const wind = scope.run(() => useMapWind(enabled, link))
    return { enabled, link, wind, requests, stop: () => scope.stop(), tick: ms => t.mock.timers.tick(ms) }
}

const reply = (request, data, status = 200) => request.resolve(Response.json(data, { status }))

test('a stalled current weather fetch times out and its late response cannot overwrite a retry', async t => {
    const { enabled, wind, requests, tick } = setup(t)
    enabled.value = true
    const [stalled] = requests
    assert.equal(stalled.url, '/api/v1/weather/current')
    tick(7999)
    await setImmediate()
    assert.equal(wind.current.state.value.phase, 'loading')
    tick(1)
    await setImmediate()
    assert.equal(wind.current.state.value.phase, 'error')
    assert.equal(stalled.signal.reason.name, 'TimeoutError')

    wind.current.retry()
    assert.equal(wind.current.state.value.phase, 'loading')
    reply(requests[1], currentWeather)
    await setImmediate()
    assert.deepEqual(wind.current.state.value, { phase: 'ready', data: currentWeather })
    reply(stalled, { ...currentWeather, temperature_c: -20 })
    await setImmediate()
    assert.deepEqual(wind.current.state.value, { phase: 'ready', data: currentWeather })
})

test('a stalled wind rose JSON body times out independently and can be retried', async t => {
    const { enabled, wind, requests, tick } = setup(t)
    enabled.value = true
    reply(requests[0], currentWeather)
    wind.roseOpen.value = true
    const stalled = requests[1]
    assert.equal(stalled.url, '/api/v1/weather/wind-rose')
    const json = t.mock.fn(() => new Promise(() => {}))
    stalled.resolve({ ok: true, json })
    await setImmediate()
    assert.equal(json.mock.callCount(), 1)
    assert.equal(wind.rose.state.value.phase, 'loading')

    tick(8000)
    await setImmediate()
    assert.equal(wind.rose.state.value.phase, 'error')
    assert.equal(stalled.signal.reason.name, 'TimeoutError')
    assert.deepEqual(wind.current.state.value, { phase: 'ready', data: currentWeather })

    wind.rose.retry()
    reply(requests[2], windRose)
    await setImmediate()
    assert.deepEqual(wind.rose.state.value, { phase: 'ready', data: windRose })
})

test('closing the rose and disabling wind cancel requests without updating later state', async t => {
    const { enabled, wind, requests, tick } = setup(t)
    enabled.value = true
    wind.roseOpen.value = true
    const [current, closedRose] = requests
    wind.roseOpen.value = false
    assert.equal(closedRose.signal.reason.name, 'AbortError')
    assert.equal(wind.rose.state.value.phase, 'idle')
    assert.equal(current.signal.aborted, false)

    wind.roseOpen.value = true
    const reopenedRose = requests[2]
    reply(closedRose, windRose)
    await setImmediate()
    assert.equal(wind.rose.state.value.phase, 'loading')

    enabled.value = false
    assert.equal(current.signal.reason.name, 'AbortError')
    assert.equal(reopenedRose.signal.reason.name, 'AbortError')
    assert.equal(wind.roseOpen.value, false)
    tick(8000)
    reply(current, currentWeather)
    reply(reopenedRose, windRose)
    await setImmediate()
    assert.equal(wind.current.state.value.phase, 'idle')
    assert.equal(wind.rose.state.value.phase, 'idle')
})

test('station changes and unmount cancel pending work, and a station timeout leaves weather intact', async t => {
    const { enabled, link, wind, requests, stop, tick } = setup(t)
    const selectStation = lon => { link.value = { place: { lon: .1, lat: .2 }, station: { lon, lat: .3 } } }
    enabled.value = true
    reply(requests[0], currentWeather)
    wind.roseOpen.value = true
    reply(requests[1], windRose)
    await setImmediate()

    selectStation(.4)
    const oldStation = requests[2]
    assert.equal(oldStation.url, '/api/v1/place-analysis/wind-station')
    selectStation(.5)
    const stalledStation = requests[3]
    assert.equal(oldStation.signal.reason.name, 'AbortError')
    reply(oldStation, { side: 'from' })
    await setImmediate()
    assert.equal(wind.stationSide.value, null)

    tick(8000)
    await setImmediate()
    assert.equal(stalledStation.signal.reason.name, 'TimeoutError')
    assert.equal(wind.stationSide.value, null)
    assert.deepEqual(wind.current.state.value, { phase: 'ready', data: currentWeather })
    assert.deepEqual(wind.rose.state.value, { phase: 'ready', data: windRose })

    selectStation(.6)
    reply(requests[4], { side: 'towards' })
    reply(stalledStation, { side: 'from' })
    await setImmediate()
    assert.equal(wind.stationSide.value, 'towards')
    selectStation(.7)
    wind.rose.retry()
    const [unmountedStation, unmountedRose] = requests.slice(5)
    stop()
    assert.equal(unmountedStation.signal.reason.name, 'AbortError')
    assert.equal(unmountedRose.signal.reason.name, 'AbortError')
    reply(unmountedStation, { side: 'from' })
    reply(unmountedRose, windRose)
    await setImmediate()
    assert.equal(wind.stationSide.value, null)
    assert.equal(wind.rose.state.value.phase, 'loading')
})

test('WEATHER_DISABLED keeps the current weather and rose in their distinct disabled states', async t => {
    const { enabled, wind, requests, tick } = setup(t)
    enabled.value = true
    wind.roseOpen.value = true
    for (const request of requests) reply(request, { code: 'WEATHER_DISABLED' }, 503)
    await setImmediate()
    tick(8000)
    await setImmediate()
    assert.equal(wind.current.state.value.phase, 'disabled')
    assert.equal(wind.rose.state.value.phase, 'disabled')
    assert.equal(requests.length, 2)
    for (const request of requests) assert.equal(request.signal.aborted, false)
})
