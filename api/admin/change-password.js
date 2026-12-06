const {
  isServerless,
  requireAdminAuth,
  sendJson,
  requireMethod
} = require('../../lib/admin-auth');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'POST')) return;

  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  if (isServerless()) {
    return sendJson(res, 501, {
      success: false,
      error: 'Password updates on Vercel serverless must be updated via ADMIN_PASSWORD (or ADMIN_PASSWORD_HASH + ADMIN_PASSWORD_SALT) in Vercel Environment Variables and redeployed.'
    });
  }

  return sendJson(res, 501, {
    success: false,
    error: 'Use local Node server or update environment variables to change password.'
  });
};
