const {
  requireAdminAuth,
  sendJson,
  requireMethod
} = require('../../lib/admin-auth');
const { getAdminTelemetry } = require('../../lib/resume-storage');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'GET')) return;

  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  try {
    const telemetry = await getAdminTelemetry();
    return sendJson(res, 200, {
      success: true,
      data: telemetry
    });
  } catch (err) {
    console.error('[api/admin/resume] Telemetry error:', err);
    return sendJson(res, 500, {
      success: false,
      error: err.message || 'Failed to load resume telemetry.'
    });
  }
};
