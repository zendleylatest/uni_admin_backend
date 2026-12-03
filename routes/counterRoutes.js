const express = require("express");
const cors = require("cors");
const User = require("../models/usersModel");

const router = express.Router();

// Public (no auth, any origin): GET /api/app-users-counter
// { last24Hours, totalUsers, generatedAt }
router.get("/app-users-counter", cors({ origin: "*" }), async (req, res) => {
  try {
    const now = new Date();
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const [last24Hours, totalUsers] = await Promise.all([
      User.countDocuments({ createdAt: { $gte: since } }),
      User.countDocuments({}),
    ]);
    res.set("Cache-Control", "no-store");
    return res.json({ last24Hours, totalUsers, generatedAt: now.toISOString() });
  } catch (error) {
    console.error("[app-users-counter]", error.message);
    return res.status(500).json({ success: false, message: "Failed to load counter" });
  }
});

module.exports = router;
