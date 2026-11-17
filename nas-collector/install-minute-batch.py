#!/usr/bin/env python3
"""Apply minute extension in-place to the installed v0.3.6 source, preserving local fixes."""
import ast
import pathlib
import shutil
import sys

base = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/volume1/docker/nas-collector')
main = base/'main.py'
text = main.read_text()
marker = '# Stock Lens minute batch integration'
if marker in text:
    print('Minute integration already installed; replace minute_batch.py only if updating.')
    if pathlib.Path(__file__).resolve().parent != base.resolve():
        shutil.copy2(pathlib.Path(__file__).with_name('minute_batch.py'), base/'minute_batch.py')
    raise SystemExit(0)

def replace(old, new):
    global text
    if old not in text:
        raise SystemExit('Existing collector differs at '+old[:80]+'; no source was changed.')
    text = text.replace(old, new)

replace("    sub.add_parser('export');", "    sub.add_parser('minutes-batch');sub.add_parser('export');")
replace("            if args.command=='backfill':", "            if args.command=='minutes-batch':\n                import minute_batch\n                result=minute_batch.collect({**cfg,'_minute_raw':str(path('raw_directory'))},store,calendar,through,globals())\n                write(path('output_directory')/'minute_batch_status.json',encoded(result));print(json.dumps(result,ensure_ascii=False))\n                if result.get('failures') or result.get('remainingReason'):raise Invalid('MINUTE_BATCH_PARTIAL_PROGRESS_RETAINED')\n                return\n            if args.command=='backfill':")
replace("{'backfill','minutes','aggregate','status'}", "{'backfill','minutes','minutes-batch','aggregate','status'}")
replace("        symbols=cfg.get('minute_symbols',[])", "        jobs.append(['minutes-batch'])\n        symbols=cfg.get('minute_symbols',[])")
# Existing explicitly configured symbols still collect15/30 and derive60 from15.
replace("            for interval in [15,30,60]:", "            for interval in [15,30]:")
replace("    outputs['institutional_latest.json']=index", "    outputs['institutional_latest.json']=index\n    import minute_batch\n    minute_index,minute_paths=minute_batch.export_minutes(store,root,meta,globals())\n    outputs['minutes_latest.json']=minute_index;paths.update(minute_paths)")
replace("if name not in {'market_latest.json','sectors_latest.json','institutional_latest.json'}:continue", "if name not in {'market_latest.json','sectors_latest.json','institutional_latest.json','minutes_latest.json'}:continue")
# Preserve required market/history documents, allow only the additional known minute paths.
replace('len(names)>183', 'len(names)>364')
replace("r'institutional/(TWSE|TPEx)/[1-9]\\d\\.json'", "r'(?:institutional|minutes)/(TWSE|TPEx)/[1-9]\\d\\.json|minutes_latest\\.json'")
replace("generation=manifest['generationId'];names=set(manifest['files'])", "generation=manifest['generationId'];names={n for n in manifest['files'] if n.startswith('institutional/')}|R2_FILES")
text = marker+'\n'+text
ast.parse(text)
docker = base/'Dockerfile'
docker_text = docker.read_text()
if 'COPY minute_batch.py /app/minute_batch.py' not in docker_text:
    needle='COPY main.py /app/main.py'
    if needle not in docker_text:
        raise SystemExit('Dockerfile COPY main.py anchor missing; no source was changed.')
    docker_text=docker_text.replace(needle,needle+'\nCOPY minute_batch.py /app/minute_batch.py')
for path in (main, docker):
    backup=path.with_name(path.name+'.before-minute-batch')
    if not backup.exists():
        shutil.copy2(path, backup)
if pathlib.Path(__file__).resolve().parent != base.resolve():
    shutil.copy2(pathlib.Path(__file__).with_name('minute_batch.py'), base/'minute_batch.py')
main.write_text(text)
docker.write_text(docker_text)
print('Existing main.py + Dockerfile updated. SQLite, config, schedule and Cloud Sync unchanged. Rebuild existing collector image.')
