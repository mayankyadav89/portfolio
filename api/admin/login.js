const {
  authenticateCredentials,
  setSessionCookie,
  sendJson,
  requireMethod,
  getClientIp,
  readJsonBody
} = require('../../lib/admin-auth');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'POST')) return;

  try {
    const body = await readJsonBody(req, 64 * 1024);
    const result = authenticateCredentials(
      body.identifier,
      body.password,
      getClientIp(req)
    );

    if (!result.success) {
      return sendJson(res, result.statusCode || 401, {
        success: false,
        error: result.error
      });
    }

    setSessionCookie(res, result.token, req);
    return sendJson(res, 200, {
      success: true,
      token: result.token,
      user: result.user,
      expiresAt: result.expiresAt
    });
  } catch (err) {
    return sendJson(res, err.statusCode || 400, {
      success: false,
      error: err.message || 'Bad request.'
    });
  }
};
