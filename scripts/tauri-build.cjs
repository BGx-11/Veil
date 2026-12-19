const { spawnSync } = require('node:child_process');
const result = spawnSync(process.execPath, [require.resolve('@tauri-apps/cli/tauri.js'), 'build'], { stdio: 'inherit', env: { ...process.env, CI: 'false' } });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
