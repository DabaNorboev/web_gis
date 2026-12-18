import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadModule } from './support/vue-component.mjs'

const { boundedShadowProjection, shadowDaylight, shadowDirection, shadowInstant, projectedShadow } = loadModule(new URL('../../resources/js/utils/buildingShadows.ts', import.meta.url))

test('shadows point away from the sun and reverse east/west over the day', () => {
    const morning = shadowDirection(92.85, 56.01, new Date('2026-06-21T02:00:00Z'))
    const afternoon = shadowDirection(92.85, 56.01, new Date('2026-06-21T10:00:00Z'))
    assert.ok(morning.eastPerMetre < 0)
    assert.ok(afternoon.eastPerMetre > 0)
    assert.equal(shadowDirection(92.85, 56.01, new Date('2026-12-11T19:00:00Z')), null)
})

test('Krasnoyarsk dates select a seasonal sun position and keep low-sun projections in view', () => {
    const noon = shadowInstant('2026-06-21', '12:00')
    assert.equal(noon.toISOString(), '2026-06-21T05:00:00.000Z')
    assert.equal(shadowInstant('2026-02-30', '12:00'), null)
    assert.equal(shadowInstant('2026-06-21', '24:00'), null)
    const summer = shadowDaylight(92.85, 56.01, '2026-06-21')
    const winter = shadowDaylight(92.85, 56.01, '2026-12-11')
    assert.ok(summer.sunrise < winter.sunrise)
    assert.ok(summer.sunset > winter.sunset)
    const direction = shadowDirection(92.85, 56.01, shadowInstant('2026-12-11', '15:00'))
    const ordinary = boundedShadowProjection(direction, 60, 0)
    assert.ok(Math.hypot(ordinary.east, ordinary.north) > 400)
    assert.equal(ordinary.limited, false)
    const long = boundedShadowProjection(direction, 300, 30)
    assert.equal(long.limited, true)
    assert.ok(Math.abs(Math.hypot(long.east, long.north) - 1500) < .001)
    assert.ok(long.baseFraction > 0)
})

test('height scales a shadow while keeping the foot of the wall fixed', () => {
    const rectangle = { type: 'Polygon', coordinates: [[[0,0],[.001,0],[.001,.001],[0,.001],[0,0]]] }
    const short = projectedShadow(rectangle, 56, 10, 0)
    const tall = projectedShadow(rectangle, 56, 20, 0)
    assert.equal(short.length, 5)
    assert.deepEqual(short[1].coordinates[0][0], rectangle.coordinates[0][0])
    assert.equal(tall[0].coordinates[0][0][0], 2 * short[0].coordinates[0][0][0])
})

test('an elevated building projects from its raised base and includes courtyard walls', () => {
    const footprint = { type: 'Polygon', coordinates: [
        [[0, 0], [.004, 0], [.004, .004], [0, .004], [0, 0]],
        [[.001, .001], [.001, .002], [.002, .002], [.002, .001], [.001, .001]],
    ] }
    const shadow = projectedShadow(footprint, 56, 20, 0, .5)
    assert.equal(shadow.length, 9)
    assert.equal(shadow[0].coordinates.length, 2)
    assert.equal(shadow[1].coordinates[0][0][0], shadow[0].coordinates[0][0][0] / 2)
    assert.ok(shadow[5].coordinates[0][0][0] > .001)
})
