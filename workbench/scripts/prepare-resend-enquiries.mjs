import { readFile, stat, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';

// Each rule corresponds to an observed website form notification template.
// Templates without their own Website field need a reviewed envelope route.
const templates = [
  { code: 'S02', domain: 'sydneyroofmend.com.au', subject: /^Ellis roof repair enquiry — /i, title: 'New Ellis roof repair enquiry', website: true },
  { code: 'S06', domain: 'thesydneycarpenter.com.au', subject: /^Sydney carpentry enquiry — /i, title: 'New Sydney carpentry enquiry', website: true },
  { code: 'S07', domain: 'sydneyhandymancrew.com.au', subject: /^Ellis Sydney handyman enquiry — /i, title: 'New Sydney handyman enquiry for Jamie', website: true },
  { code: 'S08', domain: 'sydneyplumbingrepairs.com.au', subject: /^Sydney plumbing enquiry · /i, title: 'New Sydney plumbing enquiry', website: true },
  { code: 'S09', domain: 'sydneywaterprooftiling.com.au', subject: /^Ellis waterproofing & tiling enquiry — /i, title: 'New Sydney waterproofing and tiling enquiry', website: true },
  { code: 'B06', domain: 'melonebrisbane.com.au', subject: /^[A-Za-z0-9_-]{8,120} — New Brisbane handyman enquiry — /i, subjectReference: true },
  { code: 'B08', domain: 'melonecarpentry.com.au', subject: /^[A-Za-z0-9_-]{8,120} — New Brisbane carpentry enquiry — /i, subjectReference: true },
  { code: 'B11', domain: 'melonerenovations.com.au', subject: /^[A-Za-z0-9_-]{8,120} — Brisbane renovation enquiry — /i, title: 'New Mel One Brisbane renovation enquiry', subjectReference: true },
  { code: 'B01', domain: 'brisbanecustomblinds.com.au', subject: /^Brisbane curtain enquiry — /i, title: 'New Brisbane Curtains Online enquiry' },
  { code: 'B02', domain: 'ellisservicesappliancerepairs.com.au', subject: /^Brisbane appliance repair enquiry - /i, title: 'Brisbane appliance repair enquiry' },
  { code: 'B03', domain: 'ellisserviceselectrician.com.au', subject: /^Brisbane electrical enquiry - /i, title: 'Brisbane electrical enquiry' },
  { code: 'B04', domain: 'ellisservicesplumbing.com.au', subject: /^Plumbing enquiry - /i, title: 'Brisbane plumbing enquiry' },
  { code: 'B05', domain: 'ellisservicesroofrepairs.com.au', subject: /^Roof repair enquiry - /i, title: 'Brisbane roof repair enquiry' },
  { code: 'S05', domain: 'sydneyrenovationworks.com.au', subject: /^Ellis Sydney enquiry — /i, title: 'New Ellis Sydney building services enquiry' },
];

const maxExportBytes = 30 * 1024 * 1024;
const maxRowsPerBatch = 100;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mail = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const realSendStates = new Set(['sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'delivery_delayed', 'suppressed']);
const channels = new Map([
  ['organic search', 'organic'], ['google organic search', 'organic'],
  ['google ads', 'paid'], ['paid search', 'paid'], ['paid social', 'paid'],
  ['facebook / instagram', 'social'], ['facebook', 'social'], ['instagram', 'social'],
  ['tiktok', 'social'], ['youtube', 'social'], ['friend or family referral', 'referral'],
  ['referral', 'referral'], ['word of mouth', 'referral'], ['direct', 'direct'],
]);

function emailAddress(value) {
  if (typeof value !== 'string') return null;
  const address = (value.match(/<([^<>]+)>\s*$/)?.[1] ?? value).trim().toLowerCase();
  return mail.test(address) ? address : null;
}

function matchingEnvelope(record, routes, domain) {
  const sender = emailAddress(record.from);
  const recipients = Array.isArray(record.to) ? record.to.map(emailAddress) : [];
  // Match the whole destination envelope. Extra recipients make attribution ambiguous.
  return Boolean(sender && recipients.length === 1 && routes.get(domain)?.some(
    (route) => route.sender === sender && route.recipient === recipients[0],
  ));
}

function reviewedRoutes(config) {
  const routes = new Map();
  if (!Array.isArray(config)) throw new Error('Invalid reviewed routes format.');
  for (const entry of config) {
    const domain = entry?.siteDomain;
    const sender = emailAddress(entry?.sender);
    const recipient = emailAddress(entry?.recipient);
    if (!templates.some((template) => template.domain === domain) || !sender || !recipient) {
      throw new Error('Invalid reviewed route. Use an exact supported site, sender and recipient.');
    }
    routes.set(domain, [...(routes.get(domain) ?? []), { sender, recipient }]);
  }
  return routes;
}

function timestamp(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d{1,9})?(Z|[+-]\d{2}(?::?\d{2})?)$/i.exec(value.trim());
  if (!m) return null;
  const date = new Date(`${m[1]}T00:00:00Z`);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== m[1]) return null;
  const offset = m[4].toUpperCase();
  const zone = /^[+-]\d{2}$/.test(offset) ? `${offset}:00` : offset;
  const [hour, minute, second] = m[2].split(':').map(Number);
  if (hour > 23 || minute > 59 || second > 59) return null;
  const instant = new Date(`${m[1]}T${m[2]}${(m[3] ?? '').slice(0, 4)}${zone}`);
  return Number.isFinite(instant.valueOf()) ? instant.toISOString() : null;
}

function templateHeader(record) {
  const raw = typeof record.text === 'string' && record.text.trim()
    ? record.text
    : typeof record.html === 'string'
      ? record.html.replace(/<\/(?:tr|p|h[1-6]|div)>|<br\s*\/?>/gi, '\n')
        .replace(/<\/th>(?=\s*<td\b)/gi, ': ')
        .replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
      : '';
  const header = [];
  for (const line of raw.slice(0, 16000).split(/\r?\n/).slice(0, 35)) {
    const clean = line.trim();
    if (/^(?:job (?:details|description)|project details|issue|what needs doing|message)\s*:/i.test(clean)) break;
    if (clean) header.push(clean);
  }
  return header;
}

function field(header, label) {
  const values = header.filter((line) => line.toLowerCase().startsWith(label.toLowerCase() + ':'))
    .map((line) => line.slice(label.length + 1).trim()).filter(Boolean);
  return values.length === 1 ? values[0] : null;
}

function knownWebsite(value, domain) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      !url.search && !url.hash && url.pathname === '/' &&
      url.hostname.replace(/^www\./i, '').toLowerCase() === domain;
  } catch {
    return false;
  }
}

function pagePath(value) {
  // Keep only a constrained relative slug and discard query parameters,
  // fragments, URLs, email-shaped content, and numeric identifiers.
  const path = value?.split(/[?#]/, 1)[0];
  if (!path || path.length > 180 || !/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]*\/?$/i.test(path)) return undefined;
  if (/\/\//.test(path) || /\d{5}/.test(path)) return undefined;
  return path;
}

function examine(record, routes) {
  if (!record || typeof record !== 'object' ||
      typeof record.id !== 'string' || !uuid.test(record.id) ||
      !realSendStates.has(record.last_event)) return { reason: 'unverified_event' };
  const occurredAt = timestamp(record.created_at);
  if (!occurredAt || typeof record.subject !== 'string') return { reason: 'unverified_event' };
  if (/(?:^|\s)(?:your .* enquir[yi]|we received your|thank you for|confirmation)|您的|感谢|感謝/i.test(record.subject)) {
    return { reason: 'customer_acknowledgement' };
  }
  const header = templateHeader(record);
  const reference = field(header, 'Reference') ?? field(header, 'Lead ID');
  const testMarker = /(?:^|[^a-z0-9])(?:test|smoke[- ]?test|qa[-_ ]?test|sandbox|internal[-_ ]?test)(?:$|[^a-z0-9])/i;
  if (testMarker.test(record.subject) ||
      ['Name', 'Email', 'Customer email'].some((label) => testMarker.test(field(header, label) ?? '')) ||
      [record.from, ...(Array.isArray(record.to) ? record.to : [])].some((address) =>
        /@resend\.dev$/i.test(emailAddress(address) ?? ''))) return { reason: 'test_notification' };
  if (!reference || !/^[a-z0-9_-]{8,120}$/i.test(reference)) return { reason: 'unverified_template' };
  const site = templates.find((candidate) => candidate.subject.test(record.subject) &&
    (!candidate.title || header[0]?.toLowerCase() === candidate.title.toLowerCase()) &&
    (!candidate.subjectReference || record.subject.startsWith(reference + ' — ')) &&
    (candidate.website
      ? knownWebsite(field(header, 'Website'), candidate.domain)
      : matchingEnvelope(record, routes, candidate.domain)));
  if (!site) return { reason: 'unverified_template' };
  const channel = channels.get((field(header, 'How they found us') ?? '').toLowerCase()) ?? 'unknown';
  const path = pagePath(field(header, 'Source page'));
  return { result: {
    siteId: `site_${site.code}`,
    siteDomain: site.domain,
    occurredAt,
    source: 'resend_form',
    sourceEventId: record.id.toLowerCase(),
    status: 'pending',
    channel,
    ...(path ? { pagePath: path } : {}),
  } };
}

export function prepareEnquiryImport(input, config = []) {
  const items = Array.isArray(input) ? input : input?.records ?? input?.data;
  if (!Array.isArray(items)) throw new Error('Input must be a saved Resend sent email details array.');
  const routes = reviewedRoutes(config);
  const counts = { seen: items.length, candidates: 0, customer_acknowledgement: 0, test_notification: 0, unverified_template: 0, unverified_event: 0, duplicates: 0 };
  const records = [];
  const seen = new Set();
  for (const item of items) {
    const { result, reason } = examine(item, routes);
    if (!result) { counts[reason]++; continue; }
    if (seen.has(result.sourceEventId)) { counts.duplicates++; continue; }
    seen.add(result.sourceEventId);
    records.push(result);
  }
  records.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.sourceEventId.localeCompare(b.sourceEventId));
  counts.candidates = records.length;
  // A saved excerpt of provider email records never proves time coverage.
  return { data: { records, coverage: [] }, counts };
}

async function readJson(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size > maxExportBytes) throw new Error('Input must be a JSON file of at most 30 MB.');
  try {
    return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Unable to read a valid JSON export.');
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    input: { type: 'string' }, routes: { type: 'string' }, output: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help || !values.input) {
    console.log('Usage: node scripts/prepare-resend-enquiries.mjs --input <saved GET export.json> [--routes <reviewed routes.json>] [--output <workbench candidates.json>]');
    console.log('No output path runs in preview mode. Reviewed routes are an array of {siteDomain, sender, recipient}.');
    console.log('Exports over 100 candidates are split into numbered workbench import files.');
    if (!values.help) process.exitCode = 2;
    return;
  }
  const { data, counts } = prepareEnquiryImport(await readJson(values.input), values.routes ? await readJson(values.routes) : []);
  let filesWritten = 0;
  if (values.output && data.records.length) {
    const ext = extname(values.output);
    if (ext.toLowerCase() !== '.json') throw new Error('Output must use the .json extension.');
    const batches = Math.ceil(data.records.length / maxRowsPerBatch);
    const paths = Array.from({ length: batches }, (_, index) => batches === 1 ? values.output :
      `${values.output.slice(0, -ext.length)}-${String(index + 1).padStart(3, '0')}-of-${String(batches).padStart(3, '0')}${ext}`);
    for (const path of paths) {
      const existing = await stat(path).catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (existing) throw new Error('An output path already exists.');
    }
    for (const [index, path] of paths.entries()) {
      const records = data.records.slice(index * maxRowsPerBatch, (index + 1) * maxRowsPerBatch);
      await writeFile(path, JSON.stringify({ records, coverage: [] }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      filesWritten++;
    }
  }
  console.log(JSON.stringify({ ...counts, fileWritten: filesWritten > 0, filesWritten, coverageDays: 0 }));
}

if (process.argv[1]?.endsWith('prepare-resend-enquiries.mjs')) {
  main().catch(() => {
    console.error('Candidate export failed. Check JSON input, reviewed routes and output paths.');
    process.exitCode = 1;
  });
}
