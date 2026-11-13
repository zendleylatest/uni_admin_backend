const AppRegistry = require("../models/appRegistryModel");
const { listProjectIds } = require("../utils/firebaseProjectRegistry");
const fs = require("fs");
const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");

async function listApps(req, res) {
  try {
    const apps = await AppRegistry.find({}).sort({ createdAt: 1 }).lean();
    return res.json({ success: true, apps });
  } catch (error) {
    console.error("[appRegistry:listApps] error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch apps", error: error.message });
  }
}

async function createApp(req, res) {
  try {
    const { name, slug, hasBackend = true, packageName, firebaseProjectId, baseUrl, serviceKey, color, description } = req.body;
    if (!name || !slug || !packageName) {
      return res.status(400).json({ success: false, message: "name, slug, and packageName are required" });
    }
    if (hasBackend && (!baseUrl || !serviceKey)) {
      return res.status(400).json({ success: false, message: "baseUrl and serviceKey are required for apps with a backend" });
    }
    const app = await AppRegistry.create({ name, slug, hasBackend, packageName, firebaseProjectId: (firebaseProjectId || "").trim(), baseUrl, serviceKey, color, description });
    return res.status(201).json({ success: true, app });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "An app with this slug already exists" });
    }
    console.error("[appRegistry:createApp] error:", error);
    return res.status(500).json({ success: false, message: "Failed to create app", error: error.message });
  }
}

async function updateApp(req, res) {
  try {
    const { id } = req.params;
    const allowed = ["name", "hasBackend", "packageName", "firebaseProjectId", "baseUrl", "serviceKey", "isActive", "color", "description"];
    const payload = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) payload[key] = req.body[key];
    }
    const app = await AppRegistry.findByIdAndUpdate(id, payload, { new: true });
    if (!app) return res.status(404).json({ success: false, message: "App not found" });
    return res.json({ success: true, app });
  } catch (error) {
    console.error("[appRegistry:updateApp] error:", error);
    return res.status(500).json({ success: false, message: "Failed to update app", error: error.message });
  }
}

async function deleteApp(req, res) {
  try {
    const { id } = req.params;
    const app = await AppRegistry.findByIdAndDelete(id);
    if (!app) return res.status(404).json({ success: false, message: "App not found" });
    return res.json({ success: true, message: "App deleted" });
  } catch (error) {
    console.error("[appRegistry:deleteApp] error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete app", error: error.message });
  }
}

async function proxyAppRequest(app, path, options = {}) {
  const url = `${app.baseUrl.replace(/\/$/, "")}${path}`;
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Service-Key": app.serviceKey,
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw Object.assign(new Error(`Upstream ${response.status}: ${text}`), { status: response.status });
  }
  return response.json();
}

async function getAppUsers(req, res) {
  try {
    const app = await AppRegistry.findOne({ slug: req.params.slug, isActive: true }).lean();
    if (!app) return res.status(404).json({ success: false, message: "App not found or inactive" });

    const data = await proxyAppRequest(app, "/api/admin/users");
    return res.json({ ...data, appSlug: app.slug, appName: app.name });
  } catch (error) {
    console.error("[appRegistry:getAppUsers] error:", error);
    const status = error.status >= 400 && error.status < 600 ? error.status : 502;
    return res.status(status).json({ success: false, message: error.message });
  }
}

async function getAppUsage(req, res) {
  try {
    const app = await AppRegistry.findOne({ slug: req.params.slug, isActive: true }).lean();
    if (!app) return res.status(404).json({ success: false, message: "App not found or inactive" });

    const data = await proxyAppRequest(app, "/api/admin/usage");
    return res.json({ ...data, appSlug: app.slug, appName: app.name });
  } catch (error) {
    console.error("[appRegistry:getAppUsage] error:", error);
    const status = error.status >= 400 && error.status < 600 ? error.status : 502;
    return res.status(status).json({ success: false, message: error.message });
  }
}

async function banAppUser(req, res) {
  try {
    const app = await AppRegistry.findOne({ slug: req.params.slug, isActive: true }).lean();
    if (!app) return res.status(404).json({ success: false, message: "App not found or inactive" });

    const data = await proxyAppRequest(app, `/api/admin/users/${req.params.userId}/ban`, {
      method: "PATCH",
      body: req.body,
    });
    return res.json(data);
  } catch (error) {
    console.error("[appRegistry:banAppUser] error:", error);
    const status = error.status >= 400 && error.status < 600 ? error.status : 502;
    return res.status(status).json({ success: false, message: error.message });
  }
}

async function getAllAppsOverview(req, res) {
  try {
    const apps = await AppRegistry.find({ isActive: true, hasBackend: true }).lean();
    const results = await Promise.allSettled(
      apps.map(async (app) => {
        const data = await proxyAppRequest(app, "/api/admin/usage");
        return { appSlug: app.slug, appName: app.name, color: app.color, ...data };
      })
    );

    const appsData = results.map((r, i) => {
      if (r.status === "fulfilled") return r.value;
      return {
        appSlug: apps[i].slug,
        appName: apps[i].name,
        color: apps[i].color,
        success: false,
        error: r.reason?.message || "Failed to fetch",
      };
    });

    return res.json({ success: true, apps: appsData });
  } catch (error) {
    console.error("[appRegistry:getAllAppsOverview] error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
}

/**
 * POST /api/admin/apps/:slug/learning
 *
 * Receives learning content (text and/or document) from the admin panel
 * and proxies it to the target app's /api/knowledge endpoint using the
 * app's stored serviceKey as the X-Service-Key header.
 *
 * Each app backend validates this against its own INTERNAL_SERVICE_KEY env var.
 */
async function submitAppLearning(req, res) {
  try {
    const { slug } = req.params;
    const app = await AppRegistry.findOne({ slug, isActive: true }).lean();

    if (!app) {
      return res.status(404).json({ success: false, message: "App not found or inactive" });
    }
    if (!app.baseUrl || !app.serviceKey) {
      return res.status(422).json({
        success: false,
        message: "This app has no backend configured (baseUrl or serviceKey missing in AppRegistry).",
      });
    }

    const textContent = (req.body?.content || "").trim();
    const file = req.file;

    if (!textContent && !file) {
      return res.status(400).json({ success: false, message: "Provide text content or upload a document." });
    }

    // Build the content string and title to send to the app backend
    let finalContent = textContent;
    let title = `Admin Learning — ${new Date().toISOString().slice(0, 10)}`;

    if (file) {
      title = file.originalname.replace(/\.[^.]+$/, "");

      let fileText = "";
      try {
        const ext = file.originalname.split(".").pop().toLowerCase();

        if (file.mimetype === "text/plain" || ext === "txt") {
          fileText = fs.readFileSync(file.path, "utf8");

        } else if (file.mimetype === "application/pdf" || ext === "pdf") {
          const buffer = fs.readFileSync(file.path);
          const parsed = await pdfParse(buffer);
          fileText = parsed.text || "";

        } else if (
          file.mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
          ext === "docx"
        ) {
          const result = await mammoth.extractRawText({ path: file.path });
          fileText = result.value || "";

        } else if (
          file.mimetype === "application/msword" ||
          ext === "doc"
        ) {
          // mammoth handles modern .doc files saved as binary; falls back to empty if unsupported
          try {
            const result = await mammoth.extractRawText({ path: file.path });
            fileText = result.value || "";
          } catch (_) {
            fileText = "";
          }
        }
      } catch (extractErr) {
        console.error("[submitAppLearning] text extraction failed:", extractErr.message);
        // Don't abort — fall through with empty fileText so textContent (if any) still saves
      } finally {
        try { fs.unlinkSync(file.path); } catch (_) {}
      }

      // Normalise whitespace — PDFs often have excessive newlines
      fileText = fileText.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

      if (!fileText && !textContent) {
        return res.status(422).json({
          success: false,
          message: `Could not extract text from "${file.originalname}". Try a plain-text or DOCX file, or paste the content directly.`,
        });
      }

      finalContent = textContent && fileText
        ? `${textContent}\n\n${fileText}`
        : fileText || textContent;
    }

    // Proxy to the app backend's knowledge endpoint.
    // Use the serviceKey stored in AppRegistry for this app — the app backend
    // validates it against its own INTERNAL_SERVICE_KEY env var.
    const url = `${app.baseUrl.replace(/\/$/, "")}/api/knowledge`;
    const upstreamRes = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Service-Key": app.serviceKey,
      },
      body: JSON.stringify({ title, content: finalContent, category: "admin-learning" }),
      signal: AbortSignal.timeout(15000),
    });

    if (!upstreamRes.ok) {
      const text = await upstreamRes.text().catch(() => "");
      throw Object.assign(
        new Error(`App backend returned ${upstreamRes.status}: ${text}`),
        { status: upstreamRes.status }
      );
    }

    const data = await upstreamRes.json();
    return res.json({
      success: true,
      message: `Learning submitted to ${app.name} successfully.`,
      entry: data.entry || data,
    });
  } catch (error) {
    console.error("[appRegistry:submitAppLearning] error:", error);
    const status = (error.status >= 400 && error.status < 600) ? error.status : 502;
    return res.status(status).json({ success: false, message: error.message });
  }
}

async function listFirebaseProjects(req, res) {
  try {
    const projectIds = listProjectIds();
    return res.json({ success: true, firebaseProjects: projectIds });
  } catch (error) {
    console.error("[appRegistry:listFirebaseProjects] error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Firebase projects", error: error.message });
  }
}

module.exports = {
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
};
