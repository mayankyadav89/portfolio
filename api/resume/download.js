const { requireMethod, sendJson } = require('../../lib/admin-auth');
const { getResumeBuffer } = require('../../lib/resume-storage');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ['GET', 'HEAD'])) return;

  try {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const versionId = (req.query && req.query.v) || urlObj.searchParams.get('v') || null;

    const result = await getResumeBuffer(versionId);
    if (result.invalidId) {
      return sendJson(res, 400, { error: 'Invalid version ID' }, { noindex: false });
    }
    if (!result.found || !result.buffer) {
      return sendJson(res, 404, { error: 'Resume file not found' }, { noindex: false });
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Resume_Mayank_Yadav.pdf"');
    res.setHeader('Content-Length', result.buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'HEAD') {
      return res.end();
    }
    return res.end(result.buffer);
  } catch (err) {
    console.error('[api/resume/download] Error:', err);
    return sendJson(res, 500, { error: 'Failed to read resume file' }, { noindex: false });
  }
};
