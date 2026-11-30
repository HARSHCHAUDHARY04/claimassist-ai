const { runWithOrganization } = require("./tenantContext");

// Wraps an async Express handler so rejected promises are forwarded to
// errorHandler.js instead of crashing the process or hanging the request.
// The handler runs inside the signed-in user's hospital (see
// utils/tenantContext.js). This is re-established here rather than relied on
// from requireAuth because middleware such as multer resumes the request from
// stream callbacks, which lose the async context.
module.exports = function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    const run = () => Promise.resolve(fn(req, res, next)).catch(next);
    return req.user?.organization ? runWithOrganization(req.user.organization, run) : run();
  };
};
