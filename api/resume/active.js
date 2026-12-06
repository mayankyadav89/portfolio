const { requireMethod } = require('../../lib/admin-auth');
const { getPublicActiveMetadata } = require('../../lib/resume-storage');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ['GET', 'HEAD'])) return;

  try {
    const metadata = await getPublicActiveMetadata();
    const payload = {
      ...metadata,
      success: Boolean(metadata.exists),
      resume: metadata.exists
        ? {
            id: metadata.versionId,
            filename: metadata.filename,
            size: metadata.size,
            uploadedAt: metadata.updatedAt,
            sha256: metadata.sha256,
            versionNumber: metadata.versionNumber,
            downloadUrl: metadata.downloadUrl
          }
        : null
    };
    res.statusCode = metadata.exists ? 200 : 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'HEAD') {
      return res.end();
    }
    return res.end(JSON.stringify(payload));
  } catch (err) {
    console.error('[api/resume/active] Error:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({
      exists: false,
      error: 'Unable to fetch active resume metadata.'
    }));
  }
};
