import { analysisApi } from './support/analysis-api.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const directory = process.env.A8_PHARMACY_QA_DIR
test('real independently imported retail responses pass TS runtime; bad category status is rejected', { skip: !directory }, async () => {
    for (const radius of [200,1000]) {
        const fixture = JSON.parse(readFileSync(`${directory}/test-api-${radius}.json`,'utf8'))
        assert.equal(fixture.environment,'web_gis_test_rolled_back')
        let response = fixture.response
        const api = analysisApi(async () => new Response(JSON.stringify(response)))
        const result = await api.fetchPlaceAnalysis(fixture.request)
        assert.equal(result.blocks.poi.status,'READY')
        assert.ok(result.blocks.poi.data.items.some(p=>p.category==='pharmacy'&&p.source==='OpenStreetMap'))
        assert.equal(result.blocks.poi.availability_by_category.pharmacy.status,'READY')
        response = structuredClone(fixture.response)
        response.blocks.poi.availability_by_category.pharmacy.status='FAKE_READY'
        await assert.rejects(api.fetchPlaceAnalysis(fixture.request))
    }
})
