export const ENQUIRY_SOURCES = ['resend_form', 'resend_inbound'] as const;
export const ENQUIRY_STATUSES = ['confirmed', 'pending', 'excluded'] as const;
export const ENQUIRY_CHANNELS = ['organic', 'referral', 'direct', 'paid', 'social', 'unknown'] as const;

export type EnquirySource = (typeof ENQUIRY_SOURCES)[number];
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];
export type EnquiryChannel = (typeof ENQUIRY_CHANNELS)[number];

export interface EnquiryRow {
  id: string;
  siteId: string;
  siteDomain: string;
  occurredAt: string;
  localDate: string;
  source: EnquirySource;
  status: EnquiryStatus;
  channel: EnquiryChannel;
  pagePath: string | null;
  reviewedAt: string | null;
}

export interface EnquiryCoverage {
  coveredSiteDays: number;
  expectedSiteDays: number;
}

export interface EnquiryBucket extends EnquiryCoverage {
  start: string;
  end: string;
  confirmed: number | null;
  pending: number | null;
  excluded: number | null;
}

export interface EnquirySiteSummary {
  siteId: string;
  confirmed: number;
  pending: number;
  excluded: number;
  coveredDays: number;
  expectedDays: number;
}

export interface EnquiryReport {
  totals: Record<EnquiryStatus, number>;
  coverage: EnquiryCoverage;
  granularity: 'day' | 'week' | 'month';
  series: EnquiryBucket[];
  siteSummaries: EnquirySiteSummary[];
  rows: EnquiryRow[];
  page: number;
  total: number;
  pageSize: number;
  lastArchivedAt: string | null;
  sync: { enabled: boolean; lastSuccessAt: string | null };
}
