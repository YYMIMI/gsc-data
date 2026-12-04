import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, mkdirSync, statSync} from 'node:fs';
import path from 'node:path';

const [sourceDirectory, outputFile] = process.argv.slice(2);
if (!sourceDirectory || !outputFile) {
  throw new Error('Usage: node scripts/build-content-audit-payload.mjs <source-directory> <output-file>');
}

const source = name => path.join(sourceDirectory, name);
const readText = name => readFileSync(source(name), 'utf8');
const readJson = name => JSON.parse(readText(name));
const sha256 = name => createHash('sha256').update(readFileSync(source(name))).digest('hex');
const fileInfo = (name, rows = null) => ({name, rows, bytes: statSync(source(name)).size, sha256: sha256(name)});

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += char;
  }
  if (field || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  if (!rows.length) return [];
  const header = rows.shift().map((key, index) => index === 0 ? key.replace(/^\uFEFF/, '') : key);
  return rows.filter(values => values.some(Boolean)).map(values => Object.fromEntries(header.map((key, index) => [key, values[index] ?? ''])));
}

const numeric = value => value === '' || value === undefined || value === null ? null : Number(value);
const integer = value => value === '' || value === undefined || value === null ? null : Number.parseInt(value, 10);
const truthy = value => String(value).toLowerCase() === 'true';
const round = (value, digits = 6) => value === null ? null : Number(value.toFixed(digits));
const countBy = (rows, key) => Object.fromEntries([...rows.reduce((map, row) => map.set(row[key] || 'unknown', (map.get(row[key] || 'unknown') || 0) + 1), new Map()).entries()].sort(([a], [b]) => a.localeCompare(b)));

const auditSummary = readJson('audit-summary.json');
const deliverySummary = readJson('delivery-summary.json');
const corpusIntegrity = readJson('corpus-integrity.json');
const repairMetricSummary = readJson('repair-metric-summary.json');
const repairValidation = readJson('brisbane-guide-repair-validation.json');
const pageRows = parseCsv(readText('page-audit.csv'));
const pairRows = parseCsv(readText('similarity-pairs.csv'));
const coverageRows = parseCsv(readText('crawl-coverage.csv'));
const repairRows = parseCsv(readText('repair-before-after-metrics.csv'));
const queryClues = parseCsv(readText('known-query-intent-clues.csv'));
const aliasRows = parseCsv(readText('canonical-alias-groups.csv'));

const reviewRows = pageRows.filter(row => ['WATCH', 'P2'].includes(row.priority));
const focusDecisions = new Set([
  'candidate_directional_containment',
  'lexical_similarity_candidate_manual_review',
  'candidate_owner_intent_mismatch_review',
  'protect_existing_repair_restoration_split',
  'protect_service_case_split',
]);
const focusPairs = pairRows.filter(row => focusDecisions.has(row.decision));

const pageGroups = new Map();
for (const row of pageRows) {
  const group = pageGroups.get(row.site) || [];
  group.push(row);
  pageGroups.set(row.site, group);
}

const siteRollup = coverageRows.map(row => {
  const pages = pageGroups.get(row.site) || [];
  const priorities = countBy(pages, 'priority');
  return {
    site: row.site,
    city: row.city,
    requestedRecords: integer(row.record_count),
    canonicalPages: pages.length,
    html200Records: integer(row.html_200_count),
    httpErrors: integer(row.http_error_count),
    fetchErrors: integer(row.error_count),
    robotsBlocked: integer(row.robots_blocked_count),
    redirects: integer(row.redirect_count),
    sitemapPages: integer(row.sitemap_page_count),
    protectPages: priorities.PROTECT || 0,
    watchPages: priorities.WATCH || 0,
    p2Pages: priorities.P2 || 0,
    protectedPages: pages.filter(item => truthy(item.protected)).length,
    jointEvidencePages: pages.filter(item => item.observed_joint_queries).length,
    localChangedPages: pages.filter(item => item.local_change).length,
    observedAtSydney: row.observed_at_sydney,
    parserVersion: row.parser_version,
    capReached: truthy(row.cap_reached),
    discoveryLimitHit: truthy(row.discovery_limit_hit),
  };
}).sort((a, b) => a.city.localeCompare(b.city) || a.site.localeCompare(b.site));

const reviewQueue = reviewRows.map(row => ({
  site: row.site,
  city: row.city,
  page: row.page,
  language: row.language,
  pageRole: row.page_role,
  topic: row.topic,
  intent: row.intent,
  ownerStatus: row.owner_status,
  protected: truthy(row.protected),
  relatedPage: row.related_page,
  pairCategory: row.pair_category,
  pairDecision: row.pair_decision,
  judgement: row.judgement,
  priority: row.priority,
  gscWindow: row.gsc_page_window,
  decisionQuestionsMissing: row.decision_questions_missing,
  localChangeState: row.local_change ? 'local_only_commit_not_pushed_or_deployed' : '',
  validationState: row.validation_result ? 'validated_local_repair' : '',
})).sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'P2' ? -1 : 1) || a.site.localeCompare(b.site) || a.page.localeCompare(b.page));

const keywordRepetitionCandidates = pageRows.filter(row => row.keyword_stuffing_candidate).map(row => {
  const match = row.keyword_stuffing_candidate.match(/^([^ ]+) count=(\d+) per_1000_tokens=([0-9.]+)/);
  return {
    site: row.site,
    page: row.page,
    priority: row.priority,
    candidateType: match?.[1] || 'natural_reading_review',
    count: match ? Number(match[2]) : null,
    per1000Tokens: match ? Number(match[3]) : null,
    judgement: row.judgement,
  };
});

const focusPairRows = focusPairs.map(row => ({
  pageA: row.page_a,
  pageB: row.page_b,
  siteA: row.site_a,
  siteB: row.site_b,
  cityA: row.city_a,
  cityB: row.city_b,
  languageA: row.language_a,
  languageB: row.language_b,
  roleA: row.role_a,
  roleB: row.role_b,
  topicA: row.topic_a,
  topicB: row.topic_b,
  intentA: row.intent_a,
  intentB: row.intent_b,
  comparisonCategory: row.comparison_category,
  candidateReasons: row.candidate_reasons,
  jaccardShellless: round(numeric(row.jaccard_shellless)),
  containmentAInB: round(numeric(row.containment_a_in_b)),
  containmentBInA: round(numeric(row.containment_b_in_a)),
  maskedJaccard: round(numeric(row.masked_jaccard)),
  jaccardCore: round(numeric(row.jaccard_core)),
  coreContainmentAInB: round(numeric(row.core_containment_a_in_b)),
  coreContainmentBInA: round(numeric(row.core_containment_b_in_a)),
  exactLongParagraphCount: integer(row.exact_long_paragraph_count),
  sectionOrderOverlap: round(numeric(row.section_order_overlap)),
  protectedA: truthy(row.protected_a),
  protectedB: truthy(row.protected_b),
  decision: row.decision,
}));

const repairEvidence = repairRows.map(row => ({
  observedAtSydney: row.observed_at_sydney,
  brisbanePage: row.brisbane_page,
  sydneyPage: row.sydney_page,
  beforeJaccardShellless: round(numeric(row.before_jaccard_shellless)),
  afterJaccardShellless: round(numeric(row.after_jaccard_shellless)),
  deltaJaccardShellless: round(numeric(row.delta_jaccard_shellless)),
  beforeJaccardCore: round(numeric(row.before_jaccard_core)),
  afterJaccardCore: round(numeric(row.after_jaccard_core)),
  deltaJaccardCore: round(numeric(row.delta_jaccard_core)),
  maxAfterSimilarityMetric: round(numeric(row.max_after_similarity_metric)),
  passesNormalPrefilterAfterRepair: truthy(row.would_pass_normal_similarity_prefilter),
}));

const queryIntentClues = queryClues.map(row => ({
  query: row.query,
  windowPt: row.window_pt,
  site: row.site,
  page: row.page,
  interpretation: row.interpretation,
  action: row.action,
}));

const contactAliases = aliasRows.filter(row => /\/contact\/?$/i.test(new URL(row.analysis_target).pathname));
const sumObserved = rows => rows.reduce((sum, row) => sum + Number(row.observed_url_count || 0), 0);
const aliasSummary = {
  groups: aliasRows.length,
  observedUrls: sumObserved(aliasRows),
  extraObservations: sumObserved(aliasRows) - aliasRows.length,
  contactGroups: contactAliases.length,
  contactExtraObservations: sumObserved(contactAliases) - contactAliases.length,
};

const payload = {
  schemaVersion: 'seo26-dashboard-content-audit-v1',
  auditId: 'seo26-content-similarity-audit-2026-11-30',
  methodVersion: auditSummary.method_version,
  createdAtSydney: deliverySummary.created_at_sydney,
  scope: deliverySummary.scope,
  integrity: deliverySummary.integrity,
  priorityCounts: countBy(pageRows, 'priority'),
  pairCounts: {
    categories: auditSummary.pair_categories,
    decisions: auditSummary.pair_decisions,
    sameSite: pairRows.filter(row => row.site_a === row.site_b).length,
    crossSite: pairRows.filter(row => row.site_a !== row.site_b).length,
  },
  findings: deliverySummary.findings,
  analyticsFreshness: {
    reportDateSydney: '2026-11-30',
    reportDateMeaning: 'Local snapshot assembly and audit reporting date; not a performance data-through date.',
    nov28ToNov30Available: false,
    missingPeriodStatus: 'unavailable_not_zero',
    gscFineGrain: {
      status: 'final',
      throughDatePt: '2026-11-24',
      grain: 'page / query / genuine query x page',
      note: 'Latest saved fine-grain evidence used for page and intent decisions.',
    },
    gscSiteFinal: {
      status: 'final',
      throughDatePt: '2026-11-25',
      sitesWithData: 25,
      sitesExpected: 26,
      clicks: 19,
      impressions: 5622,
      ctr: 0.00338,
      note: 'Site-level only; these totals are not allocated down to pages or queries.',
    },
    gscHourly: {
      status: 'provisional',
      requestedWindowPt: '2026-11-26–27',
      returnedThroughPt: '2026-11-26 21:00',
      firstIncompleteHourPt: '2026-11-26 19:00',
      actualRowDatesPt: ['2026-11-26'],
      sitesWithData: 25,
      sitesExpected: 26,
      rows: 454,
      clicks: 6,
      impressions: 3518,
      note: 'The request window extended through 11/27 PT, but every returned row is on 11/26 PT; rows from 19:00 onward include incomplete hours and remain separate from final totals.',
    },
    ga4RecentElapsed: {
      status: 'saved_window',
      windowPropertyTime: '2026-11-24–26',
      hosts: 18,
      sessions: 100,
      activeUsersHostRowSum: 89,
      views: 144,
      genericKeyEvents: 4,
      note: 'Active users are a hostname-row sum; generic key events are not verified leads.',
    },
    ga4TodayLocal: {
      status: 'provisional',
      actualDatePropertyTime: '2026-11-27',
      hosts: 19,
      sessions: 73,
      activeUsersHostRowSum: 66,
      views: 80,
      genericKeyEvents: 1,
      note: 'The saved today_local snapshot is actually 2026-11-27, not 2026-11-30.',
    },
    clarity: {
      status: 'topic_only',
      observedDate: '2026-11-19',
      latestTopicReportDate: '2026-11-12',
      coverageSites: 24,
      sitesExpected: 26,
      note: 'Topic Insights mapping only; the file was observed on 11/19 but its latest actual topic/report date is 11/12. No current sessions, landing pages, scroll, rage/dead clicks or recordings.',
    },
  },
  evidenceBoundaries: {
    pagesWithJointQueryPageEvidence: auditSummary.pages_with_joint_query_page_evidence,
    jointQueryPageRowsUsed: auditSummary.joint_query_page_rows_used,
    queryEvidenceNote: 'Historical and daily query x page rows remain separate windows and are not added into one period.',
    ga4PageBehavior: auditSummary.ga4_page_behavior,
    clarityPageBehavior: auditSummary.clarity_page_behavior,
    semanticAnalysis: auditSummary.semantic_analysis,
    renderedSample: {
      selected: deliverySummary.scope.rendered_sample_selected,
      passed: deliverySummary.scope.rendered_sample_passed,
      sitesWithPass: deliverySummary.scope.rendered_sample_sites_with_pass,
      note: 'Bounded mobile sample; not a full-site rendered crawl.',
    },
    dataBoundaries: deliverySummary.data_boundaries,
  },
  repair: {
    site: deliverySummary.repair.site,
    branch: deliverySummary.repair.branch,
    baseCommit: deliverySummary.repair.base_commit,
    commit: deliverySummary.repair.commit,
    filesChanged: deliverySummary.repair.files_changed,
    affectedRoutes: deliverySummary.repair.affected_routes,
    maxBeforeShelllessJaccard: deliverySummary.repair.max_before_shellless_jaccard,
    maxAfterShelllessJaccard: deliverySummary.repair.max_after_shellless_jaccard,
    maxBeforeCoreJaccard: deliverySummary.repair.max_before_core_jaccard,
    maxAfterCoreJaccard: deliverySummary.repair.max_after_core_jaccard,
    maxAfterDirectionalContainment: deliverySummary.repair.max_after_directional_containment,
    pairsPassingNormalPrefilterAfterRepair: deliverySummary.repair.pairs_passing_normal_similarity_prefilter_after_repair,
    buildMode: deliverySummary.repair.build_mode,
    productionPagesBuilt: deliverySummary.repair.production_pages_built,
    repairSpecificTests: deliverySummary.repair.repair_specific_tests,
    fullSuite: deliverySummary.repair.full_suite,
    mobileRoutes: deliverySummary.repair.local_mobile_routes,
    pushed: deliverySummary.repair.pushed,
    deployed: deliverySummary.repair.deployed,
    metricSummary: {
      pairs: repairMetricSummary.pairs,
      allShelllessJaccardDecreased: repairMetricSummary.all_shellless_jaccard_decreased,
      allCoreJaccardDecreased: repairMetricSummary.all_core_jaccard_decreased,
      pairsPassingNormalPrefilter: repairMetricSummary.pairs_that_would_pass_normal_similarity_prefilter,
    },
    validationGatesPassed: repairValidation.gates_passed,
  },
  corpusIntegrity: {
    gatesPassed: corpusIntegrity.gates_passed,
    expectedSites: corpusIntegrity.expected_sites,
    coverageSites: corpusIntegrity.coverage_sites,
    manifestRecords: corpusIntegrity.manifest_records,
    corpusRecords: corpusIntegrity.corpus_records,
    rawFilesOnDisk: corpusIntegrity.raw_files_on_disk,
    rawMissingCount: corpusIntegrity.raw_missing.length,
    rawShaMismatchCount: corpusIntegrity.raw_sha_mismatch.length,
  },
  siteRollup,
  reviewQueue,
  keywordRepetitionCandidates,
  focusPairs: focusPairRows,
  repairEvidence,
  queryIntentClues,
  aliasSummary,
  downloads: [{
    label: '來源版本與公開範圍說明',
    url: 'https://github.com/YYMIMI/gsc-data/blob/main/workbench/SOURCE_SNAPSHOT.md',
    note: 'Public source snapshot notes; full original audit attachments are retained by the owner.',
    packageSha256: '9c9b3659cffd2acccf106b45b366cd7375edb4ecba7824d0327e9618ef2bb498',
  }],
  sourceFiles: {
    auditSummary: fileInfo('audit-summary.json'),
    deliverySummary: fileInfo('delivery-summary.json'),
    pageAudit: fileInfo('page-audit.csv', pageRows.length),
    similarityPairs: fileInfo('similarity-pairs.csv', pairRows.length),
    repairMetrics: fileInfo('repair-before-after-metrics.csv', repairRows.length),
    crawlCoverage: fileInfo('crawl-coverage.csv', coverageRows.length),
    queryIntentClues: fileInfo('known-query-intent-clues.csv', queryClues.length),
    aliases: fileInfo('canonical-alias-groups.csv', aliasRows.length),
    package: fileInfo('seo26-content-similarity-audit-deliverables.zip'),
  },
};

const assertions = [
  [siteRollup.length === 26, 'site rollup must contain 26 sites'],
  [pageRows.length === 2330, 'page audit row count must be 2330'],
  [pairRows.length === 6542, 'pair row count must be 6542'],
  [reviewQueue.length === 189, 'review queue must contain 189 rows'],
  [focusPairRows.length === 13, 'focus pair count must be 13'],
  [repairEvidence.length === 4, 'repair evidence count must be 4'],
  [queryIntentClues.length === 9, 'query clue count must be 9'],
  [(payload.priorityCounts.PROTECT || 0) + (payload.priorityCounts.WATCH || 0) + (payload.priorityCounts.P2 || 0) === 2330, 'priority counts must reconcile'],
  [Object.values(payload.pairCounts.categories).reduce((sum, value) => sum + value, 0) === 6542, 'pair categories must reconcile'],
  [Object.values(payload.pairCounts.decisions).reduce((sum, value) => sum + value, 0) === 6542, 'pair decisions must reconcile'],
  [payload.repair.pushed === false && payload.repair.deployed === false, 'repair must remain local only'],
  [payload.analyticsFreshness.reportDateSydney === '2026-11-30' && payload.analyticsFreshness.gscFineGrain.throughDatePt === '2026-11-24', 'report date and fine-grain data-through date must remain separate'],
  [payload.analyticsFreshness.nov28ToNov30Available === false && payload.analyticsFreshness.missingPeriodStatus === 'unavailable_not_zero', '11/28-11/30 must remain explicitly unavailable, not zero'],
  [payload.analyticsFreshness.gscSiteFinal.sitesWithData === 25 && payload.analyticsFreshness.gscHourly.status === 'provisional', 'GSC final and provisional coverage must remain explicit'],
  [payload.analyticsFreshness.gscHourly.returnedThroughPt === '2026-11-26 21:00' && payload.analyticsFreshness.gscHourly.actualRowDatesPt.length === 1, 'GSC hourly returned rows must not be mislabeled as 11/27 data'],
  [payload.analyticsFreshness.ga4TodayLocal.actualDatePropertyTime === '2026-11-27' && payload.analyticsFreshness.clarity.observedDate === '2026-11-19' && payload.analyticsFreshness.clarity.latestTopicReportDate === '2026-11-12', 'saved GA4 and Clarity observation/data cutoffs must remain explicit'],
  [payload.repair.pairsPassingNormalPrefilterAfterRepair === 0, 'repaired pairs must remain outside the normal prefilter'],
  [payload.corpusIntegrity.gatesPassed === true && payload.repair.validationGatesPassed === true, 'integrity gates must pass'],
];
for (const [ok, message] of assertions) if (!ok) throw new Error(message);

const json = JSON.stringify(payload);
const forbidden = [/[A-Za-z]:\\/i, /match_snippet/i, /source_directory/i, /(?:token|authorization|credential)\s*["':=]/i];
for (const pattern of forbidden) if (pattern.test(json)) throw new Error(`Published payload contains forbidden content: ${pattern}`);
const phoneQuery = queryIntentClues.find(row => /^\+?[\d\s().-]{8,22}$/.test(row.query) && row.query.replace(/\D/g, '').length >= 8);
if (phoneQuery) throw new Error('Published payload contains a pure phone-number query.');

mkdirSync(path.dirname(outputFile), {recursive: true});
writeFileSync(outputFile, json);
const payloadSha256 = createHash('sha256').update(json).digest('hex');
writeFileSync(`${outputFile}.sha256`, `${payloadSha256}  ${path.basename(outputFile)}\n`);
process.stdout.write(`${JSON.stringify({outputFile, bytes: Buffer.byteLength(json), sha256: payloadSha256, counts: {sites: siteRollup.length, reviewQueue: reviewQueue.length, focusPairs: focusPairRows.length, repairEvidence: repairEvidence.length, queryIntentClues: queryIntentClues.length}})}\n`);
