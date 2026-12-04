"""Build a bot snapshot from validated local exports. Does not call any API."""
from __future__ import annotations

import csv
import argparse
import gzip
import hashlib
import io
import json
import re
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path, PureWindowsPath

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = '2026-12-04'
PREFIX = f'snapshots/{SNAPSHOT}'
DEST = ROOT / PREFIX
EXPECTED_ZIP = 'c8610058d4f7290087f47f8bc619b028be92cd394bdc526c34b0a7ed22100d34'
EXPECTED_SITE = '2d04d40efd11112035c2fd2b62dff65fc94162578836d5385acce5e6d94c1f93'
WINDOWS_PATH = re.compile(r'[A-Za-z]:\\[^\s;"\]\}]+')
PRIVATE_FIELDS = {'evidence', 'stream_evidence'}


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def encoded(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode('utf-8')


def clean(value):
    if isinstance(value, dict):
        return {k: clean(v) for k, v in value.items() if k not in PRIVATE_FIELDS}
    if isinstance(value, list):
        return [clean(v) for v in value]
    if isinstance(value, str):
        if value.startswith(('[', '{')):
            try:
                return json.dumps(clean(json.loads(value)), ensure_ascii=False, separators=(',', ':'))
            except (ValueError, TypeError):
                pass
        value = WINDOWS_PATH.sub(lambda m: PureWindowsPath(m.group()).name, value)
        return re.sub(r'https://chatgpt[.]com/space/page_[A-Za-z0-9]+', 'owner-held-source-evidence', value)
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--exports-root', type=Path, required=True)
    args = parser.parse_args()
    EXPORTS = args.exports_root.resolve()
    SOURCE_ZIP = EXPORTS / 'workbench-ga4-query-2026-12-04-fill/workbench-ga4-query-2026-12-04-fill.zip'
    SOURCE_SITE = EXPORTS / 'workbench-site-window-2026-12-04-fill/workbench-import-candidate-owner-private-20261204-fill-v2/gsc_site_window_28day_reference.json'
    source_zip, source_site = SOURCE_ZIP.read_bytes(), SOURCE_SITE.read_bytes()
    assert sha(source_zip) == EXPECTED_ZIP, 'Source ZIP digest mismatch'
    assert sha(source_site) == EXPECTED_SITE, 'Site digest mismatch'
    z = zipfile.ZipFile(io.BytesIO(source_zip))
    assert z.testzip() is None, 'Source ZIP CRC failed'
    original_manifest = json.loads(z.read('manifest.json'))
    original = json.loads(source_site)
    datasets = {r['id']: 'gsc_site_window_28day_reference' for r in original}
    batches = [('gsc_site_window_28day_reference.json', source_site)]
    for batch in original_manifest['batches']:
        matches = [n for n in z.namelist() if n.endswith('/' + batch['file'])]
        assert len(matches) == 1, batch['file']
        payload = z.read(matches[0])
        assert sha(payload) == batch['sha256'], batch['file']
        rows = json.loads(payload)
        assert len(rows) == batch['rows'], batch['file']
        original.extend(rows)
        datasets.update({r['id']: batch['dataset'] for r in rows})
        batches.append((batch['file'], payload))
    assert len(original) == 9230
    assert len({r['id'] for r in original}) == 9230

    records = clean(original)
    for record in records:
        record['dataset'] = datasets[record['id']]
        note = record.get('sourceNote', '')
        fields = dict(re.findall(r'(\w+)=([^;]+)', note))
        for old, new in [('source_file', 'sourceFile'), ('source_sha256', 'sourceSha256')]:
            if old in fields:
                record[new] = fields[old].strip()
        if 'source_row' in fields:
            record['sourceRow'] = int(fields['source_row'].strip())
        if 'eventName' in fields:
            record['eventName'] = fields['eventName'].strip()
            record['eventCount'] = int(float(fields['eventCount'].strip()))
    counts = Counter(r['source'] for r in records)
    assert counts == {'GSC': 9001, 'GA4': 229}, counts
    event_rows = [r for r in records if r['source'] == 'GA4' and 'eventName' in r]
    assert len(event_rows) == 163 and all('eventCount' in r for r in event_rows)
    for src, dst in zip(original, records):
        for field in ('id', 'siteId', 'source', 'grain', 'dateStart', 'dateEnd', 'property', 'clicks', 'impressions', 'position', 'sessions', 'activeUsers', 'views', 'keyEvents', 'query', 'page', 'aggregationRole'):
            assert src.get(field) == dst.get(field), (src['id'], field)
    DEST.mkdir(parents=True, exist_ok=True)
    files = []

    def write(relative: str, data: bytes, role: str, rows=None, source_hash=None):
        path = DEST / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        item = {'path': f'{PREFIX}/{relative}', 'sha256': sha(data), 'bytes': len(data), 'role': role}
        if rows is not None:
            item['records'] = rows
        if source_hash:
            item['sourceSha256'] = source_hash
        files.append(item)
        return item

    lines = b''.join((json.dumps(r, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n').encode('utf-8') for r in records)
    metrics = write('metrics.jsonl.gz', gzip.compress(lines, mtime=0), 'bot_metrics', len(records))
    csv_sources = {
        'gsc_site_window_28day.csv': (EXPORTS / 'workbench-site-window-2026-12-04-fill/gsc_site_window_28day.csv').read_bytes(),
        'gsc_28v28_site_window_comparison.csv': (EXPORTS / 'workbench-site-window-2026-12-04-fill/gsc_28v28_site_window_comparison.csv').read_bytes(),
        **{name: z.read(name) for name in ('gsc_query_window_28day.csv', 'gsc_query_coverage.csv', 'ga4_site.csv', 'ga4_landing.csv', 'ga4_events.csv', 'ga4_coverage.csv', 'ga4_api_quality.csv')},
    }
    for name, payload in csv_sources.items():
        reader = csv.DictReader(io.StringIO(payload.decode('utf-8-sig')))
        rows = [clean(r) for r in reader]
        out = io.StringIO(newline='')
        writer = csv.DictWriter(out, fieldnames=[f for f in reader.fieldnames if f not in PRIVATE_FIELDS], lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
        data = out.getvalue().encode('utf-8')
        role = 'coverage' if 'coverage' in name else 'comparison' if 'comparison' in name else 'api_quality' if 'quality' in name else 'source_csv'
        compressed = name.startswith('gsc_query_window')
        write('csv/' + name + ('.gz' if compressed else ''), gzip.compress(data, mtime=0) if compressed else data, role, len(rows), sha(payload))
    pending = clean(json.loads(z.read('pending_queue.json')))
    assert len(pending['requests']) == 14
    write('pending_query_jobs.json', encoded(pending), 'pending_queue', 14)

    bot_index = []
    fields = ['id', 'siteId', 'property', 'dateStart', 'dateEnd', 'dateTimezone', 'source', 'dataset', 'grain', 'aggregationRole', 'query', 'page', 'clicks', 'impressions', 'position', 'sessions', 'activeUsers', 'views', 'keyEvents', 'eventName', 'eventCount', 'country', 'device', 'sourceFile', 'sourceSha256', 'sourceRow']
    for dataset in sorted({r['dataset'] for r in records}):
        dataset_rows = [r for r in records if r['dataset'] == dataset]
        for part, offset in enumerate(range(0, len(dataset_rows), 500), 1):
            subset = dataset_rows[offset:offset+500]
            out = io.StringIO(newline='')
            writer = csv.DictWriter(out, fieldnames=fields, extrasaction='ignore', lineterminator='\n')
            writer.writeheader()
            writer.writerows(subset)
            item = write(f'bot/{dataset}_{part:03}.csv', out.getvalue().encode('utf-8'), 'public_bot_csv', len(subset))
            bot_index.append({**item, 'dataset': dataset, 'part': part, 'url': 'https://raw.githubusercontent.com/YYMIMI/gsc-data/main/' + item['path']})
    (ROOT / 'bot').mkdir(exist_ok=True)
    (ROOT / 'bot/index.json').write_bytes(encoded({'schemaVersion': 1, 'snapshotDate': SNAPSHOT, 'totalRecords': 9230, 'csvNullRepresentation': 'empty field', 'files': bot_index}))
    manifest = {
        'schemaVersion': 1, 'snapshotDate': SNAPSHOT,
        'generatedAt': datetime.now(timezone.utc).isoformat(),
        'format': 'seo26-bot-metrics/v1', 'repository': 'YYMIMI/gsc-data',
        'scope': 'Validated 2026-12-04 collection batch; not the complete workbench historical database',
        'metrics': metrics, 'counts': {'GSC': 9001, 'GA4': 229, 'total': 9230},
        'datasets': {'gscSiteReference': 48, 'gscQueryReference': 8953, 'ga4SiteDaily': 34, 'ga4OrganicLandingDaily': 32, 'ga4EventDailyReference': 163},
        'files': files,
        'workbenchImportStatus': 'pending_sync', 'lastVerifiedWorkbenchRevision': 169,
        'sourceEvidenceAvailability': 'Owner retains original Google API evidence; source hashes and row numbers are preserved in the export.',
        'sourceArtifacts': [
            {'name': SOURCE_ZIP.name, 'sha256': EXPECTED_ZIP, 'records': 9182},
            {'name': SOURCE_SITE.name, 'sha256': EXPECTED_SITE, 'records': 48},
        ],
        'privacy': {'heldSensitiveQueryRows': 6, 'includesCredentials': False, 'includesCustomerEnquiries': False, 'botAbsolutePathsRemoved': True, 'privateEvidenceLinksRemoved': True},
        'normalization': {'preserved': 'Original IDs, measurements, date windows, exact properties, query/page, nulls and aggregation roles', 'botOnlyFields': ['dataset', 'sourceFile', 'sourceSha256', 'sourceRow', 'eventName', 'eventCount'], 'workbenchImport': 'Public bot exports are not original workbench import files. Original candidates remain with the owner.'},
        'windows': {'GSC': {'previous': ['2026-10-04', '2026-10-31'], 'current': ['2026-11-01', '2026-11-28'], 'timezone': 'America/Los_Angeles'}, 'GA4': {'increment': ['2026-11-30', '2026-12-01'], 'timezone': 'per property'}},
        'gaps': {'pendingQueryJobs': 14, 'gscPermissionMissingSites': ['site_S03'], 'ga4SuccessNoRowsSites': ['site_B02', 'site_S05', 'site_S07', 'site_S09', 'site_BC01', 'site_SC01'], 'commonVerifiedPageCutoff': '2026-11-24'},
        'quota': {'collectionAttemptsRolling24h': 99, 'localOperationalCap': 99, 'googleOfficialLimitIsDifferent': True, 'githubUploadConsumesGoogleQuota': False},
    }
    manifest_bytes = encoded(manifest)
    (DEST / 'manifest.json').write_bytes(manifest_bytes)
    latest = {'schemaVersion': 1, 'snapshotDate': SNAPSHOT, 'repository': 'YYMIMI/gsc-data', 'manifest': {'path': f'{PREFIX}/manifest.json', 'sha256': sha(manifest_bytes)}, 'counts': manifest['counts'], 'workbenchImportStatus': 'pending_sync'}
    (ROOT / 'latest.json').write_bytes(encoded(latest))
    (ROOT / 'catalog.json').write_bytes(encoded({'schemaVersion': 1, 'latest': 'latest.json', 'snapshots': [latest]}))
    print(json.dumps({'records': len(records), 'counts': counts, 'files': len(files), 'manifestSha256': sha(manifest_bytes), 'gzipBytes': metrics['bytes'], 'exportEventNames': len({r['eventName'] for r in event_rows})}))


if __name__ == '__main__':
    main()
