import {spawn, spawnSync} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {digest} from './policy.mjs';

const secretPatterns = [
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{18,}\b/,
];
const secretPath = /(?:^|\/)(?:deploy\.env|(?:source|locked)-secrets\.json|\.env(?:\.local|\.production(?:\.local)?)?)$/;

// Diff scans are scoped to known high-confidence signatures and never echo values.
export function credentialFindings(diff, addedPaths) {
  const findings = addedPaths.filter(path => secretPath.test(path));
  let path = '', line = 0;
  for (const text of diff.split('\n')) {
    if (text.startsWith('+++ b/')) path = text.slice(6);
    else if (text.startsWith('@@')) line = Number(text.match(/\+(\d+)/)?.[1] || 0);
    else if (text.startsWith('+')) {
      if (secretPatterns.some(pattern => pattern.test(text))) findings.push(`${path}:${line}`);
      line++;
    } else if (text.startsWith(' ')) line++;
  }
  return [...new Set(findings)];
}

const suite = (id, cwd, args) => ({id, cwd, command: 'node', args, kind: 'fixture'});
const unique = items => [...new Set(items)];
export const pagesBuild = site => ({id: `build-${site}`, cwd: `web/${site}`, command: 'node',
  args: ['../../cloudflare-pages/build.mjs'], kind: 'build'});

export function checkPlan(paths, all = false) {
  const plan = [suite('release-gate-regression', '.', ['--test', 'tools/review/gate.test.mjs'])];
  const webPaths = paths.filter(path => /^(web\/|cloudflare-pages\/|supabase\/|\.github\/workflows\/)/.test(path) && !/\.md$/.test(path));
  if (all || webPaths.length) {
    for (const site of ['source', 'locked']) {
      const extra = paths.filter(path => path.startsWith(`web/${site}/tests/`) && path.endsWith('.test.mjs'))
        .map(path => path.slice(`web/${site}/`.length));
      const existing = ['fund-flow-complete-replay.test.mjs', 'mixed-close-volume.test.mjs',
        'listed-etf-routes.test.mjs', 'technical-indicator-layout.test.mjs'];
      if (site === 'source') existing.push('daily-change.test.mjs', 'shared-institutional-decision.test.mjs', 'official-read-audit-regressions.test.mjs');
      plan.push(pagesBuild(site));
      plan.push({...suite(`regression-${site}`, `web/${site}`, ['--test']), optionalPaths: unique([...existing.map(name => `tests/${name}`), ...extra])});
    }
    plan.push(suite('security-unlocked', 'web/source', ['../../cloudflare-pages/test-runtime.mjs']));
    const security = ['member', 'reader', 'direct-r2', 'locked-assets', 'admin-members', 'gateway-rotation']
      .map(name => `cloudflare-pages/security-fixtures/${name}.test.mjs`);
    const extraSecurity = paths.filter(path => path.startsWith('cloudflare-pages/security-fixtures/') && path.endsWith('.test.mjs'));
    plan.push(suite('security-locked', 'web/locked', ['--test', ...unique([...security, ...extraSecurity]).map(path => '../../' + path)]));
  }
  const nasChanged = paths.some(path => /^nas-collector\/.*\.py$/.test(path));
  if (all || nasChanged) {
    plan.push({id:'nas-syntax', cwd:'nas-collector', command:'python3',
      args:['-c', "import ast,pathlib; [ast.parse(p.read_text(),filename=str(p)) for p in pathlib.Path('.').glob('*.py')]"], kind:'static'});
    plan.push({id:'nas-regression', cwd:'nas-collector', command:'python3',
      args:['-m','unittest','discover','-p','test_*.py'], kind:'fixture', optionalPythonTests:true, required:nasChanged});
  }
  return plan;
}

export function isolatedEnvironment(head, kind) {
  const keys = ['PATH','HOME','TMPDIR','LANG','LC_ALL','TERM','SYSTEMROOT','npm_config_cache','NPM_CONFIG_CACHE','npm_config_offline'];
  // Dependency setup can use the host package proxy. Test processes remain credential-free.
  if (kind==='build') keys.push('HTTP_PROXY','HTTPS_PROXY','NO_PROXY','http_proxy','https_proxy','no_proxy','NODE_EXTRA_CA_CERTS');
  const inherited = Object.fromEntries(keys.filter(key => process.env[key]).map(key => [key, process.env[key]]));
  return {...inherited, npm_config_fetch_retries:'1', npm_config_fetch_timeout:'20000',
    CI:'1', CF_PAGES_COMMIT_SHA:head, GITHUB_SHA:head, WRANGLER_SEND_METRICS:'false', PYTHONDONTWRITEBYTECODE:'1'};
}

export function archiveCommit(root, head, destination) {
  const archive = spawnSync('git', ['archive', '--format=tar', head], {cwd: root, maxBuffer: 128 * 1024 * 1024});
  if (archive.status !== 0) throw Error('無法擷取候選提交。');
  const unpack = spawnSync('tar', ['-xf', '-', '-C', destination], {input: archive.stdout});
  if (unpack.status !== 0) throw Error('無法解開候選提交。');
}

export async function commandCheck(check, snapshot, logs, env) {
  const cwd = resolve(snapshot, check.cwd);
  const args = [...check.args, ...(check.optionalPaths || [])];
  const startedAt = new Date().toISOString(), file = resolve(logs, check.id + '.log');
  const out = createWriteStream(file, {mode: 0o600});
  const command = [check.command, ...args].join(' ');
  out.write(`[${startedAt}] cwd=${check.cwd}\n${command}\n`);
  const exitCode = await new Promise(resolveExit => {
    const child = spawn(check.command, args, {cwd, env, stdio:['ignore','pipe','pipe'], timeout:600_000});
    child.stdout.pipe(out,{end:false});
    child.stderr.pipe(out,{end:false});
    child.on('error', error => out.write(String(error) + '\n'));
    child.on('close', (code, signal) => {
      out.end(`\nexit=${code} signal=${signal || '-'}\n`, () => resolveExit(code ?? 1));
    });
  });
  const bytes = readFileSync(file);
  return {id:check.id, required:check.required!==false, command, startedAt, finishedAt:new Date().toISOString(), exitCode, kind:check.kind,
    status:exitCode !== 0 ? 'FAIL' : check.kind === 'fixture' ? 'FIXTURE ONLY' : 'PASS',
    proof:{file, sha256:digest(bytes)}};
}
