// Production process for the Magic Hand prompt forest on this host.
// The server itself only binds 127.0.0.1; nginx publishes your-host.example.
const path = require('node:path');

const repo = __dirname;
const workspace = path.resolve(repo, '..');

module.exports = {
  apps: [
    {
      name: 'magichand',
      cwd: repo,
      script: 'server/index.ts',
      interpreter: '/home/user/.nvm/versions/node/v24.22.3/bin/node',
      node_args: '--import tsx',
      env: {
        NODE_ENV: 'production',
        PORT: '4318',
        PATH: '/home/user/.nvm/versions/node/v24.22.3/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        MAGICHAND_MODE: 'live',
        MAGICHAND_DSH_BIN: '/home/user/.nvm/versions/node/v24.22.3/bin/dsh',
        MAGICHAND_WORKDIR: workspace,
        MAGICHAND_STORE_DIR: path.join(repo, '.magichand'),
        MAGICHAND_AUTH_FILE: path.join(repo, '.magichand', 'auth.json'),
        MAGICHAND_PUBLIC_ORIGINS: 'https://your-host.example',
      },
      autorestart: true,
      restart_delay: 3000,
      max_memory_restart: '800M',
      kill_timeout: 10000,
      time: true,
    },
  ],
};
