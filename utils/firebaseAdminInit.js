// Backward-compatibility shim — delegates to the multi-project registry.
// Existing callers that do:
//   const { ensureFirebaseAdmin } = require('./utils/firebaseAdminInit');
//   firebaseAdmin.messaging().sendEachForMulticast(...)
// continue to work without modification.
const { ensureFirebaseAdmin } = require("./firebaseProjectRegistry");

module.exports = { ensureFirebaseAdmin };
