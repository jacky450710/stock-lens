// Intentionally empty by default.
// Add Drizzle tables here when the site actually needs a database.
// See examples/d1/db/schema.ts for an opt-in example.
import {sqliteTable,text,integer,primaryKey} from 'drizzle-orm/sqlite-core';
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
 id:text('id').primaryKey(),email:text('email').notNull(),credits:integer('credits').notNull().default(5),expiresAt:integer('expires_at').notNull().default(0),suspended:integer('suspended').notNull().default(0),createdAt:integer('created_at').notNull(),lastRequestAt:integer('last_request_at').notNull().default(0)
});
export const analyses=sqliteTable('member_analyses',{
 memberId:text('member_id').notNull().references(()=>members.id),stockId:text('stock_id').notNull(),tradeDate:text('trade_date').notNull(),charged:integer('charged').notNull(),createdAt:integer('created_at').notNull()
},t=>[primaryKey({columns:[t.memberId,t.stockId,t.tradeDate]})]);
export const memberActions=sqliteTable('member_actions',{
 id:text('id').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),actorId:text('actor_id').notNull(),action:text('action').notNull(),note:text('note').notNull(),createdAt:integer('created_at').notNull()
});
