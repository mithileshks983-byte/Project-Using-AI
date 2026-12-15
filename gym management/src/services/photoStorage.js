const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads', 'customers');
const UPLOAD_URL_PREFIX = '/uploads/customers/';

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
};

function supabaseConfig() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_STORAGE_KEY || '';
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'customer-photos';
  return { url, key, bucket };
}

function usesSupabaseStorage() {
  const { url, key } = supabaseConfig();
  return Boolean(url && key);
}

function makeFilename(file) {
  const ext = MIME_EXTENSIONS[file.mimetype] || '.jpg';
  return `customer-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
}

function storageHeaders(key, extra = {}) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...extra
  };
}

let bucketReady = null;

async function ensureBucket() {
  if (bucketReady) return bucketReady;
  const { url, key, bucket } = supabaseConfig();
  bucketReady = (async () => {
    const response = await fetch(`${url}/storage/v1/bucket`, {
      method: 'POST',
      headers: storageHeaders(key, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: true,
        file_size_limit: 5 * 1024 * 1024,
        allowed_mime_types: Object.keys(MIME_EXTENSIONS)
      })
    });
    // 201 = created, 400/409 = already exists
    if (!response.ok && ![400, 409].includes(response.status)) {
      const body = await response.text().catch(() => '');
      if (!/exists|duplicate/i.test(body)) {
        bucketReady = null;
        throw new Error(`Supabase storage bucket check failed (HTTP ${response.status}).`);
      }
    }
  })();
  try {
    await bucketReady;
  } catch (err) {
    bucketReady = null;
    throw err;
  }
  return bucketReady;
}

async function removeFileQuietly(filePath) {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[uploads] Could not remove temp file:', err.message);
  }
}

async function saveLocal(file, filename) {
  const target = path.join(UPLOAD_DIR, filename);
  await fs.promises.writeFile(target, file.buffer);
  return { photoPath: `${UPLOAD_URL_PREFIX}${filename}`, localPath: target };
}

async function saveSupabase(file, filename) {
  const { url, key, bucket } = supabaseConfig();
  await ensureBucket();
  const response = await fetch(`${url}/storage/v1/object/${bucket}/${filename}`, {
    method: 'POST',
    headers: storageHeaders(key, {
      'Content-Type': file.mimetype || 'image/jpeg',
      'x-upsert': 'true',
      'cache-control': 'public, max-age=31536000'
    }),
    body: file.buffer
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Photo upload to Supabase Storage failed (HTTP ${response.status})${body ? `: ${body.slice(0, 160)}` : ''}`);
  }
  return {
    photoPath: `${url}/storage/v1/object/public/${bucket}/${filename}`,
    localPath: null
  };
}

/**
 * Save an uploaded client photo. Uses Supabase Storage when configured
 * (required on Vercel), otherwise local disk under public/uploads/customers.
 */
async function savePhoto(file) {
  if (!file) return null;
  const filename = makeFilename(file);
  if (usesSupabaseStorage()) {
    return saveSupabase(file, filename);
  }
  if (process.env.VERCEL) {
    const err = new Error('Photo storage is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.');
    err.status = 400;
    throw err;
  }
  return saveLocal(file, filename);
}

async function removePhotoByPath(photoPath) {
  if (!photoPath || typeof photoPath !== 'string') return;

  if (photoPath.startsWith(UPLOAD_URL_PREFIX)) {
    const relative = photoPath.slice(1);
    const resolved = path.resolve(PUBLIC_DIR, relative);
    const root = path.resolve(UPLOAD_DIR) + path.sep;
    if (!resolved.startsWith(root) || path.basename(resolved) === '.gitkeep') return;
    await removeFileQuietly(resolved);
    return;
  }

  const { url, key, bucket } = supabaseConfig();
  const prefix = `${url}/storage/v1/object/public/${bucket}/`;
  if (url && key && photoPath.startsWith(prefix)) {
    const filename = photoPath.slice(prefix.length);
    if (!filename || filename.includes('/')) return;
    try {
      const response = await fetch(`${url}/storage/v1/object/${bucket}/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
        headers: storageHeaders(key)
      });
      if (!response.ok && response.status !== 404) {
        console.error('[uploads] Supabase Storage delete failed:', response.status);
      }
    } catch (err) {
      console.error('[uploads] Supabase Storage delete error:', err.message);
    }
  }
}

module.exports = {
  MIME_EXTENSIONS,
  savePhoto,
  removePhotoByPath,
  removeFileQuietly,
  usesSupabaseStorage
};
