// PM2 process config for the VPS (Linux):
//   pm2 start ecosystem.config.cjs
//   pm2 save
//
// Crawls run inside the Next.js server via `after()`, so there is no separate
// worker process. kill_timeout gives in-flight crawls time to finish.
module.exports = {
  apps: [
    {
      name: "fusionbot-web",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start",
      interpreter: "node",
      env: { NODE_ENV: "production", PORT: "3000" },
      max_memory_restart: "512M",
      kill_timeout: 30000,
    },
  ],
};
