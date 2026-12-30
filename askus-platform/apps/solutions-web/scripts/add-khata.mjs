// Runs after this website is built. Builds Askus Khata (apps/khata-web) and puts it into out/khata, so both are one website and
// cost nothing more to host. Its response headers are in public/_headers.
import nextEnv from '@next/env'
import { execSync } from 'node:child_process'
import { cpSync, rmSync } from 'node:fs'

nextEnv.loadEnvConfig(process.cwd(), false) // the same NEXT_PUBLIC_API_BASE_URL as this website
execSync('npm run export', { cwd: '../khata-web', stdio: 'inherit' })
rmSync('out/khata', { recursive: true, force: true })
cpSync('../khata-web/out', 'out/khata', { recursive: true })
console.log('Askus Khata is in out/khata')
