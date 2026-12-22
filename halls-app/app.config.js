const fs = require('fs');
const path = require('path');

/**
 * Everything is in app.json except what depends on a file being present:
 * phone notifications need the Firebase project's google-services.json, which
 * is not kept in the repository. With the file next to this one the build
 * includes it; without it the app builds and runs, and simply cannot be rung
 * while it is closed.
 */
module.exports = ({ config }) => {
  const services = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(services)) {
    config.android = { ...config.android, googleServicesFile: './google-services.json' };
  }
  return config;
};
