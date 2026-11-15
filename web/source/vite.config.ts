import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { sites } from "./build/sites-vite-plugin";
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;
const pagesBuild=process.env.STOCK_LENS_PAGES_BUILD==='1';
const pagesConfig=pagesBuild?JSON.parse(readFileSync(resolve('wrangler.json'),'utf8')):null;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const localBindingConfig = {
  main: "./worker/index.ts",
  ...(pagesConfig?{name:pagesConfig.name,vars:pagesConfig.vars,compatibility_date:pagesConfig.compatibility_date}:{}),
  compatibility_flags: ["nodejs_compat"],
  // Every request passes through the Reader-only Worker, including asset paths.
  assets: {run_worker_first: true},
  d1_databases: !pagesBuild && d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: !pagesBuild && r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async () => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: {
      host: "0.0.0.0",
      allowedHosts: ["terminal.local"],
      ...(isCodexSeatbeltSandbox
        ? { watch: { useFsEvents: false, usePolling: true } }
        : {}),
    },
    plugins: [
      {name:'source-readonly-runtime-capability',enforce:'pre' as const,resolveId(source:string,importer:string|undefined){
        if(source==='cloudflare:workers'&&importer?.startsWith(process.cwd()+'/')&&!importer.includes('/node_modules/')&&!importer.endsWith('/source-reader-runtime.ts')&&!importer.endsWith('/source-update-host.ts'))return resolve('lib/source-reader-runtime.ts');
      }},
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: localBindingConfig,
      }),
    ],
  };
});
