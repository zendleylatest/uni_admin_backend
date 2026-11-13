const fs = require("fs");
const { FIREBASE_PROJECTS } = require("../config/firebaseProjects");

// projectId → firebase-admin App instance
const _initializedApps = new Map();

// ─── service-account helpers ───────────────────────────────────────────────

function normalizeServiceAccount(raw) {
  if (!raw || typeof raw !== "object") return raw;
  const normalized = { ...raw };
  if (typeof normalized.private_key === "string") {
    let key = normalized.private_key.trim();
    if (
      (key.startsWith('"') && key.endsWith('"')) ||
      (key.startsWith("'") && key.endsWith("'"))
    ) {
      key = key.slice(1, -1);
    }
    normalized.private_key = key.replace(/\\n/g, "\n");
  }
  return normalized;
}

function parseJsonOrBase64(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    const decoded = Buffer.from(raw, "base64").toString("utf8");
    return JSON.parse(decoded);
  }
}

function loadServiceAccount(projectId, projectConfig) {
  // 1. Explicit file path
  if (projectConfig.serviceAccountPath) {
    const filePath = projectConfig.serviceAccountPath;
    if (!fs.existsSync(filePath)) {
      throw new Error(
        `Service account file not found for project "${projectId}": ${filePath}`
      );
    }
    try {
      return normalizeServiceAccount(
        JSON.parse(fs.readFileSync(filePath, "utf8"))
      );
    } catch (e) {
      throw new Error(
        `Failed to parse service account file for project "${projectId}" (${filePath}): ${e.message}`
      );
    }
  }

  // 2. Named environment variable
  if (projectConfig.serviceAccountEnvKey) {
    const raw = process.env[projectConfig.serviceAccountEnvKey];
    if (!raw) {
      throw new Error(
        `Env var "${projectConfig.serviceAccountEnvKey}" not set for project "${projectId}"`
      );
    }
    try {
      return normalizeServiceAccount(parseJsonOrBase64(raw));
    } catch (e) {
      throw new Error(
        `Invalid JSON in env var "${projectConfig.serviceAccountEnvKey}" for project "${projectId}": ${e.message}`
      );
    }
  }

  // 3. Default project: fall back to the legacy env-var resolution so existing
  //    deployments that rely on FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_SERVICE_ACCOUNT
  //    continue to work without touching the new config file.
  if (projectConfig.isDefault) {
    const rawJson =
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
      process.env.FIREBASE_SERVICE_ACCOUNT;
    if (rawJson) {
      try {
        return normalizeServiceAccount(parseJsonOrBase64(rawJson));
      } catch {
        // fall through to the error below
      }
    }
    throw new Error(
      `No service account found for default project "${projectId}". ` +
        `Set FIREBASE_SERVICE_ACCOUNT_PATH, FIREBASE_SERVICE_ACCOUNT_JSON, FIREBASE_SERVICE_ACCOUNT, ` +
        `or add firebase-service-account.json to the backend root.`
    );
  }

  throw new Error(
    `No service account source configured for project "${projectId}". ` +
      `Add serviceAccountPath or serviceAccountEnvKey in config/firebaseProjects.js`
  );
}

// ─── public API ───────────────────────────────────────────────────────────

/**
 * Return (and lazily initialize) the Firebase Admin App for a given projectId.
 *
 * @param {string} projectId  Must match a key in config/firebaseProjects.js
 * @returns {import('firebase-admin').app.App}
 * @throws {Error} Unknown project, missing credentials, or SDK init failure
 */
function getFirebaseApp(projectId) {
  if (!projectId || typeof projectId !== "string") {
    throw new Error("firebaseProjectId must be a non-empty string");
  }

  const projectConfig = FIREBASE_PROJECTS[projectId];
  if (!projectConfig) {
    const known = Object.keys(FIREBASE_PROJECTS).join(", ") || "(none)";
    throw new Error(
      `Unknown Firebase project ID: "${projectId}". ` +
        `Register it in config/firebaseProjects.js. Known projects: ${known}`
    );
  }

  if (_initializedApps.has(projectId)) {
    return _initializedApps.get(projectId);
  }

  let admin;
  try {
    admin = require("firebase-admin");
  } catch {
    throw new Error("firebase-admin package is not installed");
  }

  // For the default project we (re)use the [DEFAULT] app so that existing code
  // calling admin.messaging() directly continues to work.
  if (projectConfig.isDefault) {
    if (admin.apps.length > 0) {
      const defaultApp = admin.app();
      _initializedApps.set(projectId, defaultApp);
      console.log(`[firebase] reusing [DEFAULT] app for project "${projectId}"`);
      return defaultApp;
    }

    const serviceAccount = loadServiceAccount(projectId, projectConfig);
    const app = admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    _initializedApps.set(projectId, app);
    console.log(`[firebase] initialized [DEFAULT] app for project "${projectId}"`);
    return app;
  }

  // Named (non-default) project — check if already initialized under this name.
  const existing = admin.apps.find((a) => a.name === projectId);
  if (existing) {
    _initializedApps.set(projectId, existing);
    return existing;
  }

  const serviceAccount = loadServiceAccount(projectId, projectConfig);
  try {
    const app = admin.initializeApp(
      { credential: admin.credential.cert(serviceAccount) },
      projectId
    );
    _initializedApps.set(projectId, app);
    console.log(`[firebase] initialized named app "${projectId}"`);
    return app;
  } catch (error) {
    throw new Error(
      `Failed to initialize Firebase app for project "${projectId}": ${error.message}`
    );
  }
}

/**
 * Returns the default Firebase Admin App (backward-compatible replacement for
 * the old ensureFirebaseAdmin() which returned the admin module).
 *
 * Callers that do `firebaseAdmin.messaging().sendEachForMulticast(...)` continue
 * to work because firebase-admin App instances expose the same .messaging() method.
 *
 * @returns {import('firebase-admin').app.App | null}
 */
function ensureFirebaseAdmin() {
  const defaultId = getDefaultProjectId();
  if (!defaultId) {
    console.warn("[firebase] No projects configured in config/firebaseProjects.js");
    return null;
  }
  try {
    return getFirebaseApp(defaultId);
  } catch (error) {
    console.warn(`[firebase] Could not initialize default project: ${error.message}`);
    return null;
  }
}

/**
 * Returns the firebaseProjectId that is marked as default, or the first
 * registered project if none is marked, or null if no projects are configured.
 *
 * @returns {string | null}
 */
function getDefaultProjectId() {
  const keys = Object.keys(FIREBASE_PROJECTS);
  return (
    keys.find((k) => FIREBASE_PROJECTS[k].isDefault) || keys[0] || null
  );
}

/**
 * Returns all configured project IDs.
 * @returns {string[]}
 */
function listProjectIds() {
  return Object.keys(FIREBASE_PROJECTS);
}

module.exports = {
  getFirebaseApp,
  ensureFirebaseAdmin,
  getDefaultProjectId,
  listProjectIds,
};
