import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const runtime = path.join(root, '.sites-runtime');
fs.mkdirSync(runtime, { recursive: true });
const temp = fs.mkdtempSync(path.join(runtime, 'enquiries-test-'));
for (const file of ['types', 'seed', 'server', 'enquiry-types', 'enquiries-server']) {
  const source = fs.readFileSync(path.join(root, 'lib', `${file}.ts`), 'utf8')
    .replace("import { env } from 'cloudflare:workers';", 'const env=globalThis.__enquiryTestEnv;')
    .replace('import.meta.env.DEV', 'false');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  fs.writeFileSync(path.join(temp, `${file}.mjs`), outputText.replace(/from '(\.\/[a-z-]+)'/g, "from '$1.mjs'"));
}

const sqlite = new DatabaseSync(':memory:');
for (const file of ['0000_next_wind_dancer.sql', '0001_enquiries.sql']) {
  sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', file), 'utf8'));
}
function execute({ sql, args }) {
  const statement = sqlite.prepare(sql);
  if (statement.columns().length) return { results: statement.all(...args), meta: { changes: 0 } };
  const result = statement.run(...args);
  return { results: [], meta: { changes: Number(result.changes) } };
}
function prepared(sql, args = []) {
  return {
    sql, args,
    bind(...params) { return prepared(sql, params); },
    async all() { return execute(this); },
    async run() { return execute(this); },
  };
}
globalThis.__enquiryTestEnv = {
  DB: {
    prepare: prepared,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const result = statements.map(execute);
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  },
};
const [{ route }, { archiveEnquiries, readEnquiries, reviewEnquiry }] = await Promise.all([
  import(pathToFileURL(path.join(temp, 'server.mjs')).href),
  import(pathToFileURL(path.join(temp, 'enquiries-server.mjs')).href),
]);
after(() => sqlite.close());

const domain = 'service.example.test';
const site = { id: 'site_B01', domain, city: 'Brisbane' };
sqlite.prepare("INSERT INTO seo_records(entity,id,data,updated_at) VALUES ('sites',?,?,?)")
  .run(site.id, JSON.stringify(site), '2026-09-01T00:00:00Z');
sqlite.prepare("INSERT INTO seo_app_meta(key,revision,mutation_token) VALUES ('workspace',169,'existing')")
  .run();
const auth = { 'oai-authenticated-user-id': 'test_owner', 'oai-authenticated-user-email': 'owner@example.test' };
const origin = 'https://workbench.example.test';
const dates = '?start=2026-10-04&end=2026-10-06';
const sample = {
  siteId: site.id, siteDomain: domain, source: 'resend_form',
  sourceEventId: '38929bc0-479c-4613-9bf7-3e3c83bebd31',
  occurredAt: '2026-10-03T14:30:00Z', channel: 'organic', pagePath: '/repairs/',
};
const verifiedCoverage = {
  siteId: site.id, siteDomain: domain, source: 'resend_form',
  start: '2026-10-04', end: '2026-10-05', observedAt: '2026-10-06T14:00:00Z',
  verifiedAllSources: true,
};

async function call(method, body, options = {}) {
  const target = options.query ?? (method === 'GET' ? dates : '');
  const handler = method === 'GET' ? readEnquiries : method === 'POST' ? archiveEnquiries : reviewEnquiry;
  const request = new Request(`${origin}/api/enquiries${target}`, {
    method,
    headers: { ...(options.anonymous ? {} : auth), 'Content-Type': 'application/json', Origin: options.origin ?? origin },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await route(request, handler);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  return { status: response.status, data: await response.json() };
}

test('rejects anonymous and cross-origin requests, personal fields and mismapped sites', async () => {
  assert.equal((await call('GET', undefined, { anonymous: true })).status, 401);
  assert.equal((await call('POST', { dryRun: false, records: [sample] }, { origin: 'https://external.example.test' })).status, 403);
  for (const changes of [
    { email: 'private@example.test' }, { pagePath: '/private%40example.test' },
    { pagePath: '/service?contact=123' }, { pagePath: '/0400-000-000' },
    { siteDomain: 'different.example.test' },
  ]) {
    assert.equal((await call('POST', { dryRun: false, records: [{ ...sample, ...changes }] })).status, 400);
  }
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM seo_enquiries').get().total, 0);
});

test('preview is read-only, archive is idempotent, conflicting replays leave all new records unwritten', async () => {
  const preview = await call('POST', { dryRun: true, records: [sample] });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.added, 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM seo_enquiries').get().total, 0);
  const commit = await call('POST', { dryRun: false, records: [sample] });
  assert.equal(commit.status, 200);
  assert.deepEqual(commit.data.archiveIds, preview.data.archiveIds);
  const archived = sqlite.prepare('SELECT * FROM seo_enquiries').get();
  assert.ok(!Object.values(archived).includes(sample.sourceEventId));
  assert.equal(archived.local_date, '2026-10-04');
  assert.equal(archived.status, 'pending');
  const id = archived.id;
  assert.equal((await call('PATCH', { id, expectedStatus: 'pending', status: 'confirmed' })).status, 200);
  assert.equal((await call('PATCH', { id, expectedStatus: 'pending', status: 'excluded' })).status, 409);
  const replay = await call('POST', { dryRun: false, records: [sample] });
  assert.equal(replay.data.skipped, 1);
  assert.equal(sqlite.prepare('SELECT status FROM seo_enquiries').get().status, 'confirmed');
  const conflict = await call('POST', { dryRun: false, records: [
    { ...sample, pagePath: '/contradiction/' },
    { ...sample, sourceEventId: '0dd1076d-25aa-4ea2-990e-31868fecaaa9' },
  ], coverage: [verifiedCoverage] });
  assert.equal(conflict.status, 409);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM seo_enquiries').get().total, 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM seo_enquiry_coverage').get().total, 0);
  assert.equal(sqlite.prepare("SELECT revision FROM seo_app_meta WHERE key='workspace'").get().revision, 169);
});

test('keeps missing coverage separate from observed zero and search does not change totals', async () => {
  const unverified = { ...verifiedCoverage, verifiedAllSources: false };
  assert.equal((await call('POST', { dryRun: false, records: [], coverage: [unverified] })).status, 400);
  const partial = await call('GET');
  assert.deepEqual(partial.data.series.map(point => point.confirmed), [1, null, null]);
  assert.deepEqual(partial.data.coverage, { coveredSiteDays: 0, expectedSiteDays: 3 });
  const complete = await call('POST', { dryRun: false, records: [], coverage: [
    verifiedCoverage, { ...verifiedCoverage, start: '2026-10-05' },
  ] });
  assert.equal(complete.status, 200);
  assert.equal(complete.data.coverageAdded, 2);
  const report = await call('GET', undefined, { query: `${dates}&search=nonexistent` });
  assert.equal(report.status, 200);
  assert.deepEqual(report.data.series.map(point => point.confirmed), [1, 0, null]);
  assert.deepEqual(report.data.coverage, { coveredSiteDays: 2, expectedSiteDays: 3 });
  assert.equal(report.data.totals.confirmed, 1);
  assert.equal(report.data.rows.length, 0);
  assert.deepEqual(report.data.sync, { enabled: false, lastSuccessAt: null });
});

test('includes all scoped sites, with verified zero distinguished from a site with no source coverage', async () => {
  const register = sqlite.prepare("INSERT INTO seo_records(entity,id,data,updated_at) VALUES ('sites',?,?,?)");
  const registerSite = (id, city, domain) =>
    register.run(id, JSON.stringify({ id, city, domain }), '2026-09-01T00:00:00Z');
  const cities = [['B', 'Brisbane', 12], ['M', 'Melbourne', 3], ['S', 'Sydney', 9]];
  for (const [initial, city, count] of cities) {
    for (let i = 1; i <= count; i++) {
      const code = initial + String(i).padStart(2, '0');
      if (code !== 'B01') registerSite(`site_${code}`, city, `${code.toLowerCase()}.example.test`);
    }
  }
  registerSite('site_BC01', 'Brisbane', 'bc01.example.test');
  registerSite('site_SC01', 'Sydney', '');
  const insert = await call('POST', { dryRun: false, records: [], coverage: [{
    ...verifiedCoverage, siteId: 'site_B02', siteDomain: 'b02.example.test', end: '2026-10-06',
  }] });
  assert.equal(insert.status, 200);
  const { data } = await call('GET');
  assert.equal(data.siteSummaries.length, 26);
  assert.deepEqual(data.coverage, { coveredSiteDays: 5, expectedSiteDays: 78 });
  const bySite = Object.fromEntries(data.siteSummaries.map(row => [row.siteId, row]));
  assert.deepEqual(bySite.site_B01, { siteId: 'site_B01', confirmed: 1, pending: 0, excluded: 0, coveredDays: 2, expectedDays: 3 });
  assert.deepEqual(bySite.site_B02, { siteId: 'site_B02', confirmed: 0, pending: 0, excluded: 0, coveredDays: 3, expectedDays: 3 });
  assert.deepEqual(bySite.site_SC01, { siteId: 'site_SC01', confirmed: 0, pending: 0, excluded: 0, coveredDays: 0, expectedDays: 3 });
  const city = await call('GET', undefined, { query: `${dates}&city=Brisbane&status=pending` });
  assert.equal(city.data.siteSummaries.length, 13);
  assert.equal(city.data.totals.confirmed, 1);
  assert.equal(city.data.rows.length, 0);
  const single = await call('GET', undefined, { query: `${dates}&siteId=site_B02` });
  assert.deepEqual(single.data.siteSummaries, [bySite.site_B02]);
  assert.deepEqual(single.data.series.map(point => point.confirmed), [0, 0, 0]);
});
