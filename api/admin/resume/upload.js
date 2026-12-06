const {
  requireAdminAuth,
  sendJson,
  requireMethod,
  readJsonBody
} = require('../../../lib/admin-auth');
const { uploadResume } = require('../../../lib/resume-storage');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'POST')) return;

  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  try {
    const body = await readJsonBody(req, 5 * 1024 * 1024);
    const result = await uploadResume({
      filename: body.filename,
      fileData: body.fileData,
      notes: body.notes,
      setAsActive: body.setAsActive !== false
    });

    if (!result.success) {
      return sendJson(res, result.statusCode || 400, {
        success: false,
        error: result.error
      });
    }

    return sendJson(res, 200, result);
  } catch (err) {
    console.error('[api/admin/resume/upload] Error:', err);
    return sendJson(res, err.statusCode || 500, {
      success: false,
      error: err.message || 'Upload failed.'
    });
  }
};
