const {
  clearSessionCookie,
  sendJson,
  requireMethod
} = require('../../lib/admin-auth');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'POST')) return;

  clearSessionCookie(res, req);
  return sendJson(res, 200, {
    success: true,
    message: 'Session terminated safely.'
  });
};
