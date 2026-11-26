import {createHash} from 'node:crypto';

export const PROTECTED = new Set(['main', 'deploy/pages']);
export const SHA = /^[0-9a-f]{40}$/;
export const MAX_ROUNDS = 3;
export const PAGES_CHECKS = ['build-source', 'build-locked', 'dual-site-parity'];
export const LIVE_CHECKS = {
  market: '行情來源、資料日期、完整度與計算公式',
  fallback: 'API 備援、快取與來源錯誤',
  database: '資料庫及發布資料相容性',
  member: 'Locked 登入、匿名拒絕、權限與同股同日扣次',
  runtime: '兩站實際執行、部署準備與回退',
};
export const digest = value => createHash('sha256').update(value).digest('hex');

export function requiredLiveChecks(paths) {
  const code = paths.filter(path => !/\.md$|(?:^|\/)tests?\//i.test(path));
  return {
    market: code.some(path => /^(nas-collector\/|web\/[^/]+\/(lib\/|components\/stock\/|preview\/))/.test(path) && !/\.css$/.test(path)),
    fallback: code.some(path => /^(nas-collector\/|web\/[^/]+\/(?:app\/api\/|worker\/))|(?:reader|source|fallback|fetch|cache|intraday)/i.test(path)),
    database: code.some(path => /^(nas-collector\/|supabase\/)|(?:^|\/)(?:migrations?|schema|db)(?:[./]|$)|\.sql$/i.test(path)),
    member: code.some(path => /^supabase\/|(?:member|gateway|entitlement|quota|reader|locked-request-access)|^web\/locked\/(?:app\/api\/|worker\/)/i.test(path)),
    runtime: code.some(path => /^(?:\.github\/workflows\/|cloudflare-pages\/|web\/[^/]+\/(?:worker\/|wrangler\.|package(?:-lock)?\.json$))/.test(path)),
  };
}

export function newRound(previous) {
  const round = (previous?.round || 0) + 1;
  if (round > MAX_ROUNDS) throw Error('已達三輪上限。停止修復與發布，保留最後一次驗收報告。');
  return round;
}

export function independentApproval(pr, comments, contributors, head) {
  if (pr.head.sha !== head) return {status: 'NOT VERIFIED', detail: 'PR 的最新提交與候選提交不同。'};
  const opinion = new Map();
  for (const review of [...comments].sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at) || a.id - b.id)) {
    if (review.user?.type === 'User' && ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(review.author_association)
      && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) {
      opinion.set(review.user.login.toLowerCase(), review);
    }
  }
  const authors = new Set([pr.user.login, ...contributors].filter(Boolean).map(name => name.toLowerCase()));
  const independent = [...opinion.entries()].filter(([name]) => !authors.has(name)).map(([, review]) => review);
  const changes = independent.find(review => review.state === 'CHANGES_REQUESTED');
  if (changes) return {status: 'FAIL', detail: '有未解決的變更請求。', url: changes.html_url};
  const approval = independent.find(review => review.state === 'APPROVED' && review.commit_id === head);
  return approval
    ? {status: 'PASS', reviewer: approval.user.login, url: approval.html_url, at: approval.submitted_at}
    : {status: 'NOT VERIFIED', detail: '缺少非作者且對應本提交的 GitHub PR 核准。'};
}

export function releaseAuthorization(comments, owner, head, target, reviewAt) {
  const instruction = `/release ${head} ${target}`;
  const revoke = `/hold ${head} ${target}`;
  const matching = comments.filter(item => item.user?.type === 'User' && item.user.login.toLowerCase() === owner.toLowerCase()
    && ['OWNER', 'MEMBER'].includes(item.author_association) && [instruction, revoke].includes(item.body?.trim()))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  const last = matching[0];
  return last?.body?.trim() === instruction && Date.parse(last.created_at) >= Date.parse(reviewAt)
    && last.created_at === last.updated_at
    ? {status: 'PASS', url: last.html_url, at: last.created_at}
    : {status: 'NOT VERIFIED', detail: '缺少審查後由倉庫擁有者發出的本提交發布授權。'};
}

export function assertRelease(report, {head, base, target, hashes}) {
  if (report.head !== head || report.base !== base || report.target !== target
    || !Number.isInteger(report.round) || report.round < 1 || report.round > MAX_ROUNDS)
    throw Error('驗收資料與推送版本、基準或目標分支不一致。');
  if (target === 'deploy/pages') {
    for (const id of PAGES_CHECKS) {
      const check = report.checks.find(result => result.id === id);
      if (check?.status !== 'PASS' || !check.proof || hashes[id] !== check.proof.sha256)
        throw Error(`Pages 發布檢查未通過或缺少原始證據：${id}`);
    }
    return;
  }
  const results = report.checks.filter(check=>check.status!=='NOT VERIFIED'||check.required!==false);
  if (!results.length || results.some(check=>!['PASS','FIXTURE ONLY'].includes(check.status)
    || !check.proof || hashes[check.id]!==check.proof.sha256)) {
    throw Error('必要本機檢查失敗、未驗證或缺少原始證據。');
  }
  if (Object.keys(LIVE_CHECKS).some(id => report.live[id]?.required && report.live[id].status !== 'PASS')
    || Object.values(report.live).some(check => check.status === 'FAIL')
    || report.findings.some(finding => ['P0', 'P1'].includes(finding.severity) && finding.state === 'OPEN')) {
    throw Error('仍有必要實測未通過、實測失敗或未解決的 P0/P1。');
  }
  if (report.review.status !== 'PASS' || report.authorization.status !== 'PASS')
    throw Error('缺少有效的獨立審查或發布授權。');
}

export function protectedUpdates(input) {
  return input.trim().split('\n').flatMap(line => {
    const [, head, ref, base] = line.trim().split(/\s+/);
    const target = ref?.replace(/^refs\/heads\//, '');
    return ref?.startsWith('refs/heads/') && PROTECTED.has(target) ? [{head, base, target}] : [];
  });
}
