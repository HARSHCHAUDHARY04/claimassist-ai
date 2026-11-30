const { AsyncLocalStorage } = require("async_hooks");

// Which hospital (organization) the current request acts for. Set once per
// request from the signed-in user; read by the tenantScope Mongoose plugin so
// every query is filtered to that hospital without each controller having to
// remember to do it. Code that runs outside a request (background jobs, the
// deadline monitor, scripts) has no tenant and sees every hospital's data,
// unless it opts in with runWithOrganization().
const storage = new AsyncLocalStorage();

function runWithOrganization(organization, fn) {
  return storage.run({ organization: organization ? String(organization) : null }, () => {
    const result = fn();
    // A Mongoose query or aggregate only runs when awaited. Run it now, while
    // the hospital is still known, instead of later outside the context.
    return result && typeof result.exec === "function" ? result.exec() : result;
  });
}

function currentOrganization() {
  return storage.getStore()?.organization || null;
}

module.exports = { runWithOrganization, currentOrganization };
