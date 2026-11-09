# v0.3.6 安全發布補強（不升新版本）

比較基準3a56651518d075a8cedad46a6ebc7274e6924c98，僅nas-collector。原本v0.3.6的168項日誌保留為歷史驗證；目前178項，詳本目錄新日誌。

|項目|命令與結果|
|---|---|
|Python|`/workspace/scratch/nas-v035-venv/bin/python -m unittest discover -s nas-collector/tests`：178/178 PASS|
|Container|`docker run --rm --network none --read-only --memory 384m --cpus 1 --tmpfs /tmp:rw,exec,size=32m,mode=1777 --mount type=bind,source=/workspace/scratch/nas-v036-offline-tests,target=/app/tests,readonly --entrypoint python stock-lens-nas-collector:0.3.6 -m unittest discover -s /app/tests -v`：178/178 PASS，USER1026:100|
|Build|`docker build --secret id=proxy_ca,src=/etc/ssl/certs/ca-certificates.crt -f /workspace/scratch/nas036-ca.Dockerfile -t stock-lens-nas-collector:0.3.6 nas-collector`：PASS|
|Shell|`sh -n nas-collector/run.sh nas-collector/daily-publisher/daily_publish_v036.sh`：PASS|
|Syntax|`python -m py_compile nas-collector/main.py`：PASS|
|Compose|`docker compose -f nas-collector/docker-compose.yml config --quiet`：PASS|
|Diff|`git diff --check`：PASS|
|NAS installed version|NOT_VERIFIED，沒有NAS存取工具；新增--acceptance主機/容器SHA與唯讀SQLite實機檢查|
|R2|NOT_VERIFIED；候選指標、遠端完整Generation及保留策略尚未放行|

Build沿用先前受管環境CA secret，沒有停用TLS，也沒有把環境CA放入交付Dockerfile。測試tmpfs的exec只供合成df腳本測試磁碟足夠／不足兩條路徑；不修改交付Compose。32MiB測試tmpfs原本觸發真實2GiB保護，修正測試環境fixture後兩情境通過，沒有放寬正式磁碟門檻。

映像sha256:41d77b4f41911cdc3b24518f0ecf8a0a82eb8e0d68b1ab86e8405f7d2fcf4d31。main.py SHA256 b1102660d5b57f0c09b67305a7a7ede0f6dde8634a566efcba3a38f34c442195。

沒有變更SQLite schema、run.sh、requirements、Compose掛載／設定或Sites。沒有連NAS／R2、未啟用排程。容量保護是31代/2GiB硬上限加7代指標回退，不聲稱遠端舊資料已被清除，也不冒充無限期免維護；到上限明確停止並保留前版。
