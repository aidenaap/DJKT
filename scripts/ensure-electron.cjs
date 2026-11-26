// Downloads the Electron binary if its install step was skipped (fixes electron-vite "Electron uninstall").
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

const electronDir = join(__dirname, '..', 'node_modules', 'electron');
if (!existsSync(join(electronDir, 'path.txt'))) {
  console.log('Electron binary missing. Downloading it now...');
  execFileSync(process.execPath, [join(electronDir, 'install.js')], { stdio: 'inherit' });
}
