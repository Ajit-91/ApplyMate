module.exports = {
  apps: [
    {
      name: 'applymate-browser-worker',
      cwd: '.',
      script: 'apps/browser-worker/dist/index.js',
      node_args: '--env-file-if-exists=.env',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      max_memory_restart: '550M',
      kill_timeout: 10000,
      env: {
        NODE_ENV: 'production',
        BROWSER_HEADLESS: 'true',
        MAX_CONCURRENT_SESSIONS: '1',
        REMOTE_VIEW_ENABLED: 'false',
      },
    },
  ],
};
