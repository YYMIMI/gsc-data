import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const payloadPath=path.join(root,'public','audit','content-similarity-2026-11-30.json');
const payload=JSON.parse(await readFile(payloadPath,'utf8'));
const source=await readFile(path.join(root,'components','ContentAuditDataView.tsx'),'utf8');
const app=await readFile(path.join(root,'components','OperationsApp.tsx'),'utf8');

test('content audit payload preserves exact corpus and decision totals',()=>{
  assert.equal(payload.schemaVersion,'seo26-dashboard-content-audit-v1');
  assert.equal(payload.methodVersion,'seo26-lexical-v1.2');
  assert.deepEqual(payload.scope,{
    sites:26,
    requested_url_records:3585,
    html_records:3574,
    http_200_html_records:3569,
    canonical_representative_pages:2330,
    candidate_pairs:6542,
    genuine_query_page_rows:3248,
    rendered_sample_selected:68,
    rendered_sample_passed:50,
    rendered_sample_sites_with_pass:23,
  });
  assert.equal(payload.siteRollup.length,26);
  assert.equal(payload.reviewQueue.length,189);
  assert.equal(payload.focusPairs.length,13);
  assert.equal(payload.repairEvidence.length,4);
  assert.equal(payload.queryIntentClues.length,9);
  assert.equal(Object.values(payload.priorityCounts).reduce((sum,value)=>sum+value,0),2330);
  assert.equal(payload.priorityCounts.PROTECT,2141);
  assert.equal(payload.priorityCounts.WATCH,171);
  assert.equal(payload.priorityCounts.P2,18);
  assert.equal(Object.values(payload.pairCounts.categories).reduce((sum,value)=>sum+value,0),6542);
  assert.equal(Object.values(payload.pairCounts.decisions).reduce((sum,value)=>sum+value,0),6542);
});

test('content audit payload keeps candidates, confirmed findings and local repair state separate',()=>{
  assert.equal(payload.findings.confirmed_cross_site_duplicate_pairs,4);
  assert.equal(payload.findings.confirmed_cross_site_duplicate_pages,8);
  assert.equal(payload.findings.same_site_template_heavy_pairs_at_0_80_directional_containment,87);
  assert.equal(payload.findings.same_site_template_heavy_unique_pages,61);
  assert.equal(payload.findings.owner_intent_mismatch_candidates,1);
  assert.equal(payload.repair.metricSummary.pairs,4);
  assert.equal(payload.repair.pairsPassingNormalPrefilterAfterRepair,0);
  assert.equal(payload.repair.pushed,false);
  assert.equal(payload.repair.deployed,false);
  assert.equal(payload.repair.validationGatesPassed,true);
  assert.equal(payload.corpusIntegrity.gatesPassed,true);
  assert.equal(payload.integrity.sites_missing,0);
  assert.equal(payload.integrity.raw_files_missing,0);
  assert.equal(payload.integrity.raw_sha_mismatches,0);
  assert.equal(payload.integrity.cross_domain_canonicals,0);
  assert.equal(payload.evidenceBoundaries.dataBoundaries.new_gsc_calls,0);
  assert.equal(payload.evidenceBoundaries.dataBoundaries.new_ga4_calls,0);
  assert.equal(payload.evidenceBoundaries.dataBoundaries.paid_calls,0);
  assert.equal(payload.evidenceBoundaries.dataBoundaries.workbench_imports,0);
  assert.equal(payload.evidenceBoundaries.dataBoundaries.closed_endpoints_reopened,0);
});

test('analytics freshness keeps the report date separate from every data-through window',()=>{
  assert.equal(payload.analyticsFreshness.reportDateSydney,'2026-11-30');
  assert.equal(payload.analyticsFreshness.nov28ToNov30Available,false);
  assert.equal(payload.analyticsFreshness.missingPeriodStatus,'unavailable_not_zero');
  assert.equal(payload.analyticsFreshness.gscFineGrain.throughDatePt,'2026-11-24');
  assert.deepEqual(payload.analyticsFreshness.gscSiteFinal,{status:'final',throughDatePt:'2026-11-25',sitesWithData:25,sitesExpected:26,clicks:19,impressions:5622,ctr:0.00338,note:'Site-level only; these totals are not allocated down to pages or queries.'});
  assert.deepEqual(payload.analyticsFreshness.gscHourly,{status:'provisional',requestedWindowPt:'2026-11-26–27',returnedThroughPt:'2026-11-26 21:00',firstIncompleteHourPt:'2026-11-26 19:00',actualRowDatesPt:['2026-11-26'],sitesWithData:25,sitesExpected:26,rows:454,clicks:6,impressions:3518,note:'The request window extended through 11/27 PT, but every returned row is on 11/26 PT; rows from 19:00 onward include incomplete hours and remain separate from final totals.'});
  assert.deepEqual(payload.analyticsFreshness.ga4RecentElapsed,{status:'saved_window',windowPropertyTime:'2026-11-24–26',hosts:18,sessions:100,activeUsersHostRowSum:89,views:144,genericKeyEvents:4,note:'Active users are a hostname-row sum; generic key events are not verified leads.'});
  assert.deepEqual(payload.analyticsFreshness.ga4TodayLocal,{status:'provisional',actualDatePropertyTime:'2026-11-27',hosts:19,sessions:73,activeUsersHostRowSum:66,views:80,genericKeyEvents:1,note:'The saved today_local snapshot is actually 2026-11-27, not 2026-11-30.'});
  assert.equal(payload.analyticsFreshness.clarity.observedDate,'2026-11-19');
  assert.equal(payload.analyticsFreshness.clarity.latestTopicReportDate,'2026-11-12');
  assert.equal(payload.analyticsFreshness.clarity.coverageSites,24);
  assert.match(source,/分析數據新鮮度/);
  assert.match(source,/11\/28–11\/30 未取得/);
  assert.match(source,/缺資料不是 0/);
  assert.match(source,/safePage/);
  assert.doesNotMatch(source,/useEffect\(\(\)=>setPage\(0\)/);
  assert.match(source,/已確認跨站重複／方向包覆處置候選/);
  assert.match(source,/實際 topic\/report 至/);
});

test('published payload omits local paths, raw snippets and row-level performance leakage',()=>{
  const raw=JSON.stringify(payload);
  assert.doesNotMatch(raw,/[A-Z]:\\\\/i);
  assert.doesNotMatch(raw,/match_snippet|source_directory/i);
  assert.doesNotMatch(raw,/property[_ -]?id|clarity[_ -]?project/i);
  for(const row of payload.queryIntentClues){
    const digits=row.query.replace(/\D/g,'');
    assert.ok(!(digits.length>=8&&digits.length<=15&&row.query.replace(/[\d\s()+-]/g,'')===''),`phone-like query leaked: ${row.query}`);
    assert.equal('clicks' in row,false);
    assert.equal('impressions' in row,false);
    assert.equal('averagePosition' in row,false);
    assert.equal('average_position' in row,false);
  }
  assert.equal(payload.sourceFiles.package.sha256,'9c9b3659cffd2acccf106b45b366cd7375edb4ecba7824d0327e9618ef2bb498');
  assert.equal(payload.sourceFiles.pageAudit.rows,2330);
  assert.equal(payload.sourceFiles.similarityPairs.rows,6542);
});

test('dashboard routes the static audit snapshot without enabling an import path',()=>{
  assert.match(source,/CONTENT_AUDIT_DATA_URL='\/audit\/content-similarity-2026-11-30\.json'/);
  assert.match(source,/189 頁複核隊列/);
  assert.match(source,/候選不會自動改 Owner/);
  assert.match(app,/id:'content-audit',label:'内容审计数据'/);
  assert.match(app,/view==='content-audit'\)return <ContentAuditDataView globalSearch=\{search\}/);
  assert.match(app,/2026\.11\.30-content-audit-data/);
  assert.doesNotMatch(source,/fetch\(['"]\/api\/(?:records|service-import)/);
});
