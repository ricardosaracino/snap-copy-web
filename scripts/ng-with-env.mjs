import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

try {

  loadEnvFile(new URL('../.env', import.meta.url));

} catch (error) {

  if (error.code !== 'ENOENT') {
    throw error;
  }
}

const cliUrl = new URL('../node_modules/@angular/cli/bin/ng.js', import.meta.url);

const apiBaseUrl = process.env.API_BASE_URL ?? '/api/v2';

const buildTimestamp = new Date().toISOString();

// Run the local CLI in this process so it owns exit codes, signals, and watch mode.
process.argv[1] = fileURLToPath(cliUrl);

process.argv.push(
  '--define',
  `__SNAP_COPY_API_BASE_URL__=${JSON.stringify(apiBaseUrl)}`,
  '--define',
  `__SNAP_COPY_BUILD_TIMESTAMP__=${JSON.stringify(buildTimestamp)}`,
);

await import(cliUrl.href);
