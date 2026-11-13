const express = require("express");
const { verifyAdmin } = require("../middlewares/adminAuthMiddleware");
const upload = require("../uploads");
const {
  listApps,
  createApp,
  updateApp,
  deleteApp,
  getAppUsers,
  getAppUsage,
  banAppUser,
  getAllAppsOverview,
  submitAppLearning,
  listFirebaseProjects,
} = require("../controllers/appRegistryController");

const router = express.Router();

// Public endpoint — list Firebase projects (no admin auth required for dropdown)
router.get("/firebase-projects", listFirebaseProjects);

// Let OPTIONS preflight through without auth — CORS headers are already set
// by the app-level cors() middleware, but verifyAdmin would reject the
// preflight (no Authorization header) before those headers reach the client.
router.use((req, res, next) => {
  if (req.method === 'OPTIONS') return next();
  return verifyAdmin(req, res, next);
});

router.get("/", listApps);
router.post("/", createApp);
router.put("/:id", updateApp);
router.delete("/:id", deleteApp);

router.get("/overview/all", getAllAppsOverview);
router.get("/:slug/users", getAppUsers);
router.get("/:slug/usage", getAppUsage);
router.patch("/:slug/users/:userId/ban", banAppUser);
router.post("/:slug/learning", upload.single("document"), submitAppLearning);

module.exports = router;
