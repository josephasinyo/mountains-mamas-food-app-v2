// Run this script to add Specialty Menus columns to meals and company_app_config in Supabase
// Usage: SUPABASE_ACCESS_TOKEN=your_token node scripts/apply_specialty_menus_migration.js

const https = require('https');
const fs = require('fs');
const path = require('path');

// Read .env.local
const envPath = path.join(__dirname, '..', '.env.local');
if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
            const key = trimmed.slice(0, eqIdx).trim();
            const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
            if (!process.env[key]) process.env[key] = val;
        }
    }
}

const TOKEN = process.env.SUPABASE_ACCESS_TOKEN || '';
const PROJECT_ID = 'annrpkzwsghiwwkxqdxv';

const queries = [
    `ALTER TABLE meals ADD COLUMN IF NOT EXISTS company_id UUID NULL REFERENCES tour_companies(id) ON DELETE CASCADE;`,
    `ALTER TABLE meals ADD COLUMN IF NOT EXISTS source_meal_id UUID NULL REFERENCES meals(id) ON DELETE SET NULL;`,
    `CREATE INDEX IF NOT EXISTS idx_meals_company_id ON meals(company_id);`,
    `ALTER TABLE company_app_config ADD COLUMN IF NOT EXISTS use_custom_menu BOOLEAN NOT NULL DEFAULT false;`,
    `ALTER TABLE company_app_config ADD COLUMN IF NOT EXISTS allow_company_menu_editing BOOLEAN NOT NULL DEFAULT false;`
];

async function runQuery(sql) {
    return new Promise((resolve, reject) => {
        const body = JSON.stringify({ query: sql });
        const options = {
            hostname: 'api.supabase.com',
            path: `/v1/projects/${PROJECT_ID}/database/query`,
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${TOKEN}`,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body),
            },
        };
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                const preview = sql.replace(/\s+/g, ' ').substring(0, 75);
                console.log(`[${res.statusCode}] ${preview}...`);
                if (res.statusCode >= 400) console.log('  Response:', data);
                resolve(res.statusCode);
            });
        });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

(async () => {
    if (!TOKEN) {
        console.error('Error: SUPABASE_ACCESS_TOKEN is required to run this script.');
        console.log('\nRun this SQL in Supabase SQL Editor:\n' + queries.join('\n'));
        process.exit(1);
    }
    console.log('Running Specialty Menus migration...\n');
    let failed = false;
    for (const q of queries) {
        const status = await runQuery(q);
        if (status >= 400) failed = true;
    }
    if (failed) {
        console.log('\nSome queries failed. You can run this SQL directly in the Supabase SQL Editor:\n');
        console.log(queries.join('\n'));
        process.exit(1);
    }
    console.log('\nMigration completed successfully!');
})();
