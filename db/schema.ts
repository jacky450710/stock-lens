// Intentionally empty by default.
// Add Drizzle tables here when the site actually needs a database.
// See examples/d1/db/schema.ts for an opt-in example.
import {sqliteTable,text,integer,real,primaryKey,uniqueIndex} from 'drizzle-orm/sqlite-core';
export const dataSnapshots=sqliteTable('data_snapshots',{
 key:text('key').primaryKey(),
 payload:text('payload').notNull(),
 dataDate:text('data_date'),
 updatedAt:integer('updated_at').notNull()
});
export const dataSnapshotChunks=sqliteTable('data_snapshot_chunks',{
 key:text('key').notNull(),
 chunkIndex:integer('chunk_index').notNull(),
 payload:text('payload').notNull()
},table=>[primaryKey({columns:[table.key,table.chunkIndex]})]);
export const members=sqliteTable('members',{
 id:text('id').primaryKey(),email:text('email').notNull(),credits:integer('credits').notNull().default(5),expiresAt:integer('expires_at').notNull().default(0),suspended:integer('suspended').notNull().default(0),createdAt:integer('created_at').notNull(),lastRequestAt:integer('last_request_at').notNull().default(0),status:text('status').notNull().default('trial'),role:text('role').notNull().default('member'),lastLoginAt:integer('last_login_at'),opensCount:integer('opens_count').notNull().default(0)
});
export const analyses=sqliteTable('member_analyses',{
 memberId:text('member_id').notNull().references(()=>members.id),stockId:text('stock_id').notNull(),tradeDate:text('trade_date').notNull(),charged:integer('charged').notNull(),createdAt:integer('created_at').notNull()
},t=>[primaryKey({columns:[t.memberId,t.stockId,t.tradeDate]})]);
export const memberActions=sqliteTable('member_actions',{
 id:text('id').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),actorId:text('actor_id').notNull(),action:text('action').notNull(),note:text('note').notNull(),createdAt:integer('created_at').notNull()
});

export const adjustedPriceHistory=sqliteTable('adjusted_price_history',{
 symbol:text('symbol').notNull(),tradeDate:text('trade_date').notNull(),open:real('open').notNull(),high:real('high').notNull(),low:real('low').notNull(),close:real('close').notNull(),volume:real('volume').notNull(),adjustmentFactor:real('adjustment_factor').notNull(),corporateActionRevision:text('corporate_action_revision').notNull(),source:text('source').notNull(),updatedAt:text('updated_at').notNull()
},t=>[primaryKey({columns:[t.symbol,t.tradeDate]})]);
export const valuationSnapshots=sqliteTable('valuation_snapshots',{symbol:text('symbol').notNull(),tradeDate:text('trade_date').notNull(),payload:text('payload').notNull(),updatedAt:integer('updated_at').notNull()},t=>[primaryKey({columns:[t.symbol,t.tradeDate]})]);
export const monthlyRevenueHistory=sqliteTable('monthly_revenue_history',{symbol:text('symbol').notNull(),revenueMonth:text('revenue_month').notNull(),payload:text('payload').notNull(),source:text('source').notNull(),updatedAt:integer('updated_at').notNull()},t=>[primaryKey({columns:[t.symbol,t.revenueMonth]})]);
export const companyProfiles=sqliteTable('company_profiles',{symbol:text('symbol').primaryKey(),payload:text('payload').notNull(),source:text('source').notNull(),dataDate:text('data_date'),updatedAt:integer('updated_at').notNull()});
export const emailAccounts=sqliteTable('email_accounts',{id:text('id').primaryKey().references(()=>members.id),email:text('email').notNull(),passwordHash:text('password_hash').notNull(),salt:text('salt').notNull(),verified:integer('verified').notNull().default(0),createdAt:integer('created_at').notNull()},t=>[uniqueIndex('email_accounts_email_unique').on(t.email)]);
export const emailSessions=sqliteTable('email_sessions',{tokenHash:text('token_hash').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),expiresAt:integer('expires_at').notNull()});
export const emailVerifications=sqliteTable('email_verifications',{tokenHash:text('token_hash').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),expiresAt:integer('expires_at').notNull()});

export const institutionalDailyHistory=sqliteTable('institutional_daily_history',{
 symbol:text('symbol').notNull(),market:text('market').notNull(),tradeDate:text('trade_date').notNull(),foreign:integer('foreign'),investmentTrust:integer('investment_trust'),dealer:integer('dealer'),totalInstitutional:integer('total_institutional'),source:text('source').notNull(),updatedAt:integer('updated_at').notNull()
},t=>[primaryKey({columns:[t.symbol,t.market,t.tradeDate]})]);

export const analysisHistory=sqliteTable('analysis_history',{id:text('id').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),stockId:text('stock_id').notNull(),companyName:text('company_name').notNull(),tradeDate:text('trade_date').notNull(),charged:integer('charged').notNull(),createdAt:integer('created_at').notNull()});
export const membershipPeriods=sqliteTable('membership_periods',{id:text('id').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),startsAt:integer('starts_at').notNull(),expiresAt:integer('expires_at').notNull(),actorId:text('actor_id').notNull(),createdAt:integer('created_at').notNull()});
export const adminActions=sqliteTable('admin_actions',{id:text('id').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),actorId:text('actor_id').notNull(),action:text('action').notNull(),note:text('note').notNull(),beforeState:text('before_state').notNull(),afterState:text('after_state').notNull(),createdAt:integer('created_at').notNull()});

export const etfMaster=sqliteTable('etf_master',{etfCode:text('etf_code').primaryKey(),etfName:text('etf_name').notNull(),issuer:text('issuer').notNull(),kind:text('kind').notNull(),listedMarket:text('listed_market').notNull(),category:text('category').notNull(),benchmark:text('benchmark'),strategy:text('strategy'),status:text('status').notNull(),source:text('source').notNull(),fetchedAt:text('fetched_at').notNull()});
export const etfHoldingsReports=sqliteTable('etf_holdings_reports',{etfCode:text('etf_code').notNull(),dataDate:text('data_date').notNull(),source:text('source').notNull(),completeness:text('completeness').notNull(),payload:text('payload').notNull(),fetchedAt:text('fetched_at').notNull()},t=>[primaryKey({columns:[t.etfCode,t.dataDate]})]);
export const etfRefreshStatus=sqliteTable('etf_refresh_status',{etfCode:text('etf_code').primaryKey(),completeness:text('completeness').notNull(),reason:text('reason'),checkedAt:text('checked_at').notNull(),source:text('source')});

export const etfSourceStatus=sqliteTable('etf_source_status',{etfCode:text('etf_code').primaryKey(),adapter:text('adapter'),mapping:text('mapping').notNull(),payload:text('payload').notNull(),checkedAt:text('checked_at').notNull(),lastSuccessAt:text('last_success_at'),nextRetry:text('next_retry')});
export const etfRetryQueue=sqliteTable('etf_retry_queue',{etfCode:text('etf_code').primaryKey(),targetDate:text('target_date').notNull(),attempts:integer('attempts').notNull().default(0),nextRetry:text('next_retry'),lastReason:text('last_reason'),status:text('status').notNull(),updatedAt:text('updated_at').notNull()});
export const etfBackfillJobs=sqliteTable('etf_backfill_jobs',{id:text('id').primaryKey(),leaseToken:text('lease_token').notNull(),leaseUntil:integer('lease_until').notNull(),payload:text('payload').notNull()});
