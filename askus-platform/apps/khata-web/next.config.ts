import type { NextConfig } from 'next';
import { HOME } from './lib/site';
// Plain static files, put into the /khata folder of the solutions website by its scripts/add-khata.mjs. No web server to run.
const config: NextConfig = { output: 'export', basePath: HOME, reactStrictMode: true, devIndicators: false, allowedDevOrigins: ['127.0.0.1'] };
export default config;
