# v0.3.6 驗收紀錄

基準：開發分支 v0.3.5 `6d1d199676fae5b304879a111df66aefd8e1dfcc`；NAS v0.3.4 `7c2aff1e5a3ff46929cc60b9babf5cac77ffab19`。

|驗收|命令／證據|結果|
|---|---|---|
|Python regression|`/workspace/scratch/nas-v035-venv/bin/python -m unittest discover -s nas-collector/tests`|168/168 PASS；python-tests.txt|
|Container regression|`docker run --rm --network none --read-only --memory 384m --cpus 1 --tmpfs /tmp:size=32m,mode=1777 --mount type=bind,source=/workspace/scratch/nas-v036-offline-tests,target=/app/tests,readonly --entrypoint python stock-lens-nas-collector:0.3.6 -m unittest discover -s /app/tests -v`|168/168 PASS；USER 1026:100；docker-tests.txt|
|Universe→backfill→status|上述容器另加 `--tmpfs /app/data:size=32m,uid=1026,gid=100,mode=0750`，執行 `python /app/tests/smoke_universe.py`|PASS；CP950合成資料，docker-smoke.json|
|規模／記憶體|全新隔離測試掛載 `/workspace/scratch/nas-v036-final-scale:/app/data`，相同斷網唯讀384MiB容器執行 `python /app/tests/smoke_scale_v035.py`|PASS；1,955×60=117,300列，23檔Hash全部相符，最大檔1,640,957 bytes，RSS142.7MiB，6.92秒；全部合成資料|
|Docker build|`docker build --secret id=proxy_ca,src=/etc/ssl/certs/ca-certificates.crt -f /workspace/scratch/nas036-ca.Dockerfile -t stock-lens-nas-collector:0.3.6 nas-collector`|PASS；docker-build-ca.txt|
|Python syntax|`python -m py_compile nas-collector/main.py`|PASS|
|Shell syntax|`sh -n nas-collector/run.sh nas-collector/daily-publisher/daily_publish_v036.sh`|PASS|
|Compose|`docker compose -f nas-collector/docker-compose.yml config --quiet`|PASS；原掛載／UID／限制未變|
|Diff|`git diff --check`|PASS|
|實際NAS／R2|未連NAS、未取私人Bucket物件|NOT_VERIFIED；runtime-gaps.json|

Build 使用工作環境既有代理CA，以BuildKit secret供pip驗證TLS。暫存Dockerfile只有pip RUN加入secret及PIP_CERT，沒有停用TLS；交付Dockerfile保留一般pip流程，不含工作環境CA。映像ID：`sha256:8d96db1135ca1a341b149254ff94dce3e3c873d1f82bf5c5067aca0e83098e62`。這是x86_64隔離容器驗證，不是DS920+實機驗收。

映像與交付原碼SHA-256一致：

- main.py：`fe025f27e687a0d91982a2b5285f33203ff8d0bbccc10682efd42f70a6a6b236`
- requirements.txt：`3665f3c1f4f4599990e005a6e193c2a8bf86bd2d0bded98f6bf5095edc4e118f`

不變項目：run.sh、SQLite schema、requirements相對v0.3.5無差異；未修改任何外層Sites／Worker檔案。Docker Compose只升映像tag；Dockerfile只增本版公開主機腳本COPY／權限，未更改NAS掛載。所有資料庫測試僅用臨時合成fixture，未接觸NAS既存歷史。

交易日曆／分鐘K、Universe有限重試及備援、增量40→60、既有40日逐列保留與冪等、429停止、新generation／source cohort、失敗保留前版、主機腳本、Cloud Sync亂序及Reader回退均有回歸。168項是同一測試集在兩環境各跑一次，不相加為336項功能。

原daily_publish.sh無原碼，沒有虛稱已修；版本化平行入口預設preview。TPEx10/23缺主來源公告，沒有把TWSE公告冒充兩市場證據。實際40/60、剩餘日期、11/09逐檔差額及代表股914仍須NAS輸出，未拿合成測試數字代替。
