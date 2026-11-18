# NAS 收集器 v0.3.6 盤後分 K 更新

## 採集與發布

既有 `run.sh run` 和 `daily-publisher/daily_publish_v036.sh` 都會在日行情入庫後執行 `minutes-batch`。採集股池涵蓋最新已收盤交易日中，上市與上櫃可發布日行情內有成交的普通股。既有自選股優先，其餘優先更新快取最舊的個股。任一市場缺少當期行情時，`data/minute_batch_status.json` 會顯示缺少的市場。原 SQLite 歷史透過既有 `save_minutes` 保留，原始行情回應繼續做 SHA-256 驗證。

每批預設最多 3,600 秒，逐股請求相隔至少 1 秒，HTTP 429 會結束當批。若首輪部分完成，下一輪會依同交易日的進度接續。原設定如有 `minute_active_limit` 正整數，移除此設定或設為 `0` 即可採用完整股池。可用 `minute_batch_max_seconds` 與 `minute_request_gap_seconds` 調整單批時間和間隔。

- `data/minutes_latest.json` 是索引。分片位於 `data/minutes/{market}/{prefix}.json`，各股保留最近最多 180 根實際 15 分 K。SQLite 保留原有歷史。
- 60 分 K 從台北時間 09:00 起聚合。一般時段需四根 15 分 K，13:00–13:30 需兩根。有缺棒的 60 分區間不輸出。
- 雙層漢堡沿用網站條件。兩個週期各需 13 根完成棒，且最新訊號須同一交易日。最新 15 分收盤價須大於或等於兩個週期的 MA5 和 MA10，四條均線的三棒斜率須各自大於或等於 −0.5%。
- 既有每日發布把分鐘索引及分片納入 Generation、Manifest、Cloud Sync 逐檔雜湊核對和 R2 指標切換。可依序核對 `minute_batch_status.json` 的 `remaining` 和 `missingQuoteMarkets`、分鐘索引的 `count`、分片的 `dataDate`，以及正式發布後的 `publication_report.json` 遠端驗證結果。

既有 DSM 任務命令可沿用。建議在採集與發布任務之間留足執行時間，採集執行期間使用既有 SQLite 鎖。若當天需要續跑，確認日行情已入庫後可用 `sh /volume1/docker/nas-collector/run.sh --cutoff 15:30 minutes-batch`，接著用原發布任務匯出並發布。若原排程使用其他截止時間，沿用該時間。

## DSM 一鍵更新

GitHub 儲存庫為私人。先在 NAS 將一枚僅對 `jacky450710/stock-lens` 有 `Contents: Read` 權限的 fine-grained PAT 存成 `/root/.stock-lens-github-token`，檔案權限設為 `600`。在舊採集或發布工作結束後，於 DSM 任務排程器新增「使用者自訂指令碼」，以 `root` 執行下列指令一次。需要現有 v0.3.6 安裝、Python 3.8 以上以及 Docker Compose。

```sh
set -eu
PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:/var/packages/ContainerManager/target/usr/bin:/var/packages/Python3/target/bin:$PATH"
export PATH
cd /volume1/docker/nas-collector
sh -n run.sh
if [ -f daily-publisher/daily_publish_v036.sh ]; then
  sh -n daily-publisher/daily_publish_v036.sh
fi
docker compose config -q
stage=$(mktemp -d)
trap 'rm -rf "$stage"' 0
python3 - "$stage" <<'PY'
import json, pathlib, re, sys, urllib.request

dest = pathlib.Path(sys.argv[1])
token = pathlib.Path('/root/.stock-lens-github-token').read_text().strip()
base = 'https://api.github.com/repos/jacky450710/stock-lens/'

def get(path, accept='application/vnd.github+json'):
    headers = {'Authorization': 'Bearer ' + token, 'Accept': accept,
               'X-GitHub-Api-Version': '2022-11-28'}
    with urllib.request.urlopen(urllib.request.Request(base + path, headers=headers), timeout=60) as response:
        return response.read()

sha = json.loads(get('git/ref/heads/deploy/pages'))['object']['sha']
if not re.fullmatch(r'[0-9a-f]{40}', sha):
    raise SystemExit('Invalid GitHub commit SHA')
for name in ('install-minute-batch.py', 'minute_batch.py', 'MINUTES-UPDATE.md'):
    (dest / name).write_bytes(get('contents/nas-collector/' + name + '?ref=' + sha,
                                 'application/vnd.github.raw+json'))
print('Downloaded deploy/pages ' + sha, flush=True)
PY
python3 "$stage/install-minute-batch.py" "$PWD"
docker compose build collector
module_sha=$(sha256sum minute_batch.py)
docker compose run --rm --no-deps --entrypoint python collector -c \
  'import hashlib, minute_batch, pathlib, sys; sys.exit(hashlib.sha256(pathlib.Path(minute_batch.__file__).read_bytes()).hexdigest() != sys.argv[1])' "${module_sha%% *}"
sh run.sh minutes-batch --help
sh run.sh daily-publish --help
source_sha=$(sha256sum main.py)
sh run.sh installation-check --expected-source-sha "${source_sha%% *}"
cp "$stage/install-minute-batch.py" "$stage/MINUTES-UPDATE.md" .
echo "INSTALLATION_CHECK_PASS"
```

安裝器會備份 `main.py` 與 `Dockerfile`，更新後沿用本機設定、掛載、原排程和 Cloud Sync。更新任務只驗證程式入口、映像和現有資料庫，正式採集與 R2 發布由原排程執行。若更新失敗，可查看 DSM 任務輸出及 `data/collector.log`，修正後重跑同一指令。

## 漢堡單請求摘要

新 `minutes_latest.json` 包含 `hamburgerSummaryVersion: 1`、`hamburgerSummary[]` 與 `summaryCount`；逐檔列出實際日期、名稱、市場、收盤、15m/60m MA5/MA10 與3棒斜率。未滿期為 `complete:false`、`hamburgerMatched:null`，不冒充不符合。原始分片及雜湊／Generation 發布流程保留。

已安裝分K擴充的NAS，只需更新 `minute_batch.py` 後在原目錄執行 `docker compose build collector`、`sh run.sh export`，再執行原發布流程；無需重收分鐘資料、重建SQLite或新增排程。網站對舊索引自動使用12路併發相容讀取；摘要快速路徑需NAS完成本次匯出及既有遠端發布驗證後才會啟用。
