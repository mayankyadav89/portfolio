/**
 * lib/resume-storage.js
 * Unified resume version & PDF binary storage supporting:
 *   1. Local filesystem (storage/resume/) in local dev
 *   2. Vercel Blob (BLOB_READ_WRITE_TOKEN via @vercel/blob)
 *   3. Upstash Redis / Vercel KV REST API (UPSTASH_REDIS_REST_* or KV_REST_API_*)
 *   4. GitHub Repository Contents API (GITHUB_TOKEN + GITHUB_REPO)
 *   5. Serverless /tmp + bundled repo seed fallback (when no external DB/Blob is wired)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { isServerless } = require('./admin-auth');

const BUNDLED_STORAGE_ROOT = path.join(process.cwd(), 'storage', 'resume');
const BUNDLED_METADATA_FILE = path.join(BUNDLED_STORAGE_ROOT, 'metadata.json');
const BUNDLED_VERSIONS_DIR = path.join(BUNDLED_STORAGE_ROOT, 'versions');
const BUNDLED_ACTIVE_PDF = path.join(BUNDLED_STORAGE_ROOT, 'current.pdf');

const TMP_STORAGE_ROOT = path.join(os.tmpdir(), 'itsmayank-portfolio-resume');
const MAX_UPLOAD_BYTES_LOCAL = 10 * 1024 * 1024;
const MAX_UPLOAD_BYTES_SERVERLESS = 3.2 * 1024 * 1024; // ~4.5 MB JSON body ceiling after base64 overhead

const BLOB_PREFIX = 'portfolio-resume';
const BLOB_METADATA_PATH = `${BLOB_PREFIX}/metadata.json`;
const BLOB_CURRENT_PATH = `${BLOB_PREFIX}/current.pdf`;

const REDIS_METADATA_KEY = 'portfolio:resume:metadata';
const REDIS_PDF_KEY_PREFIX = 'portfolio:resume:pdf:';

let cachedBlobAccess = null;

function loadVercelBlobSdk() {
  try {
    return require('@vercel/blob');
  } catch {
    return null;
  }
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

function getGithubConfig() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const repo =
    process.env.GITHUB_REPO ||
    (process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
      ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}`
      : null);
  if (token && repo && repo.includes('/')) {
    return {
      token,
      repo,
      branch: process.env.GITHUB_BRANCH || process.env.VERCEL_GIT_COMMIT_REF || 'main'
    };
  }
  return null;
}

function getStorageBackendName() {
  const override = process.env.RESUME_STORAGE_MODE;
  if (override) return override;

  if (!isServerless()) {
    return 'disk';
  }
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return 'vercel-blob';
  }
  if (getRedisConfig()) {
    return 'upstash-redis';
  }
  if (getGithubConfig()) {
    return 'github-contents';
  }
  return 'ephemeral-tmp';
}

function sanitizeVersionId(versionId) {
  const str = String(versionId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(str)) {
    return null;
  }
  return str;
}

function sanitizeStoredFilename(storedFilename) {
  const base = path.basename(String(storedFilename || '').trim());
  if (!base || base === '.' || base === '..') return null;
  return base;
}

function readBundledMetadata() {
  try {
    if (fs.existsSync(BUNDLED_METADATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BUNDLED_METADATA_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.history)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[ResumeStorage] Failed reading bundled metadata.json:', err.message);
  }

  // Synthesize minimal metadata if bundled PDF exists without metadata.json
  const pdfBuf = findBundledFallbackPdf();
  if (!pdfBuf) {
    return { activeVersionId: null, current: null, history: [] };
  }

  const statPath = findBundledFallbackPdfPath();
  const stat = statPath ? fs.statSync(statPath) : null;
  const sha256 = crypto.createHash('sha256').update(pdfBuf).digest('hex');
  const initialVersion = {
    id: 'v_initial_bundled',
    filename: statPath ? path.basename(statPath) : 'Resume_Mayank_Yadav.pdf',
    storedFilename: 'Resume_Mayank_Yadav_Initial.pdf',
    size: pdfBuf.length,
    mimeType: 'application/pdf',
    uploadedAt: stat ? stat.mtime.toISOString() : new Date().toISOString(),
    sha256,
    versionNumber: 1,
    notes: 'Bundled repository resume'
  };

  return {
    activeVersionId: initialVersion.id,
    current: initialVersion,
    history: [initialVersion]
  };
}

function findBundledFallbackPdfPath(storedFilename = null) {
  const candidates = [];
  if (storedFilename) {
    const clean = sanitizeStoredFilename(storedFilename);
    if (clean) {
      candidates.push(path.join(BUNDLED_VERSIONS_DIR, clean));
    }
  }
  candidates.push(
    BUNDLED_ACTIVE_PDF,
    path.join(process.cwd(), 'resume.pdf'),
    path.join(process.cwd(), 'Resume mayank yadav.pdf'),
    path.join(process.cwd(), 'Resume_mayank_yadav.pdf')
  );

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function findBundledFallbackPdf(storedFilename = null) {
  const filePath = findBundledFallbackPdfPath(storedFilename);
  if (!filePath) return null;
  try {
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

/* ============================================================================
 * 1. Disk Adapter (local dev & /tmp fallback)
 * ========================================================================== */

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function createDiskAdapter(rootDir, { isTmp = false } = {}) {
  const metadataFile = path.join(rootDir, 'metadata.json');
  const versionsDir = path.join(rootDir, 'versions');
  const currentPdf = path.join(rootDir, 'current.pdf');

  function ensureInitialized() {
    ensureDir(rootDir);
    ensureDir(versionsDir);

    if (!fs.existsSync(metadataFile)) {
      const seed = readBundledMetadata();
      fs.writeFileSync(metadataFile, JSON.stringify(seed, null, 2));
      if (isTmp) {
        const bundledBuf = findBundledFallbackPdf(seed.current && seed.current.storedFilename);
        if (bundledBuf) {
          fs.writeFileSync(currentPdf, bundledBuf);
          if (seed.current && seed.current.storedFilename) {
            const clean = sanitizeStoredFilename(seed.current.storedFilename);
            if (clean) {
              fs.writeFileSync(path.join(versionsDir, clean), bundledBuf);
            }
          }
        }
      }
    }
  }

  return {
    async readMetadata() {
      ensureInitialized();
      return JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
    },

    async writeMetadata(meta) {
      ensureInitialized();
      fs.writeFileSync(metadataFile, JSON.stringify(meta, null, 2));
    },

    async readVersionPdf(versionEntry) {
      ensureInitialized();
      const clean = versionEntry && sanitizeStoredFilename(versionEntry.storedFilename);
      if (clean) {
        const versionPath = path.join(versionsDir, clean);
        if (fs.existsSync(versionPath)) {
          return fs.readFileSync(versionPath);
        }
      }
      return findBundledFallbackPdf(clean);
    },

    async writeVersionPdf(versionEntry, buffer, { setAsActive = false } = {}) {
      ensureInitialized();
      const clean = sanitizeStoredFilename(versionEntry.storedFilename);
      if (!clean) throw new Error('Invalid stored filename.');
      fs.writeFileSync(path.join(versionsDir, clean), buffer);
      if (setAsActive) {
        fs.writeFileSync(currentPdf, buffer);
      }
    },

    async syncActivePdf(versionEntry) {
      ensureInitialized();
      const buf = await this.readVersionPdf(versionEntry);
      if (!buf) return false;
      fs.writeFileSync(currentPdf, buf);
      return true;
    },

    async deleteVersionPdf(versionEntry) {
      ensureInitialized();
      const clean = versionEntry && sanitizeStoredFilename(versionEntry.storedFilename);
      if (!clean) return;
      const targetPath = path.join(versionsDir, clean);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    }
  };
}

/* ============================================================================
 * 2. Vercel Blob Adapter (@vercel/blob)
 * ========================================================================== */

function createVercelBlobAdapter() {
  const sdk = loadVercelBlobSdk();
  if (!sdk) {
    throw new Error('@vercel/blob package is required when BLOB_READ_WRITE_TOKEN is set.');
  }

  function getPreferredAccess() {
    if (process.env.BLOB_ACCESS === 'private' || process.env.BLOB_ACCESS === 'public') {
      return process.env.BLOB_ACCESS;
    }
    return cachedBlobAccess || 'public';
  }

  async function withAccessFallback(fn) {
    const primary = getPreferredAccess();
    const alternate = primary === 'public' ? 'private' : 'public';
    try {
      const res = await fn(primary);
      cachedBlobAccess = primary;
      return res;
    } catch (err) {
      const msg = String(err && err.message || '');
      const isAccessMismatch =
        msg.toLowerCase().includes('private store') ||
        msg.toLowerCase().includes('public store') ||
        msg.toLowerCase().includes('access');
      if (!isAccessMismatch) throw err;
      const res = await fn(alternate);
      cachedBlobAccess = alternate;
      return res;
    }
  }

  async function readBlobBuffer(pathname) {
    try {
      const res = await withAccessFallback((access) =>
        sdk.get(pathname, { access, useCache: false })
      );
      if (!res || !res.stream) return null;
      const arrayBuf = await new Response(res.stream).arrayBuffer();
      return Buffer.from(arrayBuf);
    } catch (err) {
      if (err && (err.name === 'BlobNotFoundError' || err.status === 404)) {
        return null;
      }
      throw err;
    }
  }

  return {
    async readMetadata() {
      const buf = await readBlobBuffer(BLOB_METADATA_PATH);
      if (buf) {
        return JSON.parse(buf.toString('utf8'));
      }
      return readBundledMetadata();
    },

    async writeMetadata(meta) {
      await withAccessFallback((access) =>
        sdk.put(BLOB_METADATA_PATH, JSON.stringify(meta, null, 2), {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/json',
          cacheControlMaxAge: 60
        })
      );
    },

    async readVersionPdf(versionEntry) {
      const clean = versionEntry && sanitizeStoredFilename(versionEntry.storedFilename);
      if (clean) {
        const pathname = `${BLOB_PREFIX}/versions/${clean}`;
        const buf = await readBlobBuffer(pathname);
        if (buf) return buf;
      }
      if (versionEntry && versionEntry.blobUrl) {
        const buf = await readBlobBuffer(versionEntry.blobUrl);
        if (buf) return buf;
      }
      return findBundledFallbackPdf(clean);
    },

    async writeVersionPdf(versionEntry, buffer, { setAsActive = false } = {}) {
      const clean = sanitizeStoredFilename(versionEntry.storedFilename);
      if (!clean) throw new Error('Invalid stored filename.');
      const pathname = `${BLOB_PREFIX}/versions/${clean}`;

      const uploaded = await withAccessFallback((access) =>
        sdk.put(pathname, buffer, {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/pdf',
          cacheControlMaxAge: 300
        })
      );
      versionEntry.blobUrl = uploaded.url;

      if (setAsActive) {
        await withAccessFallback((access) =>
          sdk.put(BLOB_CURRENT_PATH, buffer, {
            access,
            addRandomSuffix: false,
            allowOverwrite: true,
            contentType: 'application/pdf',
            cacheControlMaxAge: 60
          })
        );
      }
    },

    async syncActivePdf(versionEntry) {
      const buf = await this.readVersionPdf(versionEntry);
      if (!buf) return false;
      await withAccessFallback((access) =>
        sdk.put(BLOB_CURRENT_PATH, buf, {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/pdf',
          cacheControlMaxAge: 60
        })
      );
      return true;
    },

    async deleteVersionPdf(versionEntry) {
      const target = (versionEntry && versionEntry.blobUrl) ||
        (versionEntry && versionEntry.storedFilename
          ? `${BLOB_PREFIX}/versions/${sanitizeStoredFilename(versionEntry.storedFilename)}`
          : null);
      if (!target) return;
      try {
        await sdk.del(target);
      } catch (err) {
        console.warn('[ResumeStorage] Blob delete warning:', err.message);
      }
    }
  };
}

/* ============================================================================
 * 3. Upstash Redis / Vercel KV REST Adapter
 * ========================================================================== */

function createRedisAdapter(cfg) {
  async function execRedis(command) {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(command)
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Upstash Redis error (${res.status}): ${text}`);
    }
    const data = await res.json();
    if (data.error) {
      throw new Error(`Upstash Redis command error: ${data.error}`);
    }
    return data.result;
  }

  return {
    async readMetadata() {
      const raw = await execRedis(['GET', REDIS_METADATA_KEY]);
      if (raw) {
        return JSON.parse(raw);
      }
      return readBundledMetadata();
    },

    async writeMetadata(meta) {
      await execRedis(['SET', REDIS_METADATA_KEY, JSON.stringify(meta)]);
    },

    async readVersionPdf(versionEntry) {
      if (versionEntry && versionEntry.id) {
        const b64 = await execRedis(['GET', `${REDIS_PDF_KEY_PREFIX}${versionEntry.id}`]);
        if (b64) {
          return Buffer.from(b64, 'base64');
        }
      }
      return findBundledFallbackPdf(versionEntry && versionEntry.storedFilename);
    },

    async writeVersionPdf(versionEntry, buffer) {
      await execRedis(['SET', `${REDIS_PDF_KEY_PREFIX}${versionEntry.id}`, buffer.toString('base64')]);
    },

    async syncActivePdf(versionEntry) {
      const buf = await this.readVersionPdf(versionEntry);
      return Boolean(buf);
    },

    async deleteVersionPdf(versionEntry) {
      if (versionEntry && versionEntry.id) {
        await execRedis(['DEL', `${REDIS_PDF_KEY_PREFIX}${versionEntry.id}`]);
      }
    }
  };
}

/* ============================================================================
 * 4. GitHub Repository Contents API Adapter
 * ========================================================================== */

function createGithubAdapter(cfg) {
  const apiBase = `https://api.github.com/repos/${cfg.repo}/contents`;

  function buildHeaders() {
    return {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'itsmayank-portfolio-admin'
    };
  }

  async function getFile(repoPath) {
    const res = await fetch(`${apiBase}/${repoPath}?ref=${encodeURIComponent(cfg.branch)}`, {
      headers: buildHeaders()
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`GitHub GET ${repoPath} failed (${res.status})`);
    }
    const json = await res.json();
    let contentBuf = null;
    if (json.content) {
      contentBuf = Buffer.from(json.content.replace(/\n/g, ''), 'base64');
    } else if (json.download_url) {
      const rawRes = await fetch(json.download_url, { headers: buildHeaders() });
      if (rawRes.ok) {
        contentBuf = Buffer.from(await rawRes.arrayBuffer());
      }
    }
    return { sha: json.sha, buffer: contentBuf };
  }

  async function putFile(repoPath, buffer, message) {
    const existing = await getFile(repoPath);
    const body = {
      message: `${message} [skip ci]`,
      content: buffer.toString('base64'),
      branch: cfg.branch
    };
    if (existing && existing.sha) {
      body.sha = existing.sha;
    }
    const res = await fetch(`${apiBase}/${repoPath}`, {
      method: 'PUT',
      headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`GitHub PUT ${repoPath} failed (${res.status}): ${errText}`);
    }
  }

  async function deleteFile(repoPath, message) {
    const existing = await getFile(repoPath);
    if (!existing || !existing.sha) return;
    const res = await fetch(`${apiBase}/${repoPath}`, {
      method: 'DELETE',
      headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `${message} [skip ci]`,
        sha: existing.sha,
        branch: cfg.branch
      })
    });
    if (!res.ok && res.status !== 404) {
      console.warn('[ResumeStorage] GitHub DELETE warning:', res.status);
    }
  }

  return {
    async readMetadata() {
      const file = await getFile('storage/resume/metadata.json');
      if (file && file.buffer) {
        return JSON.parse(file.buffer.toString('utf8'));
      }
      return readBundledMetadata();
    },

    async writeMetadata(meta) {
      await putFile(
        'storage/resume/metadata.json',
        Buffer.from(JSON.stringify(meta, null, 2), 'utf8'),
        'chore(admin): update resume metadata'
      );
    },

    async readVersionPdf(versionEntry) {
      const clean = versionEntry && sanitizeStoredFilename(versionEntry.storedFilename);
      if (clean) {
        const file = await getFile(`storage/resume/versions/${clean}`);
        if (file && file.buffer) return file.buffer;
      }
      return findBundledFallbackPdf(clean);
    },

    async writeVersionPdf(versionEntry, buffer, { setAsActive = false } = {}) {
      const clean = sanitizeStoredFilename(versionEntry.storedFilename);
      if (!clean) throw new Error('Invalid stored filename.');
      await putFile(
        `storage/resume/versions/${clean}`,
        buffer,
        `chore(admin): upload resume ${clean}`
      );
      if (setAsActive) {
        await putFile(
          'storage/resume/current.pdf',
          buffer,
          `chore(admin): set active resume ${clean}`
        );
      }
    },

    async syncActivePdf(versionEntry) {
      const buf = await this.readVersionPdf(versionEntry);
      if (!buf) return false;
      await putFile(
        'storage/resume/current.pdf',
        buf,
        `chore(admin): activate resume ${versionEntry.id}`
      );
      return true;
    },

    async deleteVersionPdf(versionEntry) {
      const clean = versionEntry && sanitizeStoredFilename(versionEntry.storedFilename);
      if (!clean) return;
      await deleteFile(
        `storage/resume/versions/${clean}`,
        `chore(admin): delete resume ${clean}`
      );
    }
  };
}

function getAdapter() {
  const mode = getStorageBackendName();
  switch (mode) {
    case 'disk':
      return { mode, persistent: true, adapter: createDiskAdapter(BUNDLED_STORAGE_ROOT) };
    case 'vercel-blob':
      return { mode, persistent: true, adapter: createVercelBlobAdapter() };
    case 'upstash-redis':
      return { mode, persistent: true, adapter: createRedisAdapter(getRedisConfig()) };
    case 'github-contents':
      return { mode, persistent: true, adapter: createGithubAdapter(getGithubConfig()) };
    case 'ephemeral-tmp':
    default:
      return {
        mode: 'ephemeral-tmp',
        persistent: false,
        adapter: createDiskAdapter(TMP_STORAGE_ROOT, { isTmp: true })
      };
  }
}

/* ============================================================================
 * Public & Admin Unified Operations
 * ========================================================================== */

async function getPublicActiveMetadata() {
  const { mode, persistent, adapter } = getAdapter();
  const meta = await adapter.readMetadata();
  const active = meta.current ||
    (meta.history || []).find((v) => v.id === meta.activeVersionId) ||
    null;

  if (!active) {
    const fallbackBuf = findBundledFallbackPdf();
    if (!fallbackBuf) {
      return {
        exists: false,
        storageMode: mode,
        persistent,
        downloadUrl: '/api/resume/download'
      };
    }
    return {
      exists: true,
      filename: 'Resume_Mayank_Yadav.pdf',
      size: fallbackBuf.length,
      updatedAt: new Date().toISOString(),
      versionId: null,
      versionNumber: 1,
      storageMode: mode,
      persistent,
      downloadUrl: '/api/resume/download'
    };
  }

  return {
    exists: true,
    filename: active.filename || 'Resume_Mayank_Yadav.pdf',
    size: active.size,
    updatedAt: active.uploadedAt,
    versionId: active.id,
    versionNumber: active.versionNumber || 1,
    sha256: active.sha256,
    storageMode: mode,
    persistent,
    downloadUrl: '/api/resume/download'
  };
}

async function getResumeBuffer(versionId = null) {
  const { adapter } = getAdapter();
  const meta = await adapter.readMetadata();

  let target = null;
  if (versionId) {
    const cleanId = sanitizeVersionId(versionId);
    if (!cleanId) {
      return { found: false, invalidId: true };
    }
    target = (meta.history || []).find((v) => v.id === cleanId) || null;
    if (!target) {
      return { found: false };
    }
  } else {
    target = meta.current ||
      (meta.history || []).find((v) => v.id === meta.activeVersionId) ||
      null;
  }

  const buffer = await adapter.readVersionPdf(target);
  if (!buffer) {
    return { found: false };
  }

  return {
    found: true,
    buffer,
    version: target,
    filename: (target && target.filename) || 'Resume_Mayank_Yadav.pdf'
  };
}

async function uploadResume({ filename, fileData, notes = '', setAsActive = true }) {
  if (!fileData || typeof fileData !== 'string') {
    return { success: false, statusCode: 400, error: 'Missing file data.' };
  }

  const base64Clean = fileData.replace(/^data:[^;]+;base64,/, '').trim();
  if (!base64Clean) {
    return { success: false, statusCode: 400, error: 'Empty base64 file payload.' };
  }

  const buffer = Buffer.from(base64Clean, 'base64');
  const maxBytes = isServerless() ? MAX_UPLOAD_BYTES_SERVERLESS : MAX_UPLOAD_BYTES_LOCAL;

  if (buffer.length > maxBytes) {
    const maxMbLabel = isServerless() ? '3.2MB' : '10MB';
    return {
      success: false,
      statusCode: 413,
      error: `File size exceeds ${maxMbLabel} upload limit.`
    };
  }
  if (buffer.length < 100) {
    return { success: false, statusCode: 400, error: 'File is corrupted or too small to be a valid PDF.' };
  }
  if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return {
      success: false,
      statusCode: 400,
      error: 'Invalid file signature. Only authentic PDF files (%PDF-) are accepted.'
    };
  }

  const { mode, persistent, adapter } = getAdapter();
  const meta = await adapter.readMetadata();

  const versionId = `v_${Date.now()}`;
  const cleanOriginalName = path.basename(String(filename || 'Resume_Mayank_Yadav.pdf'))
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeName = cleanOriginalName.toLowerCase().endsWith('.pdf')
    ? cleanOriginalName
    : `${cleanOriginalName}.pdf`;

  const maxExistingVersion = (meta.history || []).reduce(
    (max, item) => Math.max(max, Number(item.versionNumber) || 0),
    0
  );
  const nextVersionNum = maxExistingVersion + 1;
  const storedFilename = `Resume_Mayank_Yadav_v${nextVersionNum}_${safeName}`;
  const checksum = crypto.createHash('sha256').update(buffer).digest('hex');

  const newEntry = {
    id: versionId,
    filename: safeName,
    storedFilename,
    size: buffer.length,
    mimeType: 'application/pdf',
    uploadedAt: new Date().toISOString(),
    sha256: checksum,
    versionNumber: nextVersionNum,
    notes: String(notes || '').trim().slice(0, 240) || `Upload v${nextVersionNum}`
  };

  await adapter.writeVersionPdf(newEntry, buffer, { setAsActive: Boolean(setAsActive) });

  meta.history = [newEntry, ...(meta.history || [])];
  if (setAsActive || !meta.activeVersionId) {
    meta.activeVersionId = versionId;
    meta.current = newEntry;
  }

  await adapter.writeMetadata(meta);

  return {
    success: true,
    message: setAsActive
      ? 'Resume uploaded and published as active.'
      : 'Resume uploaded to archive.',
    version: newEntry,
    activeVersionId: meta.activeVersionId,
    storageMode: mode,
    persistent
  };
}

async function setActiveVersion(versionId) {
  const cleanId = sanitizeVersionId(versionId);
  if (!cleanId) {
    return { success: false, statusCode: 400, error: 'Invalid version ID.' };
  }

  const { mode, persistent, adapter } = getAdapter();
  const meta = await adapter.readMetadata();
  const target = (meta.history || []).find((v) => v.id === cleanId);
  if (!target) {
    return { success: false, statusCode: 404, error: 'Target version not found in history.' };
  }

  const synced = await adapter.syncActivePdf(target);
  if (!synced) {
    return { success: false, statusCode: 404, error: 'Stored binary file for this version is missing.' };
  }

  meta.activeVersionId = cleanId;
  meta.current = target;
  await adapter.writeMetadata(meta);

  return {
    success: true,
    message: `Version ${target.versionNumber || target.id} set as active.`,
    current: target,
    storageMode: mode,
    persistent
  };
}

async function deleteVersion(versionId) {
  const cleanId = sanitizeVersionId(versionId);
  if (!cleanId) {
    return { success: false, statusCode: 400, error: 'Invalid version ID.' };
  }

  const { mode, persistent, adapter } = getAdapter();
  const meta = await adapter.readMetadata();
  if (meta.activeVersionId === cleanId) {
    return { success: false, statusCode: 400, error: 'Cannot delete the currently active resume version.' };
  }

  const history = meta.history || [];
  const idx = history.findIndex((v) => v.id === cleanId);
  if (idx === -1) {
    return { success: false, statusCode: 404, error: 'Version not found.' };
  }

  const [target] = history.splice(idx, 1);
  await adapter.deleteVersionPdf(target);
  meta.history = history;
  await adapter.writeMetadata(meta);

  return {
    success: true,
    message: 'Version deleted successfully.',
    storageMode: mode,
    persistent
  };
}

async function getAdminTelemetry() {
  const { mode, persistent, adapter } = getAdapter();
  const meta = await adapter.readMetadata();
  const history = meta.history || [];
  const totalBytes = history.reduce((sum, item) => sum + (Number(item.size) || 0), 0);

  let storageNotice = null;
  if (!persistent) {
    storageNotice =
      'Running on Vercel ephemeral /tmp storage because no persistent storage integration is configured. Connect Vercel Blob (BLOB_READ_WRITE_TOKEN) or Upstash Redis (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN) in Vercel Environment Variables for persistent uploads across deployments and cold starts.';
  }

  return {
    activeVersion: meta.current,
    activeVersionId: meta.activeVersionId,
    history,
    stats: {
      totalVersions: history.length,
      totalStorageBytes: totalBytes,
      storageDir: mode === 'disk' ? 'storage/resume/' : `${mode}:`,
      storageMode: mode,
      persistent,
      maxUploadBytes: isServerless() ? MAX_UPLOAD_BYTES_SERVERLESS : MAX_UPLOAD_BYTES_LOCAL,
      storageNotice,
      isInitialized: true
    }
  };
}

module.exports = {
  getStorageBackendName,
  getPublicActiveMetadata,
  getResumeBuffer,
  uploadResume,
  setActiveVersion,
  deleteVersion,
  getAdminTelemetry
};
