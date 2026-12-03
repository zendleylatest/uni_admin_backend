const path = require("path");

/**
 * Firebase project registry.
 *
 * To add a new Firebase project:
 *   1. Drop its service account JSON into the backend root directory.
 *   2. Add an entry below using the Firebase project ID as the key.
 *   3. No other code changes are needed.
 *
 * Per entry, provide ONE of:
 *   serviceAccountPath  — path to a .json file (absolute, or relative to process.cwd())
 *   serviceAccountEnvKey — name of an env var holding the JSON string or its base64 encoding
 *
 * Mark exactly one project as `isDefault: true` — it is used by legacy endpoints that
 * do not specify a project (e.g. user-specific sendNotification, "broadcast to all").
 */
const FIREBASE_PROJECTS = {
  "oxmite-flutter-apps": {
    isDefault: true,
    serviceAccountPath: path.resolve(process.cwd(), "firebase-service-account-project1.json"),
  },

  "odl-flutter-apps": {
    serviceAccountPath: path.resolve(process.cwd(), "firebase-service-account-project2.json"),
  },

  "odl-flutter-apps-2": {
    serviceAccountPath: path.resolve(process.cwd(), "firebase-service-account-project3.json"),
  },

  "mathsprint-7366": {
    serviceAccountPath: path.resolve(process.cwd(), "firebase-service-account-project4.json"),
  },

  // To add another project in future:
  //   1. Drop firebase-service-account-<name>.json in the backend root.
  //   2. Add an entry here with the Firebase project ID as the key.
  //   3. Set firebaseProjectId on the relevant AppRegistry records in the admin panel.
  //   No other code changes needed.
};

module.exports = { FIREBASE_PROJECTS };
