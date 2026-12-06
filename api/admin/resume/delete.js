const {
  requireAdminAuth,
  sendJson,
  requireMethod,
  readJsonBody
} = require('../../../lib/admin-auth');
const { deleteVersion } = require('../../../lib/resume-storage');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'POST')) return;

  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  try {
    const body = await readJsonBody(req, 32 * 1024);
    const result = await deleteVersion(body.versionId);

    if (!result.success) {
      return sendJson(res, result.statusCode || 400, {
        success: false,
        error: result.error
      });
    }

    return sendJson(res, 200, result);
  } catch (err) {
    console.error('[api/admin/resume/delete] Error:', err);
    return sendJson(res, err.statusCode || 500, {
      success: false,
      error: err.message || 'Failed to delete version.'
    });
  }
};
