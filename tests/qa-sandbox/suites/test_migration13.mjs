import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const base = new URL('../../../supabase/migrations/20261208_13_kyc_bucket_limits.sql', import.meta.url);
const forward = await fs.readFile(base, 'utf8');
const rollback = await fs.readFile(new URL(base.href.replace('.sql', '.rollback.sql')), 'utf8');
const values = async () => (await db.query("select file_size_limit, allowed_mime_types from storage.buckets where id='expert-documents'")).rows[0];
try {
  await db.exec("create role anon; create role authenticated; create schema storage; create table storage.buckets(id text primary key, public boolean, file_size_limit bigint, allowed_mime_types text[]); insert into storage.buckets values ('expert-documents',false,12345,array['application/pdf','text/plain'])");
  const original = await values();
  await db.exec(forward);
  await db.exec(forward);
  assert.deepEqual(await values(), {file_size_limit:10485760, allowed_mime_types:['application/pdf']});
  await db.exec(rollback);
  assert.deepEqual(await values(), original);
  await db.exec(forward);
  assert.equal((await values()).file_size_limit,10485760);
  console.log('PASS migration 13 preserves previous bucket limits across repeat, rollback and reapply');
} finally { await db.close(); }
