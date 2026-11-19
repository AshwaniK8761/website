#!/usr/bin/env node
/**
 * scripts/migrateBase64ToStorage.js
 * ---------------------------------------------------------------------------------------------
 * Moves files that are stored as base64 TEXT inside the `experts` table into Supabase Storage,
 * and replaces them in the row with a short storage path / URL.
 *
 *   experts.documents.*.fileData / url = "data:application/pdf;base64,…"  → bucket "expert-documents" (PRIVATE)
 *                                                                           row keeps: filePath + file_path
 *   experts.img = "data:image/png;base64,…"                               → bucket "avatars" (PUBLIC, CDN cached)
 *                                                                           row keeps: the public https URL
 *
 * WHY: those blobs made every expert-list download hundreds of KB (the main cause of the
 * 16.94 GB egress). After this script, each expert row is ~1–2 KB.
 *
 * SAFE + REVERSIBLE:
 *   1. Default is a DRY RUN: it only prints what it would do. Nothing is changed.
 *   2. With --apply it FIRST writes a full JSON backup of every affected row to ./backups/
 *      (git-ignored), THEN uploads files, THEN updates each row (only `documents` / `img`).
 *      A row is only updated if it was not changed by someone else meanwhile (updated_at check).
 *   3. --restore <backup-file> puts the original `documents` / `img` values back exactly.
 *      (Uploaded storage files are left in place; they are harmless.)
 *
 * HOW TO RUN (from the project folder, with SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env):
 *   node scripts/migrateBase64ToStorage.js                      # dry run (report only)
 *   node scripts/migrateBase64ToStorage.js --apply              # backup + migrate
 *   node scripts/migrateBase64ToStorage.js --restore backups/experts-base64-backup-XXXX.json
 * ---------------------------------------------------------------------------------------------
 */
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { supabase } from '../server/supabaseClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BACKUP_DIR = path.join(ROOT, 'backups');
const DOC_BUCKET = 'expert-documents';
const AVATAR_BUCKET = 'avatars';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const restoreIdx = args.indexOf('--restore');
const RESTORE_FILE = restoreIdx >= 0 ? args[restoreIdx + 1] : null;

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const isDataUrl = (v) => typeof v === 'string' && v.startsWith('data:');

function parseDataUrl(v) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(v);
  if (!m) return null;
  const mime = m[1] || 'application/octet-stream';
  const buffer = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8');
  return { mime, buffer };
}

const EXT = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' };
const cleanName = (s) => String(s || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);

async function ensureBucket(name, isPublic) {
  const { data } = await supabase.storage.getBucket(name);
  if (data) return;
  const { error } = await supabase.storage.createBucket(name, { public: isPublic });
  if (error && !/already exists/i.test(error.message || '')) throw error;
  console.log(`  created bucket "${name}" (${isPublic ? 'public' : 'private'})`);
}

/**
 * Walks experts.documents and returns a list of { holder, key, field, dataUrl, label }
 * for every inline blob. `holder` is the object that contains the blob.
 */
function findDocumentBlobs(documents) {
  const found = [];
  if (!documents || typeof documents !== 'object') return found;
  const visit = (obj, label) => {
    if (!obj || typeof obj !== 'object') return;
    for (const field of ['fileData', 'file_data', 'url', 'data', 'base64']) {
      if (isDataUrl(obj[field])) found.push({ holder: obj, field, dataUrl: obj[field], label, name: obj.fileName || obj.file_name || obj.title || label });
    }
  };
  for (const [key, value] of Object.entries(documents)) {
    if (key === 'items' && value && typeof value === 'object') {
      for (const [ik, iv] of Object.entries(value)) visit(iv, ik);
    } else {
      visit(value, key);
    }
  }
  return found;
}

async function restore(file) {
  const backup = JSON.parse(fs.readFileSync(path.resolve(ROOT, file), 'utf8'));
  console.log(`Restoring ${backup.rows.length} expert rows from ${file} …`);
  let ok = 0;
  for (const row of backup.rows) {
    const patch = { documents: row.documents };
    if ('img' in row) patch.img = row.img;
    const { error } = await supabase.from('experts').update(patch).eq('id', row.id);
    if (error) console.error(`  ✗ ${row.id}: ${error.message}`);
    else ok++;
  }
  console.log(`Done. Restored ${ok}/${backup.rows.length} rows.`);
}

// ---------------------------------------------------------------------------------------------
// TWO-STEP MODE (preferred): copy + verify first, change rows later, only after approval.
//
//   node scripts/migrateBase64ToStorage.js --copy-only
//       1. writes a full JSON backup of every affected row to ./backups/
//       2. uploads every inline file to the PRIVATE bucket at a content-addressed path
//       3. downloads each uploaded file again and checks SHA-256 + size against the original
//       4. writes a manifest (./backups/experts-base64-copy-<time>.json). Rows are NOT touched.
//
//   node scripts/migrateBase64ToStorage.js --apply-manifest backups/experts-base64-copy-<time>.json
//       Replaces each blob in the row with the verified storage path from the manifest. Skips a
//       row if it changed since the copy (updated_at) or if a blob no longer matches its hash.
//       Undo: --restore with the backup file named in the manifest.
// ---------------------------------------------------------------------------------------------
const COPY_ONLY = args.includes('--copy-only');
const manifestIdx = args.indexOf('--apply-manifest');
const MANIFEST_FILE = manifestIdx >= 0 ? args[manifestIdx + 1] : null;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function downloadBuffer(bucket, storagePath) {
  const { data, error } = await supabase.storage.from(bucket).download(storagePath);
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
}

async function copyOnly() {
  console.log('=== COPY-ONLY: backup → upload → verify. Table rows are NOT changed. ===');
  const { data: experts, error } = await supabase.from('experts').select('id, email, updated_at, documents');
  if (error) throw error;
  const affected = experts.filter((e) => findDocumentBlobs(e.documents).length > 0);
  console.log(`Experts scanned: ${experts.length}. Rows with inline files: ${affected.length}.`);
  if (affected.length === 0) return;

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(BACKUP_DIR, `experts-base64-backup-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify({ createdAt: new Date().toISOString(), rows: affected.map((e) => ({ id: e.id, updated_at: e.updated_at, documents: e.documents })) }, null, 2));
  console.log(`Backup written: ${path.relative(ROOT, backupFile)}`);
  await ensureBucket(DOC_BUCKET, false);

  const manifest = { createdAt: new Date().toISOString(), bucket: DOC_BUCKET, backupFile: path.relative(ROOT, backupFile), rows: [] };
  let filesOk = 0;
  let filesBad = 0;
  for (const e of affected) {
    const entry = { id: e.id, updated_at: e.updated_at, blobs: [] };
    const seen = new Map();
    for (const b of findDocumentBlobs(e.documents)) {
      const parsed = parseDataUrl(b.dataUrl);
      if (!parsed) { console.error(`  ✗ ${e.id} ${b.label}.${b.field}: unparsable data URL`); filesBad++; continue; }
      const hash = sha256(parsed.buffer);
      let storagePath = seen.get(hash);
      if (!storagePath) {
        const ext = EXT[parsed.mime] || 'bin';
        const base = cleanName(String(b.name).replace(/\.[a-z0-9]+$/i, ''));
        storagePath = `${cleanName(e.id)}/${cleanName(b.label)}/migrated_${hash.slice(0, 16)}_${base}.${ext}`;
        const { error: upErr } = await supabase.storage.from(DOC_BUCKET).upload(storagePath, parsed.buffer, { contentType: parsed.mime, cacheControl: '31536000', upsert: false });
        if (upErr && !/exists|duplicate/i.test(upErr.message || '')) { console.error(`  ✗ ${e.id} ${b.label}: upload failed: ${upErr.message}`); filesBad++; continue; }
        const back = await downloadBuffer(DOC_BUCKET, storagePath);
        if (back.length !== parsed.buffer.length || sha256(back) !== hash) { console.error(`  ✗ ${e.id} ${b.label}: verification FAILED (${back.length} vs ${parsed.buffer.length} bytes)`); filesBad++; continue; }
        seen.set(hash, storagePath);
        filesOk++;
        console.log(`  ✓ ${e.id} ${b.label}: ${kb(parsed.buffer.length)} ${parsed.mime} uploaded and verified (sha256 ${hash.slice(0, 12)}…)`);
      }
      entry.blobs.push({ label: b.label, field: b.field, storagePath, sha256: hash, bytes: parsed.buffer.length, mime: parsed.mime });
    }
    manifest.rows.push(entry);
  }
  const manifestFile = path.join(BACKUP_DIR, `experts-base64-copy-${stamp}.json`);
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
  console.log(`\nVerified files: ${filesOk}, failed: ${filesBad}. Manifest: ${path.relative(ROOT, manifestFile)}`);
  console.log(filesBad ? 'Fix the failures before applying.' : `Next (after approval): node scripts/migrateBase64ToStorage.js --apply-manifest ${path.relative(ROOT, manifestFile)}`);
}

async function applyManifest(file) {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(ROOT, file), 'utf8'));
  console.log(`=== APPLY MANIFEST: ${manifest.rows.length} rows. Undo: --restore ${manifest.backupFile} ===`);
  let ok = 0;
  for (const m of manifest.rows) {
    const { data: row, error } = await supabase.from('experts').select('id, updated_at, documents').eq('id', m.id).maybeSingle();
    if (error || !row) { console.error(`  ✗ ${m.id}: ${error?.message || 'row not found'}`); continue; }
    if (row.updated_at !== m.updated_at) { console.warn(`  ! ${m.id}: row changed since the copy, skipped (run --copy-only again)`); continue; }
    const docs = JSON.parse(JSON.stringify(row.documents));
    const blobs = findDocumentBlobs(docs);
    let mismatch = false;
    for (const b of blobs) {
      const want = m.blobs.find((x) => x.label === b.label && x.field === b.field);
      const parsed = parseDataUrl(b.dataUrl);
      if (!want || !parsed || sha256(parsed.buffer) !== want.sha256) { mismatch = true; break; }
      delete b.holder[b.field];
      b.holder.filePath = want.storagePath; // what the document viewer reads
      b.holder.file_path = want.storagePath;
      b.holder.storageBucket = manifest.bucket;
    }
    if (mismatch) { console.warn(`  ! ${m.id}: a file no longer matches the manifest, skipped`); continue; }
    let q = supabase.from('experts').update({ documents: docs }).eq('id', m.id);
    if (row.updated_at) q = q.eq('updated_at', row.updated_at);
    const { data: upd, error: updErr } = await q.select('id');
    if (updErr || !upd?.length) { console.error(`  ✗ ${m.id}: ${updErr?.message || 'row changed during update'}`); continue; }
    ok++;
    console.log(`  ✓ ${m.id}: ${blobs.length} inline file(s) replaced by storage paths`);
  }
  console.log(`Done. Updated ${ok}/${manifest.rows.length} rows.`);
}

async function main() {
  if (RESTORE_FILE) return restore(RESTORE_FILE);
  if (COPY_ONLY) return copyOnly();
  if (MANIFEST_FILE) return applyManifest(MANIFEST_FILE);

  console.log(APPLY ? '=== APPLY MODE: backup → upload → update ===' : '=== DRY RUN (nothing will be changed). Use --apply to migrate. ===');

  const { data: experts, error } = await supabase.from('experts').select('*');
  if (error) throw error;

  const plan = [];
  let totalBefore = 0;
  let totalAfter = 0;
  for (const e of experts) {
    const docsClone = e.documents ? JSON.parse(JSON.stringify(e.documents)) : null;
    const blobs = findDocumentBlobs(docsClone);
    const imgBlob = isDataUrl(e.img) ? e.img : null;
    const before = Buffer.byteLength(JSON.stringify(e));
    totalBefore += before;
    if (blobs.length === 0 && !imgBlob) {
      totalAfter += before;
      continue;
    }
    const blobBytes = blobs.reduce((n, b) => n + b.dataUrl.length, 0) + (imgBlob ? imgBlob.length : 0);
    totalAfter += before - blobBytes;
    plan.push({ expert: e, docsClone, blobs, imgBlob, before, blobBytes });
  }

  console.log(`\nExperts scanned: ${experts.length}. Rows with inline files: ${plan.length}.`);
  for (const p of plan) {
    console.log(`  • ${p.expert.id} (${p.expert.email || p.expert.name}): ${p.blobs.length} document blob(s)${p.imgBlob ? ' + base64 photo' : ''}, row ${kb(p.before)} → ~${kb(p.before - p.blobBytes)}`);
  }
  console.log(`\nWhole experts table: ${kb(totalBefore)} → ~${kb(totalAfter)} per full download.`);

  if (!APPLY || plan.length === 0) {
    if (!APPLY) console.log('\nDry run finished. Re-run with --apply to migrate (a backup is written first).');
    return;
  }

  // 1) BACKUP FIRST
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const backupFile = path.join(BACKUP_DIR, `experts-base64-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(
    backupFile,
    JSON.stringify({ createdAt: new Date().toISOString(), rows: plan.map((p) => ({ id: p.expert.id, updated_at: p.expert.updated_at, documents: p.expert.documents, ...('img' in p.expert ? { img: p.expert.img } : {}) })) }, null, 2)
  );
  console.log(`\nBackup written: ${path.relative(ROOT, backupFile)}  (keep it until you've checked everything)`);

  await ensureBucket(DOC_BUCKET, false);
  await ensureBucket(AVATAR_BUCKET, true);

  // 2) UPLOAD + 3) UPDATE, one expert at a time
  let migrated = 0;
  for (const p of plan) {
    const id = p.expert.id;
    try {
      const uploadedByDataUrl = new Map(); // same file stored twice (fileData + url) → upload once
      for (const b of p.blobs) {
        let storagePath = uploadedByDataUrl.get(b.dataUrl);
        if (!storagePath) {
          const parsed = parseDataUrl(b.dataUrl);
          if (!parsed) throw new Error(`could not parse data URL in ${b.label}.${b.field}`);
          const ext = EXT[parsed.mime] || 'bin';
          const base = cleanName(String(b.name).replace(/\.[a-z0-9]+$/i, ''));
          storagePath = `${cleanName(id)}/${cleanName(b.label)}/migrated_${Date.now()}_${base}.${ext}`;
          const { error: upErr } = await supabase.storage.from(DOC_BUCKET).upload(storagePath, parsed.buffer, {
            contentType: parsed.mime,
            cacheControl: '31536000',
            upsert: false
          });
          if (upErr) throw upErr;
          uploadedByDataUrl.set(b.dataUrl, storagePath);
        }
        delete b.holder[b.field];
        b.holder.filePath = storagePath; // what the document viewer reads
        b.holder.file_path = storagePath;
        b.holder.storageBucket = DOC_BUCKET;
      }

      const patch = { documents: p.docsClone };
      if (p.imgBlob) {
        const parsed = parseDataUrl(p.imgBlob);
        if (!parsed) throw new Error('could not parse img data URL');
        const imgPath = `${cleanName(id)}/migrated_${Date.now()}.${EXT[parsed.mime] || 'png'}`;
        const { error: imgErr } = await supabase.storage.from(AVATAR_BUCKET).upload(imgPath, parsed.buffer, {
          contentType: parsed.mime,
          cacheControl: '31536000',
          upsert: false
        });
        if (imgErr) throw imgErr;
        patch.img = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(imgPath).data.publicUrl;
      }

      // Only update if nobody changed the row since we read it.
      let q = supabase.from('experts').update(patch).eq('id', id);
      if (p.expert.updated_at) q = q.eq('updated_at', p.expert.updated_at);
      const { data: updated, error: updErr } = await q.select('id');
      if (updErr) throw updErr;
      if (!updated || updated.length === 0) {
        console.warn(`  ! ${id}: row changed while migrating — skipped (run the script again).`);
        continue;
      }
      migrated++;
      console.log(`  ✓ ${id}: moved ${p.blobs.length} blob(s)${p.imgBlob ? ' + photo' : ''} to Storage`);
    } catch (err) {
      console.error(`  ✗ ${id}: ${err.message} — row left unchanged`);
    }
  }
  console.log(`\nDone. Migrated ${migrated}/${plan.length} rows. Backup: ${path.relative(ROOT, backupFile)}`);
  console.log('Next: open the admin KYC desk and an expert profile, view a document and a photo to confirm.');
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
