// Serves the built staff dashboard at /staff.
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');

const BUILD = path.join(__dirname, '../../dashboard/dist');

function dashboardRoutes(config, folder = BUILD) {
  const router = express.Router();
  if (!fs.existsSync(path.join(folder, 'index.html'))) return router;
  router.use(
    '/staff',
    helmet({
      contentSecurityPolicy: {
        directives: {
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          upgradeInsecureRequests: config.PUBLIC_BASE_URL.startsWith('https:') ? [] : null,
        },
      },
    }),
    // File names under assets change with their content, so browsers may keep them.
    express.static(folder, {
      setHeaders: (res, file) => res.set('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'),
    }),
  );
  return router;
}

module.exports = { dashboardRoutes };
