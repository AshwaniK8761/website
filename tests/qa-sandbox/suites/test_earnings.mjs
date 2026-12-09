import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { register, auth, j } from './lib.mjs';

const db = new PGlite();
const name = '../../../supabase/migrations/20261208_14_expert_earnings_summary';
try {
  await db.exec("create role anon; create role authenticated; create role service_role; create table wallet_transactions(user_email text,user_id text,user_role text,type text,status text,related_booking_id text,related_project_review_id text,amount numeric,created_at timestamptz)");
  const forward = await fs.readFile(new URL(name + '.sql', import.meta.url), 'utf8');
  await db.exec(forward);
  await db.exec(forward);
  await db.exec("insert into wallet_transactions values ('qa@sbx.test','e','expert','CREDIT','SUCCESS','b',null,100,now()),('qa@sbx.test','e','expert','CREDIT','SUCCESS',null,'r',25,now()),('qa@sbx.test','e','expert','CREDIT','FAILED',null,'r',300,now()),('qa@sbx.test','e','expert','CREDIT','SUCCESS',null,null,400,now()),('other@sbx.test','z','expert','CREDIT','SUCCESS','b',null,500,now())");
  const result = (await db.query("select expert_earnings_summary('qa@sbx.test',array['e']) as summary")).rows[0].summary;
  assert.equal(result.month,125);
  assert.deepEqual(result.weeks.map(row => row.amount),[0,0,0,125]);
  const rollback = await fs.readFile(new URL(name+'.rollback.sql',import.meta.url),'utf8');
  await db.exec(rollback);
  assert.equal((await db.query("select to_regprocedure('expert_earnings_summary(text,text[])') as fn")).rows[0].fn,null);
  await db.exec(forward);
} finally { await db.close(); }
const expert = await register('expert');
const summary = await j('GET','/api/expert/earnings-summary',null,auth(expert.token));
assert.equal(summary.s,200,JSON.stringify(summary.b));
assert.equal(summary.b.month,0);
assert.equal(summary.b.weeks.length,4);
console.log('PASS monthly and weekly earnings, owner filtering, rollback, reapply and expert API');
