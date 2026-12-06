#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync,copyFileSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {parseArgs} from 'node:util';
import {assertRelease,digest,exemptionApproval,exemptionError,independentApproval,LIVE_CHECKS,newRound,PROTECTED,protectedUpdates,releaseAuthorization,requiredLiveChecks,SHA} from './policy.mjs';
import {archiveCommit,checkPlan,commandCheck,credentialFindings,isolatedEnvironment,pagesBuild} from './checks.mjs';

const githubRepo = 'jacky450710/stock-lens';
const owner = githubRepo.split('/')[0];
const git = (...args) => execFileSync('git', args, {encoding:'utf8', maxBuffer:64 * 1024 * 1024}).trim();
const root = git('rev-parse','--show-toplevel');
process.chdir(root);
const common = resolve(git('rev-parse','--git-common-dir'));
const state = join(common,'stock-lens-review');
const now = () => new Date().toISOString();
const unverified = detail => ({status:'NOT VERIFIED',detail});
const denied = detail => ({status:'FAIL',detail});
const read = path => JSON.parse(readFileSync(path,'utf8'));
const json = (path,data) => {
  writeFileSync(path+'.tmp',JSON.stringify(data,null,2)+'\n',{mode:0o600});
  renameSync(path+'.tmp',path);
};
const list = value => value.split('\0').filter(Boolean);
const changedPaths = (base,head) => list(git('diff','--name-only','-z',base,head));
const gh = (endpoint, paginated = false) => {
  const args = ['api','--method','GET',`repos/${githubRepo}/${endpoint}`];
  if (paginated) args.push('--paginate','--slurp');
  const value = JSON.parse(execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:20_000,maxBuffer:5 * 1024 * 1024}));
  return paginated ? value.flat() : value;
};

function approvals(report) {
  const unavailable = {
    review:unverified('需要 GitHub 上針對此候選版本的非作者審查。'),
    authorization:unverified('需要獨立審查後針對此版本及分支的擁有者發布指示。'),
  };
  if (!report.pr) return unavailable;
  try {
    const pr = gh(`pulls/${report.pr}`);
    if (pr.state !== 'open' || pr.draft || pr.base.repo.full_name !== githubRepo || pr.base.ref !== report.target
      || pr.base.sha !== report.base || !pr.head.ref.startsWith('candidate/') || pr.head.sha !== report.head) {
      return {...unavailable,review:unverified('PR 的基準、狀態或提交與這次驗收不一致。')};
    }
    const commits = gh(`pulls/${report.pr}/commits`,true);
    if (commits.length !== pr.commits || !commits.some(commit => commit.sha === report.head)) return unavailable;
    const contributors = commits.flatMap(commit => [
      commit.author?.login,
      commit.commit.author.email.match(/(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i)?.[1],
      ...[...commit.commit.message.matchAll(/^Co-authored-by: .*<(?:\d+\+)?([^@]+)@users\.noreply\.github\.com>$/gmi)].map(match=>match[1]),
    ]).filter(Boolean);
    const githubReview = independentApproval(pr,gh(`pulls/${report.pr}/reviews`,true),contributors,report.head);
    const substitute = githubReview.status === 'NOT VERIFIED'
      ? exemptionApproval(report.exemption,pr,report.head,report.target) : null;
    const review = substitute ?? githubReview;
    const authorization = review.status === 'PASS'
      ? releaseAuthorization(gh(`issues/${report.pr}/comments`,true),owner,report.head,report.target,review.at,
        {strictlyAfter:substitute !== null})
      : unavailable.authorization;
    return {review,authorization};
  } catch {
    return {...unavailable,review:unverified('無法讀取 GitHub PR 證據。')};
  }
}

function evidenceInput(path, report) {
  const input = read(resolve(path));
  if (input.head !== report.head || !Array.isArray(input.live) || !Array.isArray(input.findings)
    || !Array.isArray(input.risks) || !input.risks.every(value => typeof value === 'string' && value.trim()))
    throw Error('外部證據需包含本提交 head、live、findings 與 risks。');
  if (Object.hasOwn(input,'exemption')) {
    const error = exemptionError(input.exemption,{head:{ref:`candidate/${report.task}`}},report.head,report.target);
    if (error) throw Error(error);
  }
  const ids = new Set();
  for (const check of input.live) {
    if (!Object.hasOwn(LIVE_CHECKS,check.id) || ids.has(check.id) || !['PASS','FAIL','NOT VERIFIED'].includes(check.status))
      throw Error('實測項目必須唯一，且使用規定的狀態。');
    ids.add(check.id);
    if (check.status !== 'NOT VERIFIED' && (check.method !== 'real' || !String(check.reference||'').trim()
      || !String(check.observed||'').trim() || !Number.isFinite(Date.parse(check.at)) || Date.parse(check.at)>Date.now()+300_000
      || !['existing-preview','isolated-real-service','production-readonly'].includes(check.environment))) {
      throw Error('實測狀態需要實際環境、時間、原始證據引用及觀察結果。');
    }
  }
  for (const finding of input.findings) {
    if (!['P0','P1','P2','P3'].includes(finding.severity) || !['OPEN','FIXED'].includes(finding.state) ||
      !['location','cause','impact','fix'].every(key=>typeof finding[key] === 'string' && finding[key].trim()))
      throw Error('問題需列出級別、狀態、位置、原因、影響與修復。');
  }
  return input;
}

function statusOf(report) {
  if (report.checks.some(check=>check.status==='FAIL') ||
    Object.values(report.live).some(check=>check.status==='FAIL') || report.review.status==='FAIL' ||
    report.findings.some(item=>['P0','P1'].includes(item.severity)&&item.state==='OPEN')) return 'FAIL';
  return report.checks.some(check=>check.status==='NOT VERIFIED'&&check.required!==false) ||
    Object.values(report.live).some(check=>check.required&&check.status!=='PASS') ||
    report.review.status!=='PASS' || report.authorization.status!=='PASS' ? 'NOT VERIFIED' : 'PASS';
}

function checkHashes(report) {
  return Object.fromEntries(report.checks.flatMap(check=>check.proof&&existsSync(check.proof.file)
    ? [[check.id,digest(readFileSync(check.proof.file))]] : []));
}

function pagesStatus(report) {
  try {
    assertRelease(report,{head:report.head,base:report.base,target:report.target,hashes:checkHashes(report)});
    return 'PASS';
  } catch {
    return 'NOT VERIFIED';
  }
}

function writeReport(directory,report) {
  report.status = statusOf(report);
  if (report.target==='deploy/pages') report.pagesRelease = pagesStatus(report);
  const evidence = value=>[value.status,value.url,value.detail].filter(Boolean).join(' · ');
  const text = [
    '# Stock Lens 驗收報告', '',
    `- 完整審查結果 ${report.status}，第 ${report.round} / 3 輪`,
    ...(report.pagesRelease?[`- Pages 發布檢查 ${report.pagesRelease}`]:[]),
    `- 正式基準 \`${report.base}\` · 目標 \`${report.target}\``,
    `- 候選提交 \`${report.head}\``, `- 開始時間 ${report.startedAt} · 最近更新 ${now()}`,
    `- 獨立審查 ${evidence(report.review)}`, `- 發布授權 ${evidence(report.authorization)}`,
    '', '## 修改清單', '', ...report.paths.map(path=>`- \`${path}\``),
    '', '## 檢查證據', '',
    ...report.checks.map(check=>`- ${check.status} · ${check.id}${check.required===false?'（選用）':''} · \`${check.command}\` · ${check.finishedAt || '未執行'}${check.exitCode===undefined?'':` · exit ${check.exitCode}`} · ${check.proof ? `\`${check.proof.file}\` · SHA-256 \`${check.proof.sha256}\`` : check.detail}`),
    '', '隔離測試標為 FIXTURE ONLY。正式行情、會員與部署的實測另列。', '',
    '## 實測與適用範圍', '',
    ...Object.entries(report.live).map(([id,check])=>`- ${LIVE_CHECKS[id]}（${check.required?'必要':'本次不要求'}）· ${check.status}${check.reference?` · ${check.environment} · ${check.at} · ${check.observed} · ${check.reference}`:''}`),
    '', '## 問題與處置', '',
    ...(report.findings.length ? report.findings.map(item=>`- ${item.severity} · ${item.state} · ${item.location}  \n  原因 ${item.cause}。影響 ${item.impact}。修復 ${item.fix}。`) : ['- 本輪未記錄具體問題。']),
    '', '## 尚未解決與部署風險', '',
    ...report.risks.map(value=>`- ${value}`),
    ...((report.pagesRelease??report.status)==='PASS'?[]:['- 尚缺的發布檢查以上述檢查狀態為準。']),
    '', '正式部署 NOT VERIFIED。此驗收流程不寫入正式分支或部署。', '',
  ].join('\n');
  json(join(directory,'report.json'),report);
  writeFileSync(join(directory,'report.md'),text,{mode:0o600});
}

function staticEvidence(directory,id,command,details,passed) {
  const file = join(directory,id+'.log'), finishedAt = now();
  const log = `[${finishedAt}] ${command}\n${details}\nexit=${passed?0:1}\n`;
  writeFileSync(file,log,{mode:0o600});
  return {id,command,kind:'static',status:passed?'PASS':'FAIL',finishedAt,proof:{file,sha256:digest(log)}};
}

function findingsFor(checks, credentials) {
  return [
    ...credentials.map(location=>({severity:'P0',state:'OPEN',location,cause:'變更包含高可信度的秘密格式或環境秘密檔',
      impact:'憑證可能流出',fix:'移除憑證並確認是否需要撤銷或輪替，重新審查'})),
    ...checks.filter(check=>check.status==='FAIL'&&check.id!=='credential-diff').map(check=>({
      severity:'P1',state:'OPEN',location:check.proof.file,cause:`${check.id} 回傳失敗`,
      impact:'對應功能或安全條件未通過驗收',fix:'檢查日誌，在候選分支修復並重跑',
    })),
  ];
}

function updateReview(directory, report, options) {
  if (options.pr !== undefined) {
    if (!/^[1-9]\d*$/.test(options.pr)) throw Error('--pr 必須是現有 PR 編號。');
    report.pr = Number(options.pr);
  }
  if (options.evidence) {
    const input = evidenceInput(options.evidence, report);
    if (input.exemption) report.exemption = input.exemption;
    report.findings = [...report.autoFindings,...input.findings];
    report.risks = input.risks;
    for (const check of input.live) report.live[check.id] = {...check,required:report.live[check.id].required};
  }
  Object.assign(report,approvals(report));
  writeReport(directory,report);
  console.log(`${report.pagesRelease??report.status} ${report.head.slice(0,12)} · ${report.round}/3 · ${join(directory,'report.md')}`);
}

async function run(options) {
  const branch = git('branch','--show-current');
  const task = branch.match(/^candidate\/([0-9A-Za-z][0-9A-Za-z._-]{0,79})$/)?.[1];
  if (!task) throw Error('請用 candidate/<任務名稱> 分支執行，每次修正沿用同一分支。');
  if (git('status','--porcelain','--untracked-files=no')) throw Error('請先提交追蹤中的修改，讓測試對應確切提交。');
  const target = options.target || 'deploy/pages';
  if (!PROTECTED.has(target)) throw Error('目標必須是 deploy/pages 或 main。');
  const base = git('rev-parse','--verify',options.base || `refs/remotes/origin/${target}`);
  const head = git('rev-parse','HEAD');
  if (!SHA.test(base) || head === base) throw Error('候選分支須有待驗收的提交。');
  git('merge-base','--is-ancestor',base,head);
  const taskDirectory = join(state,task),progress = join(taskDirectory,'current.json');
  const previous = existsSync(progress)?read(progress):null;
  if (previous?.base && previous.base!==base) git('merge-base','--is-ancestor',previous.base,base);
  const round = newRound(previous);
  if (previous?.target && previous.target!==target) throw Error('同一任務須保留原目標。');
  const directory = join(taskDirectory,`round-${round}`);
  mkdirSync(taskDirectory,{recursive:true,mode:0o700});
  mkdirSync(directory,{mode:0o700});
  json(progress,{base,head,target,round});
  const paths = changedPaths(base,head), required = requiredLiveChecks(paths);
  const report = {
    base,head,target,task,round,paths,all:!!options.all,startedAt:now(),checks:[],
    review:unverified('未讀取'),authorization:unverified('未讀取'),findings:[], autoFindings:[],
    live:Object.fromEntries(Object.keys(LIVE_CHECKS).map(id=>[id,{...unverified('缺少實測證據。'),required:required[id]}])),
    risks:['雲端發布、正式 D1 備份與真實會員額度以各階段實際回執為準。'],
  };
  const added = list(git('diff','--name-only','--diff-filter=ACMRT','-z',base,head));
  const credentials = credentialFindings(git('-c','core.quotePath=false','diff','--no-ext-diff','--no-textconv','--unified=0',base,head),added);
  report.checks.push(staticEvidence(directory,'credential-diff','git diff + credential signatures',
    credentials.join('\n') || '未發現此掃描可識別的憑證格式。',!credentials.length));
  try {
    git('diff','--check',base,head);
    report.checks.push(staticEvidence(directory,'diff-check','git diff --check','exit 0',true));
  } catch {
    report.checks.push(staticEvidence(directory,'diff-check','git diff --check','git diff --check 非零結束。',false));
  }
  const snapshot = mkdtempSync(join(tmpdir(),'stock-lens-review-'));
  const parity = {id:'dual-site-parity',cwd:'.',command:'node',
    args:['web/locked/scripts/verify-dual-site-parity.mjs','web/source'],kind:'static'};
  const plan = target==='deploy/pages'&&!options.all?[parity,pagesBuild('source'),pagesBuild('locked')]
    :[parity,...checkPlan(paths,options.all)];
  try {
    if (credentials.length) throw Error('發現可能的憑證，停止執行候選程式。');
    archiveCommit(root,head,snapshot);
    // Keep fixture and dependency execution away from credentials and the working tree.
    for (const entry of plan) {
      const cwd = join(snapshot,entry.cwd);
      if (entry.optionalPaths) entry.optionalPaths=entry.optionalPaths.filter(path=>existsSync(join(cwd,path)));
      const dependenciesMissing = entry.kind==='fixture'&&
        /^web\//.test(entry.cwd)&&!existsSync(join(cwd,'node_modules','.package-lock.json'));
      const testsMissing = entry.optionalPaths&&!entry.optionalPaths.length ||
        entry.optionalPythonTests&&!readdirSync(cwd).some(name=>/^test_.*\.py$/.test(name));
      if (dependenciesMissing||testsMissing) {
        report.checks.push({id:entry.id,required:entry.required!==false,status:'NOT VERIFIED',command:entry.command,
          detail:dependenciesMissing?'相依套件未安裝，測試未執行。':'此版本沒有對應的測試檔。'});
      } else {
        report.checks.push(await commandCheck(entry,snapshot,directory,isolatedEnvironment(head,entry.kind)));
      }
    }
  } catch (error) {
    for (const entry of plan.filter(item=>!report.checks.some(check=>check.id===item.id)))
      report.checks.push({id:entry.id,required:entry.required!==false,command:entry.command,status:'NOT VERIFIED',detail:error.message});
  } finally { rmSync(snapshot,{recursive:true,force:true}); }
  report.autoFindings=findingsFor(report.checks,credentials);
  report.findings=report.autoFindings;
  updateReview(directory,report,options);
  mkdirSync(join(state,'commits'),{recursive:true,mode:0o700});
  json(join(state,'commits',head+'.json'),{task,round});
  if ((report.pagesRelease??report.status) !== 'PASS') process.exitCode = 1;
}

function reportFor(head) {
  if (!SHA.test(head)) throw Error('候選 SHA 無效或正在刪除正式分支。');
  const pointer = join(state,'commits',head+'.json');
  if (!existsSync(pointer)) throw Error('此提交沒有候選版驗收報告。');
  const {task,round} = read(pointer);
  const directory = join(state,task,`round-${round}`);
  const report = read(join(directory,'report.json'));
  const latest = read(join(state,task,'current.json'));
  if (latest.head!==head || latest.round!==round) throw Error('此報告已被最新候選輪次取代。');
  return {directory,report};
}

function verify(update) {
  const {directory,report} = reportFor(update.head);
  if (!SHA.test(update.base)) throw Error('正式分支建立或刪除不在此驗收範圍。');
  git('merge-base','--is-ancestor',update.base,update.head);
  // Compare to the exact remote ref named by pre-push. Never allow a stale base.
  if (report.base!==update.base || report.target!==update.target) throw Error('正式分支有變動或目標不同，需以最新基準重新驗收。');
  if (update.target==='deploy/pages') {
    assertRelease(report,{...update,hashes:checkHashes(report)});
    console.log(`Stock Lens Pages release gate · ${update.head.slice(0,12)}`);
    return;
  }
  const paths = changedPaths(update.base,update.head);
  const plan = [{id:'credential-diff'},{id:'diff-check'},{id:'dual-site-parity'},...checkPlan(paths,report.all)];
  for (const entry of plan) {
    const check = report.checks.find(item=>item.id===entry.id);
    if (!check) throw Error('驗收報告缺少必要檢查。');
    check.required = entry.required!==false;
  }
  const required = requiredLiveChecks(paths);
  for (const id of Object.keys(LIVE_CHECKS)) report.live[id].required = required[id];
  Object.assign(report,approvals(report));
  writeReport(directory,report);
  assertRelease(report,{...update,hashes:checkHashes(report)});
  console.log(`Stock Lens release gate · ${update.target} · ${update.head.slice(0,12)}`);
}

function install() {
  let configured = '';
  try { configured = git('config','--get-all','core.hooksPath'); }
  catch (error) { if (error.status !== 1) throw error; }
  if (configured) throw Error('已有 core.hooksPath，請整合現有 pre-push。');
  const path = join(common,'hooks','pre-push'), template = join(root,'tools/review/pre-push');
  if (existsSync(path) && !readFileSync(path,'utf8').includes('# Stock Lens protected branches')) throw Error('已有 pre-push；保留原檔。');
  mkdirSync(join(common,'hooks'),{recursive:true});
  const runtime = join(state,'hook-runtime');
  mkdirSync(runtime,{recursive:true,mode:0o700});
  for (const file of ['gate.mjs','policy.mjs','checks.mjs']) copyFileSync(join(root,'tools/review',file),join(runtime,file));
  copyFileSync(template,path);
  // copyFileSync retains an existing mode. chmod explicitly handles updates.
  execFileSync('chmod',['0755',path]);
  console.log(`本機閘門已安裝：${path}`);
}

try {
  const [mode,...rest] = process.argv.slice(2);
  const {values:options} = parseArgs({args:rest,options:{base:{type:'string'},target:{type:'string'},head:{type:'string'},
    pr:{type:'string'},evidence:{type:'string'},all:{type:'boolean'}},allowPositionals:false});
  if (mode==='run') await run(options);
  else if (mode==='report') {
    const {directory,report} = reportFor(options.head || git('rev-parse','HEAD'));
    updateReview(directory,report,options);
    if (report.status !== 'PASS') process.exitCode=1;
  } else if (mode==='pre-push') {
    for (const update of protectedUpdates(readFileSync(0,'utf8'))) verify(update);
  } else if (mode==='install') install();
  else throw Error('使用 run、report 或 install。');
} catch (error) {
  console.error(`Stock Lens · ${error.message}`);
  process.exitCode = 1;
}
