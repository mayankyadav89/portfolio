const {
  isAuthConfigured,
  extractToken,
  verifySessionToken,
  sendJson,
  requireMethod
} = require('../../lib/admin-auth');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'GET')) return;

  const configStatus = isAuthConfigured();
  if (!configStatus.configured) {
    return sendJson(res, 200, {
      authenticated: false,
      configured: false,
      error: configStatus.error
    });
  }

  const token = extractToken(req);
  const verification = verifySessionToken(token);

  if (!verification.valid) {
    return sendJson(res, 200, {
      authenticated: false,
      configured: true
    });
  }

  return sendJson(res, 200, {
    authenticated: true,
    configured: true,
    user: verification.user,
    expiresAt: verification.expiresAt
  });
};
