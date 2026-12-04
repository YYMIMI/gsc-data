import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const appMeta = sqliteTable('seo_app_meta', {
  key: text('key').primaryKey(), revision: integer('revision').notNull().default(0), mutationToken: text('mutation_token').notNull().default(''),
});
export const records = sqliteTable('seo_records', {
  entity: text('entity').notNull(), id: text('id').notNull(), data: text('data').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [primaryKey({columns:[table.entity, table.id]})]);
export const auditEvents = sqliteTable('seo_audit_events', {
  id: text('id').primaryKey(), timestamp: text('timestamp').notNull(), actor: text('actor').notNull(), action: text('action').notNull(), entity: text('entity').notNull(), recordId: text('record_id').notNull(), note: text('note').notNull(), before: text('before').notNull(), after: text('after').notNull(),
});
export const importBatches = sqliteTable('seo_import_batches', {
  id: text('id').primaryKey(), data: text('data').notNull(), importedAt: text('imported_at').notNull(),
});

export const enquiries = sqliteTable('seo_enquiries', {
  id: text('id').primaryKey(),
  fingerprint: text('fingerprint').notNull(),
  siteId: text('site_id').notNull(),
  siteDomain: text('site_domain').notNull(),
  occurredAt: text('occurred_at').notNull(),
  localDate: text('local_date').notNull(),
  source: text('source', { enum: ['resend_form', 'resend_inbound'] }).notNull(),
  status: text('status', { enum: ['confirmed', 'pending', 'excluded'] }).notNull(),
  channel: text('channel', { enum: ['organic', 'referral', 'direct', 'paid', 'social', 'unknown'] }).notNull(),
  pagePath: text('page_path'),
  archivedAt: text('archived_at').notNull(),
  reviewedAt: text('reviewed_at'),
}, table => [index('seo_enquiries_site_date_idx').on(table.siteId, table.localDate)]);

export const enquiryCoverage = sqliteTable('seo_enquiry_coverage', {
  siteId: text('site_id').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  source: text('source', { enum: ['resend_form', 'resend_inbound'] }).notNull(),
  observedAt: text('observed_at').notNull(),
}, table => [primaryKey({ columns: [table.siteId, table.source, table.startDate, table.endDate] })]);
