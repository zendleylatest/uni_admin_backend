const mongoose = require("mongoose");
const User = require("../models/usersModel");
const PushDeviceToken = require("../models/pushDeviceTokenModel");
const AppRegistry = require("../models/appRegistryModel");
const {
  getFirebaseApp,
  getDefaultProjectId,
} = require("../utils/firebaseProjectRegistry");

async function getUsers(req, res) {
  try {
    const users = await User.find({})
      .select("-password -otp -resetOTP")
      .sort({ createdAt: -1 })
      .lean();

    const rows = users.map((u) => ({
      id: u._id,
      name: u.name || "",
      email: u.email || "",
      profession: u.profession || "",
      image: u.image || "",
      emailVerified: !!u.emailVerified,
      isBanned: !!u.isBanned,
      bannedAt: u.bannedAt || null,
      bannedReason: u.bannedReason || "",
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
      deviceTokenCount: Array.isArray(u.deviceTokens) ? u.deviceTokens.length : 0,
      openAiUsage: {
        promptTokens: Number(u.openAiUsage?.promptTokens) || 0,
        completionTokens: Number(u.openAiUsage?.completionTokens) || 0,
        totalTokens: Number(u.openAiUsage?.totalTokens) || 0,
        requestCount: Number(u.openAiUsage?.requestCount) || 0,
        lastUsedAt: u.openAiUsage?.lastUsedAt || null,
      },
    }));

    return res.json({
      success: true,
      users: rows,
    });
  } catch (error) {
    console.error("[admin:getUsers] error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch users",
      error: error.message,
    });
  }
}

async function updateUser(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user id",
      });
    }

    const allowedFields = ["name", "profession", "email", "emailVerified"];
    const payload = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        payload[key] = req.body[key];
      }
    }

    if (payload.email && typeof payload.email === "string") {
      payload.email = payload.email.trim().toLowerCase();
    }

    if (Object.keys(payload).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid fields to update",
      });
    }

    const user = await User.findByIdAndUpdate(id, payload, { new: true }).select("-password");
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.json({
      success: true,
      message: "User updated successfully",
      user,
    });
  } catch (error) {
    console.error("[admin:updateUser] error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update user",
      error: error.message,
    });
  }
}

async function setUserBanState(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user id",
      });
    }

    const banValue = req.body?.isBanned;
    const isBanned =
      banValue === true ||
      banValue === "true" ||
      banValue === 1 ||
      banValue === "1";
    const update = {
      isBanned,
      bannedAt: isBanned ? new Date() : null,
      bannedReason: isBanned ? String(req.body?.bannedReason || "").trim() : "",
    };

    const user = await User.findByIdAndUpdate(id, update, { new: true }).select("-password");
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.json({
      success: true,
      message: isBanned ? "User banned successfully" : "User unbanned successfully",
      user: {
        id: user._id,
        email: user.email,
        isBanned: user.isBanned,
        bannedAt: user.bannedAt,
        bannedReason: user.bannedReason,
      },
    });
  } catch (error) {
    console.error("[admin:setUserBanState] error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update user ban state",
      error: error.message,
    });
  }
}

async function getUsageOverview(req, res) {
  try {
    const agg = await User.aggregate([
      {
        $group: {
          _id: null,
          users: { $sum: 1 },
          bannedUsers: {
            $sum: { $cond: [{ $eq: ["$isBanned", true] }, 1, 0] },
          },
          totalPromptTokens: { $sum: { $ifNull: ["$openAiUsage.promptTokens", 0] } },
          totalCompletionTokens: { $sum: { $ifNull: ["$openAiUsage.completionTokens", 0] } },
          totalTokens: { $sum: { $ifNull: ["$openAiUsage.totalTokens", 0] } },
          totalRequests: { $sum: { $ifNull: ["$openAiUsage.requestCount", 0] } },
        },
      },
    ]);

    const topUsers = await User.find({})
      .select("name email isBanned openAiUsage")
      .sort({ "openAiUsage.totalTokens": -1 })
      .limit(20)
      .lean();

    const summary = agg[0] || {
      users: 0,
      bannedUsers: 0,
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      totalTokens: 0,
      totalRequests: 0,
    };

    return res.json({
      success: true,
      summary,
      topUsers: topUsers.map((u) => ({
        id: u._id,
        name: u.name || "",
        email: u.email || "",
        isBanned: !!u.isBanned,
        openAiUsage: {
          promptTokens: Number(u.openAiUsage?.promptTokens) || 0,
          completionTokens: Number(u.openAiUsage?.completionTokens) || 0,
          totalTokens: Number(u.openAiUsage?.totalTokens) || 0,
          requestCount: Number(u.openAiUsage?.requestCount) || 0,
          lastUsedAt: u.openAiUsage?.lastUsedAt || null,
        },
      })),
    });
  } catch (error) {
    console.error("[admin:getUsageOverview] error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch usage overview",
      error: error.message,
    });
  }
}

// ─── helpers ────────────────────────────────────────────────────────────────

function stringifyData(data) {
  return Object.entries(data).reduce((acc, [k, v]) => {
    acc[String(k)] = String(v);
    return acc;
  }, {});
}

async function sendInChunks(firebaseApp, tokens, title, body, data) {
  const CHUNK = 500;
  let successCount = 0;
  let failureCount = 0;
  const serializedData = stringifyData(data);
  for (let i = 0; i < tokens.length; i += CHUNK) {
    const chunk = tokens.slice(i, i + CHUNK);
    const response = await firebaseApp.messaging().sendEachForMulticast({
      tokens: chunk,
      notification: { title, body },
      data: serializedData,
    });
    successCount += response.successCount || 0;
    failureCount += response.failureCount || 0;
  }
  return { successCount, failureCount };
}

// ─── broadcastNotification ───────────────────────────────────────────────────

async function broadcastNotification(req, res) {
  try {
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
    const data = req.body?.data && typeof req.body.data === "object" ? req.body.data : {};

    if (!title || !body) {
      return res.status(400).json({
        success: false,
        message: "title and body are required",
      });
    }

    // Accept appSlugs (array) or legacy single appSlug string. "all"/omit = no filter.
    let rawSlugs = [];
    if (Array.isArray(req.body?.appSlugs)) {
      rawSlugs = req.body.appSlugs.filter((s) => typeof s === "string" && s && s !== "all");
    } else if (typeof req.body?.appSlug === "string" && req.body.appSlug !== "all") {
      rawSlugs = [req.body.appSlug.trim()];
    }
    const slugFilters = rawSlugs.map((s) => s.trim()).filter(Boolean);

    // ── Targeted broadcast (specific apps selected) ──────────────────────────
    // Key difference: each selected app receives a SEPARATE Firebase call with only
    // its own tokens. This way, if an app wasn't selected, it doesn't receive the
    // notification at all — no client-side filtering needed.
    if (slugFilters.length) {
      const appRecords = await AppRegistry.find({ slug: { $in: slugFilters } }).lean();

      // All selected apps must belong to the same Firebase project.
      const projectIds = [
        ...new Set(appRecords.map((a) => a.firebaseProjectId).filter(Boolean)),
      ];
      if (projectIds.length > 1) {
        return res.status(400).json({
          success: false,
          message:
            `Cannot send a notification to apps from different Firebase projects in a single request. ` +
            `The selected apps span projects: ${projectIds.join(", ")}. ` +
            `Please select apps that belong to a single Firebase project.`,
          projectIds,
        });
      }

      const firebaseProjectId = projectIds[0] || getDefaultProjectId();

      let firebaseApp;
      try {
        firebaseApp = getFirebaseApp(firebaseProjectId);
      } catch (err) {
        return res.status(503).json({
          success: false,
          message: `Firebase project "${firebaseProjectId}" is not configured: ${err.message}`,
        });
      }

      // Fetch tokens for ALL selected apps upfront
      const appIdentifiers = [];
      for (const app of appRecords) {
        if (app.packageName) appIdentifiers.push(app.packageName);
        if (app.slug) appIdentifiers.push(app.slug);
      }

      const allTokenRows = await PushDeviceToken.find({
        isActive: true,
        appSlug: { $in: appIdentifiers },
      })
        .select("token appSlug")
        .lean();

      // Group tokens by appSlug (the identifier the Flutter app used when registering)
      const tokensByAppSlug = {};
      for (const row of allTokenRows) {
        if (!tokensByAppSlug[row.appSlug]) {
          tokensByAppSlug[row.appSlug] = [];
        }
        tokensByAppSlug[row.appSlug].push(row.token);
      }

      if (Object.keys(tokensByAppSlug).length === 0) {
        return res.json({
          success: true,
          message: "No registered device tokens found",
          totalTokens: 0,
          successCount: 0,
          failureCount: 0,
        });
      }

      // Send one Firebase call PER selected app, with only its tokens
      let totalTokens = 0;
      let successCount = 0;
      let failureCount = 0;

      for (const appRecord of appRecords) {
        // Find tokens registered under this app's slug OR package name
        const appTokens = [
          ...(tokensByAppSlug[appRecord.slug] || []),
          ...(tokensByAppSlug[appRecord.packageName] || []),
        ];

        if (appTokens.length === 0) continue;

        totalTokens += appTokens.length;

        // No need to include targetPackageNames — app receives this because it was selected
        const finalData = { ...data };
        const result = await sendInChunks(
          firebaseApp,
          appTokens,
          title,
          body,
          finalData
        );
        successCount += result.successCount;
        failureCount += result.failureCount;
      }

      if (totalTokens === 0) {
        return res.json({
          success: true,
          message: "No registered device tokens found",
          totalTokens: 0,
          successCount: 0,
          failureCount: 0,
        });
      }

      return res.json({
        success: true,
        message: "Broadcast notification sent",
        totalTokens,
        successCount,
        failureCount,
      });
    }

    // ── Broadcast to ALL apps — send per-app per-project ──────────────────────
    // Even when broadcasting to all, each app only receives the notification once
    // (grouped by its registered appSlug). User.deviceTokens and cross-app tokens
    // are sent to their respective Firebase projects.
    const defaultProjectId = getDefaultProjectId();

    // Fetch all active tokens with their project and app identifiers
    const userTokens = [];
    const usersWithTokens = await User.find({
      "deviceTokens.0": { $exists: true },
      isBanned: { $ne: true },
    }).select("deviceTokens");

    for (const user of usersWithTokens) {
      for (const device of user.deviceTokens || []) {
        if (device?.token) {
          userTokens.push({
            token: device.token,
            projectId: defaultProjectId,
            appSlug: null, // user tokens don't have an app identifier
          });
        }
      }
    }

    const standaloneRows = await PushDeviceToken.find({ isActive: true })
      .select("token firebaseProjectId appSlug")
      .lean();

    const standaloneTokens = standaloneRows
      .filter((r) => r?.token)
      .map((r) => ({
        token: r.token,
        projectId: r.firebaseProjectId || defaultProjectId,
        appSlug: r.appSlug,
      }));

    const allTokens = [...userTokens, ...standaloneTokens];

    if (allTokens.length === 0) {
      return res.json({
        success: true,
        message: "No registered device tokens found",
        totalTokens: 0,
        successCount: 0,
        failureCount: 0,
      });
    }

    // Group by projectId + appSlug for per-app-per-project sending
    // Map: `projectId|||appSlug` → tokens
    const tokenGroups = {};
    for (const item of allTokens) {
      const key = `${item.projectId}|||${item.appSlug || ""}`;
      if (!tokenGroups[key]) tokenGroups[key] = [];
      tokenGroups[key].push(item.token);
    }

    let totalTokens = 0;
    let successCount = 0;
    let failureCount = 0;

    for (const key in tokenGroups) {
      const [projectId, appSlug] = key.split("|||");
      const tokens = tokenGroups[key];
      totalTokens += tokens.length;

      let firebaseApp;
      try {
        firebaseApp = getFirebaseApp(projectId);
      } catch (err) {
        console.error(
          `[admin:broadcastNotification] Skipping project "${projectId}": ${err.message}`
        );
        failureCount += tokens.length;
        continue;
      }

      const result = await sendInChunks(firebaseApp, tokens, title, body, data);
      successCount += result.successCount;
      failureCount += result.failureCount;
    }

    return res.json({
      success: true,
      message: "Broadcast notification sent",
      totalTokens,
      successCount,
      failureCount,
    });
  } catch (error) {
    console.error("[admin:broadcastNotification] error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to send broadcast notification",
      error: error.message,
    });
  }
}

module.exports = {
  getUsers,
  updateUser,
  setUserBanState,
  getUsageOverview,
  broadcastNotification,
};
