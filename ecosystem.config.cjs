// Example PM2 process config for running Magic Hand in production.
// The server only binds 127.0.0.1; publish it through your own reverse proxy
// or tunnel (see README / docs/public-testing.md). Override values such as
// MAGICHAND_DSH_BIN, MAGICHAND_WORKDIR, MAGICHAND_PUBLIC_ORIGINS and PORT via
// environment variables for your machine.
const path = require('node:path');

const repo = __dirname;
const workspace = path.resolve(repo, '..');

module.exports = {
  apps: [
    {
      name: 'magichand',
      cwd: repo,
      script: 'server/index.ts',
      interpreter: process.env.MAGICHAND_NODE_BIN || 'node',
      node_args: '--import tsx',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || '4318',
        MAGICHAND_MODE: process.env.MAGICHAND_MODE || 'live',
        MAGICHAND_DSH_BIN: process.env.MAGICHAND_DSH_BIN || 'dsh',
        MAGICHAND_WORKDIR: process.env.MAGICHAND_WORKDIR || workspace,
        MAGICHAND_STORE_DIR:
          process.env.MAGICHAND_STORE_DIR || path.join(repo, '.magichand'),
        MAGICHAND_AUTH_FILE:
          process.env.MAGICHAND_AUTH_FILE ||
          path.join(repo, '.magichand', 'auth.json'),
        ...(process.env.MAGICHAND_PUBLIC_ORIGINS
          ? { MAGICHAND_PUBLIC_ORIGINS: process.env.MAGICHAND_PUBLIC_ORIGINS }
          : {}),
      },
      autorestart: true,
      restart_delay: 3000,
      max_memory_restart: '800M',
      kill_timeout: 10000,
      time: true,
    },
  ],
};
