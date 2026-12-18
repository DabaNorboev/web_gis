import { analysisApi } from './support/analysis-api.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const directory=process.env.A8_OFFICIAL_STOPS_QA_DIR
test('actual official CSV API responses pass runtime with names/source/version and no false zero; bad metadata rejected',{skip:!directory},async()=>{
    for(const radius of [200,1000]){
        const f=JSON.parse(readFileSync(`${directory}/test-api-${radius}.json`,'utf8'));assert.equal(f.environment,'web_gis_test_rolled_back')
        let response=f.response
        const api = analysisApi(async () => new Response(JSON.stringify(response)))
        const r=await api.fetchPlaceAnalysis(f.request),b=r.blocks.poi,stops=b.data.items.filter(i=>i.category==='official_stop')
        assert.ok(stops.length>=2);assert.ok(stops.some(i=>i.id==='official-stop:3965'));assert.ok(stops.some(i=>i.id==='official-stop:3966'))
        assert.equal(b.data.counts_by_category.official_stop, stops.length)
        assert.equal(b.completeness.by_category.official_stop.status, 'UNKNOWN')
        assert.deepEqual(b.data.official_stop_summary, {
            found_count: stops.length,
            source_without_coordinates: f.synthetic ? 0 : 2,
            excluded_outside_scope: f.synthetic ? 0 : 2,
        })
        assert.ok(stops.every(i=>i.source==='official-stops'&&i.source_version===(f.synthetic ? 'fixture-version' : '20250531T1612')&&i.observed_at===null))
        for(const metadata of [{source_version:123},{source_url:'javascript:alert(1)'},{limitations:42}]){
            response=structuredClone(f.response);Object.assign(response.blocks.poi.data.items.find(i=>i.category==='official_stop'),metadata)
            await assert.rejects(api.fetchPlaceAnalysis(f.request))
        }
    }
})
