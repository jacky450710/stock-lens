#!/usr/bin/env python3
"""Install or update the minute extension on the existing v0.3.6 source."""
import ast
import os
import pathlib
import re
import shutil
import sys
import tempfile


MARKER = '# Stock Lens minute batch integration'
REVISION = MARKER + ' v2'


def install(base):
    main = base/'main.py'
    docker = base/'Dockerfile'
    module = base/'minute_batch.py'
    run = base/'run.sh'
    compose = base/'docker-compose.yml'
    ignore = base/'.gitignore'
    news = base/'news_briefing.py'
    calls = base/'earnings_calls.py'
    youtube_files = ('youtube_analysis.py', 'youtube_sources.py', 'youtube_market.py', 'youtube_channels.json')
    source = pathlib.Path(__file__).resolve().with_name(module.name)
    text = main.read_text(encoding='utf-8')

    def replace(old, new, count=1):
        nonlocal text
        if text.count(old) != count:
            raise SystemExit('Existing collector differs at ' + old[:80] + '; no source was changed.')
        text = text.replace(old, new)

    if MARKER not in text:
        replace("    sub.add_parser('export');", "    sub.add_parser('minutes-batch');sub.add_parser('export');")
        replace("            if args.command=='backfill':",
                """            if args.command=='minutes-batch':
                import minute_batch
                result=minute_batch.collect({**cfg,'_minute_raw':str(path('raw_directory'))},store,calendar,through,globals())
                write(path('output_directory')/'minute_batch_status.json',encoded(result));print(json.dumps(result,ensure_ascii=False))
                if result.get('failures') or result.get('remainingReason'):raise Invalid('MINUTE_BATCH_PARTIAL_PROGRESS_RETAINED')
                return
            if args.command=='backfill':""")
        replace("{'backfill','minutes','aggregate','status'}", "{'backfill','minutes','minutes-batch','aggregate','status'}")
        replace("        symbols=cfg.get('minute_symbols',[])", "        jobs.append(['minutes-batch'])\n        symbols=cfg.get('minute_symbols',[])")
        replace("            for interval in [15,30,60]:", "            for interval in [15,30]:")
        replace("    outputs['institutional_latest.json']=index",
                """    outputs['institutional_latest.json']=index
    import minute_batch
    minute_index,minute_paths=minute_batch.export_minutes(store,root,meta,globals())
    outputs['minutes_latest.json']=minute_index;paths.update(minute_paths)""")
        replace("if name not in {'market_latest.json','sectors_latest.json','institutional_latest.json'}:continue",
                "if name not in {'market_latest.json','sectors_latest.json','institutional_latest.json','minutes_latest.json'}:continue")
        replace('len(names)>183', 'len(names)>364', count=4)
        replace(r"r'institutional/(TWSE|TPEx)/[1-9]\d\.json'",
                r"r'(?:institutional|minutes)/(TWSE|TPEx)/[1-9]\d\.json|minutes_latest\.json'", count=4)
        replace("generation=manifest['generationId'];names=set(manifest['files'])",
                "generation=manifest['generationId'];names={n for n in manifest['files'] if n.startswith('institutional/')}|R2_FILES")
        text = MARKER + '\n' + text

    if REVISION not in text:
        replace("minute_batch.collect({**cfg,'_minute_raw':str(path('raw_directory'))},store,calendar,through,globals())",
                "minute_batch.collect(cfg,store,calendar,through,globals(),path('output_directory')/'minute_batch_status.json')")
        replace("if result.get('failures') or result.get('remainingReason'):raise Invalid('MINUTE_BATCH_PARTIAL_PROGRESS_RETAINED')",
                "if result['remaining'] or result['missingQuoteMarkets']:raise Invalid('MINUTE_BATCH_PARTIAL_PROGRESS_RETAINED')")
        replace("        for command in jobs:",
                "        import minute_batch\n        batch_seconds=float(cfg.get('minute_batch_max_seconds',minute_batch.DEFAULT_BATCH_SECONDS))\n        timeouts={'universe':210,'export':300,'minutes-batch':max(120,batch_seconds+30)}\n        for command in jobs:")
        replace("timeout=210 if command[0]=='universe' else 300 if command[0]=='export' else 120",
                "timeout=timeouts.get(command[0],120)")
        replace("        for symbol in symbols:\n            for interval in [15,30]:jobs.append(['minutes','--symbol',symbol,'--interval',str(interval)])",
                "        for symbol in symbols:\n            jobs.append(['minutes','--symbol',symbol,'--interval','30'])")
        replace("            validate_bundle(root,manifest)\n            version=manifest.get('masterStatus'",
                "            import minute_batch\n            manifest['files'].update(minute_batch.retained_minute_files(folder,globals()))\n            validate_bundle(root,manifest)\n            version=manifest.get('masterStatus'")
        replace(MARKER, REVISION)

    # Idempotently add the daily summary to the existing market export/manifest.
    daily_hook = "    outputs['market_latest.json']['dailyTechnicals']=minute_batch.export_daily_technicals(store,meta,globals())"
    if 'minute_batch.export_daily_technicals(' not in text:
        replace("    outputs['institutional_latest.json']=index",
                "    outputs['institutional_latest.json']=index\n    import minute_batch\n" + daily_hook)

    if "sub.add_parser('premarket')" not in text:
        replace("    sub.add_parser('minutes-batch');", "    sub.add_parser('premarket');sub.add_parser('minutes-batch');")
    if "if args.command=='premarket':" not in text:
        replace("    if args.command=='run':",
                "    if args.command=='premarket':\n        import minute_batch\n        result=minute_batch.premarket(cfg,base,globals());print(json.dumps(result,ensure_ascii=False));return result\n    if args.command=='run':")

    if "sub.add_parser('quotes-backfill')" not in text:
        replace("    p=sub.add_parser('aggregate');",
                """    p=sub.add_parser('quotes-backfill')
    p.add_argument('--through')
    p.add_argument('--max-symbols', type=int, default=5000)
    p.add_argument('--retry-incomplete', action='store_true')
    p=sub.add_parser('aggregate');""")
        replace("            if args.command=='minutes-batch':",
                """            if args.command=='quotes-backfill':
                import minute_batch
                result=minute_batch.backfill_daily_quotes(store,calendar,through,masters,path('output_directory'),args,globals())
                print(json.dumps({k:v for k,v in result.items() if k not in {'attempted','missingDates','failures'}},ensure_ascii=False))
                if result['state'] in {'HTTP_429_PAUSED','RATE_LIMIT_WAIT','RESUME_REQUIRED'}:
                    raise Invalid('QUOTES_BACKFILL_'+result['state'])
                return
            if args.command=='minutes-batch':""")
        # Yahoo is technical-history evidence only. Official cohort exports/reconciliation stay official.
        for fields in ('data,raw_hash', 'data,source,raw_hash'):
            query = 'SELECT '+fields+' FROM quotes WHERE market=? AND date=?'
            replace(query, query+" AND (source IS NULL OR source NOT GLOB \\'YAHOO_DAILY_BACKFILL:*\\')")
        replace("SELECT data FROM quotes WHERE market=? AND date=? AND symbol=?",
                "SELECT data FROM quotes WHERE market=? AND date=? AND symbol=? AND (source IS NULL OR source NOT GLOB \\'YAHOO_DAILY_BACKFILL:*\\')")

    # Allow the read-only official TAIFEX quote query used by the premarket fallback.
    if 'def read(self,url,*,json_body=None' not in text:
        replace('    def read(self,url):', '    def read(self,url,*,json_body=None):')
        replace("        started=time.monotonic();request=urllib.request.Request(url,headers={'Accept':'application/json,text/html','User-Agent':'StockLensNAS/0.3 personal research'})",
                """        headers={'Accept':'application/json,text/html','User-Agent':'StockLensNAS/0.3 personal research'}
        if json_body is not None:
            if url!='https://mis.taifex.com.tw/futures/api/getQuoteList':raise Invalid('HTTP_QUERY_POST_NOT_ALLOWED')
            headers['Content-Type']='application/json'
        started=time.monotonic()
        request=urllib.request.Request(url,data=encoded(json_body) if json_body is not None else None,headers=headers)""")

    # Refresh headers on installations that already have the read-only MIS adapter.
    quote_header = "            headers['Content-Type']='application/json'"
    mis_headers = "            headers.update({'Content-Type':'application/json','Origin':'https://mis.taifex.com.tw','Referer':'https://mis.taifex.com.tw/futures/'})"
    if quote_header in text:
        replace(quote_header, mis_headers)

    form_signature = '    def read(self,url,*,json_body=None,form_body=None):'
    if form_signature not in text:
        replace('    def read(self,url,*,json_body=None):', form_signature)
        replace(
            "        started=time.monotonic()\n"
            "        request=urllib.request.Request(url,data=encoded(json_body) if json_body is not None else None,headers=headers)",
            """        data=encoded(json_body) if json_body is not None else None
        if form_body is not None:
            endpoints=('futContractsDateDown','futDataDown','pcRatioDown')
            if data is not None or url not in tuple('https://www.taifex.com.tw/cht/3/'+name for name in endpoints):
                raise Invalid('HTTP_QUERY_POST_NOT_ALLOWED')
            data=urllib.parse.urlencode(form_body).encode('ascii')
            headers.update({'Accept':'text/csv,application/octet-stream',
                            'Content-Type':'application/x-www-form-urlencoded'})
        started=time.monotonic()
        request=urllib.request.Request(url,data=data,headers=headers)""")

    # Extend the existing form adapter on both fresh and previously upgraded collectors.
    if 'tpex_json_endpoints=' not in text:
        replace(
            """            endpoints=('futContractsDateDown','futDataDown','pcRatioDown')
            if data is not None or url not in tuple('https://www.taifex.com.tw/cht/3/'+name for name in endpoints):
                raise Invalid('HTTP_QUERY_POST_NOT_ALLOWED')
            data=urllib.parse.urlencode(form_body).encode('ascii')
            headers.update({'Accept':'text/csv,application/octet-stream',
                            'Content-Type':'application/x-www-form-urlencoded'})""",
            """            csv_endpoints=tuple('https://www.taifex.com.tw/cht/3/'+name for name in ('futContractsDateDown','futDataDown','pcRatioDown'))
            tpex_json_endpoints=('https://www.tpex.org.tw/www/zh-tw/insti/summary',
                                 'https://www.tpex.org.tw/www/zh-tw/margin/balance')
            if data is not None or url not in csv_endpoints+tpex_json_endpoints:
                raise Invalid('HTTP_QUERY_POST_NOT_ALLOWED')
            data=urllib.parse.urlencode(form_body).encode('ascii')
            headers['Content-Type']='application/x-www-form-urlencoded'
            if url in tpex_json_endpoints:
                headers.update({'Accept':'application/json','Origin':'https://www.tpex.org.tw','Referer':url})
            else:
                headers['Accept']='text/csv,application/octet-stream'""")

    tpex_quotes_post = "'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes'"
    if tpex_quotes_post not in text[text.index('tpex_json_endpoints='):text.index('if data is not None or url not in csv_endpoints+tpex_json_endpoints')]:
        replace("'https://www.tpex.org.tw/www/zh-tw/margin/balance')",
                "'https://www.tpex.org.tw/www/zh-tw/margin/balance',\n"
                "                                 " + tpex_quotes_post + ")")

    tpex_index_post = "'https://www.tpex.org.tw/www/zh-tw/indexInfo/miIndex'"
    if tpex_index_post not in text:
        replace(tpex_quotes_post + ")", tpex_quotes_post + ",\n"
                "                                 " + tpex_index_post + ")")

    if 'minute_batch.collect_official_quotes(' not in text:
        replace(
            "                if date!=through:raise Invalid('LATEST_OPENAPI_CANNOT_FETCH_HISTORICAL_QUOTES')",
            "                if date>through:raise Invalid('FUTURE_OR_UNPUBLISHED_TARGET')\n"
            "                if not calendar.is_open(date):raise Invalid('NOT_A_MARKET_SESSION')\n"
            "                import minute_batch")
        replace(
            """                    url='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes' if market=='TPEx' else 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+urllib.parse.urlencode({'date':date.replace('-',''),'type':'ALLBUT0999','response':'json'})
                    try:
                        body,receipt=http.read(url);parser=tpex_quotes if market=='TPEx' else twse_quotes
                        rows,coverage=parser(official_json(body,receipt),masters[market],date);saved=store.save_quotes(market,rows,url,receipt['sha256'],len(masters[market]),float(cfg.get('minimum_quote_coverage',0.8)));results[market]={**coverage,'source':url,'rawHash':receipt['sha256'],'saveResult':saved}
                        if saved=='REJECTED_SMALLER_SNAPSHOT':results[market]['error']='LATEST_SNAPSHOT_REGRESSED_PREVIOUS_SQL_PRESERVED'""",
            """                    try:
                        results[market]=minute_batch.collect_official_quotes(
                            store,market,date,masters[market],http.read,float(cfg.get('minimum_quote_coverage',0.8)),
                            globals(),historical=date<through)""")
        replace(
            "                write(path('output_directory')/'quote_attempts.json',encoded(",
            "                attempts_file='quote_attempts.json' if date==through else f'quote_attempts_{date}.json'\n"
            "                write(path('output_directory')/attempts_file,encoded(")
        replace(
            "                result=backfill(store,calendar,masters,target,http.read,args.max_days,min_coverage=float(cfg.get('institutional_minimum_coverage',0.8)))",
            """                import minute_batch
                started=time.monotonic()
                quote_backfill=minute_batch.backfill_official_quotes(
                    store,calendar,masters,target,http.read,args.max_days,float(cfg.get('minimum_quote_coverage',0.8)),globals())
                result=backfill(store,calendar,masters,target,http.read,args.max_days,
                                deadline_seconds=max(0,100-(time.monotonic()-started)),
                                min_coverage=float(cfg.get('institutional_minimum_coverage',0.8)))
                result['quotes']=quote_backfill
                result['errors'].extend({**error,'kind':'quotes'} for error in quote_backfill['errors'])""")
        replace(
            """            expected_url='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes' if market=='TPEx' else 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?'+urllib.parse.urlencode({'date':expected.replace('-',''),'type':'ALLBUT0999','response':'json'})
            if url!=expected_url or not isinstance(h,str) or not re.fullmatch('[a-f0-9]{64}',h):raise Invalid('PUBLISH_QUOTE_PROVENANCE')""",
            """            import minute_batch
            if url not in minute_batch.official_quote_sources(market,expected) or not isinstance(h,str) or not re.fullmatch('[a-f0-9]{64}',h):raise Invalid('PUBLISH_QUOTE_PROVENANCE')""")
        replace(
            "            parsed,coverage=(tpex_quotes if market=='TPEx' else twse_quotes)(official_json(body,{}),masters[market],expected);",
            "            parsed,coverage=minute_batch.official_quote_rows(official_json(body,{}),market,expected,url,masters[market],globals());")

    old_daily_call = 'minute_batch.export_daily_technicals(store,meta,globals())'
    if old_daily_call in text:
        replace(old_daily_call, 'minute_batch.export_daily_technicals(store,meta,globals(),market_dates)')

    if "sub.add_parser('fundamentals')" not in text:
        replace("    sub.add_parser('premarket');", "    sub.add_parser('fundamentals');sub.add_parser('premarket');")
        replace("        try:\n            if args.command=='backup':",
                """        try:
            if args.command=='fundamentals':
                import minute_batch
                now=dt.datetime.now(TZ)
                result=minute_batch.collect_fundamentals(store.db,now)
                report=minute_batch.export_fundamentals(store.db,path('output_directory'),now,globals())
                print(json.dumps({**result,'generationId':report['generationId'] if report else None},ensure_ascii=False))
                if report is None:raise Invalid('FUNDAMENTALS_NOT_AVAILABLE')
                return
            if args.command=='backup':""")
        replace("            elif args.command=='export':",
                """            elif args.command=='export':
                import minute_batch
                try:
                    minute_batch.export_fundamentals(store.db,path('output_directory'),dt.datetime.now(TZ),globals())
                except (ValueError,OSError,sqlite3.Error) as e:
                    print(json.dumps({'fundamentalsExportError':str(e)},ensure_ascii=False),file=sys.stderr)""")

    if 'minute_batch.collect_monthly_revenue(' not in text:
        replace('                result=minute_batch.collect_fundamentals(store.db,now)',
                "                result=minute_batch.collect_fundamentals(store.db,now)\n"
                "                result['monthlyRevenue']=minute_batch.collect_monthly_revenue(store.db,now)")

    if 'minute_batch.collect_company_profiles(' not in text:
        replace("                result['monthlyRevenue']=minute_batch.collect_monthly_revenue(store.db,now)",
                "                result['monthlyRevenue']=minute_batch.collect_monthly_revenue(store.db,now)\n"
                "                result['companyProfiles']=minute_batch.collect_company_profiles(store.db,now)")

    if 'minute_batch.collect_cash_flows(' not in text:
        replace("                result['companyProfiles']=minute_batch.collect_company_profiles(store.db,now)",
                "                result['companyProfiles']=minute_batch.collect_company_profiles(store.db,now)\n"
                "                result['cashFlows']=minute_batch.collect_cash_flows(store.db,now)")

    if 'minute_batch.export_daily_prices(' not in text:
        replace("def tpex_quotes(raw, master, expected, allow_empty_open=True):",
                "def tpex_quotes(raw, master, expected, allow_empty_open=True, allow_etfs=False):")
        replace(r"not re.fullmatch(r'[1-9]\d{3}',symbol) else 'NOT_IN_VERIFIED_TPEX_MASTER'",
                r"not re.fullmatch(r'00\d{2,4}[A-Z]?' if allow_etfs else r'[1-9]\d{3}',symbol) else 'NOT_IN_VERIFIED_TPEX_MASTER'")
        replace("def twse_quotes(raw,master,expected):", "def twse_quotes(raw,master,expected,allow_etfs=False):")
        replace("return tpex_quotes(converted,master,expected,allow_empty_open=False)",
                "return tpex_quotes(converted,master,expected,allow_empty_open=False,allow_etfs=allow_etfs)")
        replace("    minute_index,minute_paths=minute_batch.export_minutes(store,root,meta,globals())",
                "    etfs,daily_paths=minute_batch.export_daily_prices(store,root,meta,globals(),market_dates,masters,outputs['market_latest.json']['dailyTechnicals'])\n"
                "    outputs['etfs_latest.json']=etfs;paths.update(daily_paths)\n"
                "    minute_index,minute_paths=minute_batch.export_minutes(store,root,meta,globals())")
        replace("'institutional_latest.json','minutes_latest.json'}:continue",
                "'institutional_latest.json','minutes_latest.json','etfs_latest.json'}:continue")
        replace("len(names)>364", "len(names)>550", count=4)
        replace(r"r'(?:institutional|minutes)/(TWSE|TPEx)/[1-9]\d\.json|minutes_latest\.json'",
                r"r'(?:institutional|minutes)/(TWSE|TPEx)/[1-9]\d\.json|daily/(TWSE|TPEx)/(?:00|[1-9]\d)\.json|(?:minutes_latest|etfs_latest)\.json'", count=4)
        replace("    p.add_argument('--retry-incomplete', action='store_true')",
                "    p.add_argument('--retry-incomplete', action='store_true')\n"
                "    p.add_argument('--etfs', choices=['popular','all'])")

    if 'minute_batch.export_market_chips(' not in text:
        replace("    outputs['etfs_latest.json']=etfs;paths.update(daily_paths)",
                "    outputs['etfs_latest.json']=etfs;paths.update(daily_paths)\n"
                "    outputs['market_chips_latest.json']=minute_batch.export_market_chips(store,root,meta,dates,globals())")
        replace("'minutes_latest.json','etfs_latest.json'}:continue",
                "'minutes_latest.json','etfs_latest.json','market_chips_latest.json'}:continue")
        replace('(?:minutes_latest|etfs_latest)', '(?:minutes_latest|etfs_latest|market_chips_latest)', count=4)

    old_chips = 'minute_batch.export_market_chips(store,root,meta,dates,globals())'
    if old_chips in text:
        replace(old_chips, 'minute_batch.export_market_chips(store,root,meta,dates,globals(),market_dates)')

    if 'minute_batch.export_stock_margin_estimates(' not in text:
        replace("    outputs['market_chips_latest.json']=minute_batch.export_market_chips(store,root,meta,dates,globals(),market_dates)\n", '')
        replace("    index,paths=write_stock_history(root,meta,dates,masters,audits,quotes,market_dates)",
                "    import minute_batch\n"
                "    outputs['market_chips_latest.json']=minute_batch.export_market_chips(store,root,meta,dates,globals(),market_dates,masters)\n"
                "    margin_estimates=minute_batch.export_stock_margin_estimates(store.db,market_dates)\n"
                "    index,paths=write_stock_history(root,meta,dates,masters,audits,quotes,market_dates,margin_estimates)")
        replace('def write_stock_history(root,meta,dates,masters,audits,quotes,market_dates=None):',
                'def write_stock_history(root,meta,dates,masters,audits,quotes,market_dates=None,margin_estimates=None):')
        replace("                    if not first:f.write(b',')",
                "                    margin=(margin_estimates or {}).get((market,symbol))\n"
                "                    if margin is not None:item['marginEstimate']=margin\n"
                "                    if not first:f.write(b',')")

    # T86 correction detection runs before the institutional shards are built:
    # a verified official correction lands in the ledger first, so the new
    # generation is built from corrected values and the audit (which overlays
    # the correction origin) passes. An incomplete check stops the export
    # instead of silently publishing unchecked values.
    if 'minute_batch.detect_twse_t86_corrections(' not in text:
        replace("    index,paths=write_stock_history(root,meta,dates,masters,audits,quotes,market_dates,margin_estimates)",
                "    import minute_batch\n"
                "    target=meta.get('targetTradeDate')\n"
                "    if not target:raise Invalid('T86_CORRECTION_CHECK_INCOMPLETE:missing targetTradeDate')\n"
                "    try:\n"
                "        minute_batch.detect_twse_t86_corrections(store.db,target)\n"
                "    except ValueError as error:\n"
                "        raise Invalid('T86_CORRECTION_CHECK_INCOMPLETE:'+str(error))\n"
                "    index,paths=write_stock_history(root,meta,dates,masters,audits,quotes,market_dates,margin_estimates)")

    if 'minute_batch.audit_institutional_export(' not in text:
        replace('    for n in [3,5,10,20,30,60]:', '    for n in [1,3,5,10,20,30,60]:')
        replace('    for name,path in paths.items():\n        manifest[',
                '    minute_batch.include_export_fundamentals(root,meta,paths,globals())\n'
                '    for name,path in paths.items():\n        manifest[')
        replace("    write(root/'latest.json',encoded(manifest))\n    return manifest",
                "    manifest['institutionalAudit']=minute_batch.audit_institutional_export(store.db,root,index,masters)\n"
                "    write(root/'latest.json',encoded(manifest))\n    return manifest")
        replace('len(names)>550', 'len(names)>750', count=4)
        replace(r'(?:institutional|minutes)/(TWSE|TPEx)/[1-9]\d\.json|daily/(TWSE|TPEx)/(?:00|[1-9]\d)\.json|(?:minutes_latest|etfs_latest|market_chips_latest)\.json',
                r'(?:institutional|minutes|fundamentals)/(TWSE|TPEx)/[1-9]\d\.json|daily/(TWSE|TPEx)/(?:00|[1-9]\d)\.json|(?:minutes_latest|etfs_latest|market_chips_latest|fundamentals_summary)\.json', count=4)

    if "sub.add_parser('news-briefing')" not in text:
        replace("sub.add_parser('premarket');", "sub.add_parser('news-briefing');sub.add_parser('premarket');")
        replace("    if args.command=='premarket':",
                "    if args.command=='news-briefing':\n"
                "        import news_briefing\n"
                "        result=news_briefing.collect(cfg,base,globals());print(json.dumps(result,ensure_ascii=False));return result\n"
                "    if args.command=='premarket':")

    if "sub.add_parser('earnings-calls')" not in text:
        replace("sub.add_parser('news-briefing');", "sub.add_parser('earnings-calls');sub.add_parser('news-briefing');")
        replace("    if args.command=='news-briefing':",
                "    if args.command=='earnings-calls':\n"
                "        import earnings_calls\n"
                "        result=earnings_calls.collect(cfg,base,globals());print(json.dumps(result,ensure_ascii=False));return result\n"
                "    if args.command=='news-briefing':")

    if "sub.add_parser('youtube-analysis')" not in text:
        replace("sub.add_parser('earnings-calls');",
                "youtube=sub.add_parser('youtube-analysis');"
                "youtube.add_argument('--slot',choices=['1700','1900','2300'],required=True);"
                "youtube.add_argument('--date');sub.add_parser('earnings-calls');")
        replace("    if args.command=='earnings-calls':",
                "    if args.command=='youtube-analysis':\n"
                "        import youtube_analysis\n"
                "        result=youtube_analysis.collect(cfg,base,globals(),args.slot,args.date);"
                "print(json.dumps(result,ensure_ascii=False))\n"
                "        if result['state']=='skipped':raise SystemExit(86)\n"
                "        return result\n"
                "    if args.command=='earnings-calls':")

    compose_text = compose.read_text(encoding='utf-8')
    start = compose_text.index('  collector:\n')
    next_service = re.search(r'^  [\w-]+:\s*$', compose_text[start+len('  collector:\n'):], re.M)
    end = start+len('  collector:\n')+next_service.start() if next_service else len(compose_text)
    service = compose_text[start:end]
    def compose_line(pattern, line, anchor=None):
        nonlocal service
        service, count = re.subn(pattern, lambda _: line, service, flags=re.M)
        if count == 0 and anchor and service.count(anchor) == 1:
            service = service.replace(anchor, anchor+'\n'+line)
        elif count != 1:
            raise SystemExit('Collector Compose anchor differs; no source was changed.')
    compose_line(r'^      GEMINI_API_KEY:.*$', '      GEMINI_API_KEY: ${GEMINI_API_KEY:-}', '    environment:')
    for key in ('YOUTUBE_DATA_API_KEY', 'OPENAI_API_KEY', 'YOUTUBE_OPENAI_EXTRACT_MODEL',
                'YOUTUBE_OPENAI_SUMMARY_MODEL'):
        compose_line(r'^      '+key+r':.*$', '      '+key+': ${'+key+':-}', '    environment:')
    compose_line(r'^      SQLITE_TMPDIR:.*$', '      SQLITE_TMPDIR: /tmp', '    environment:')
    compose_line(r'^      - /tmp:size=.*$', '      - /tmp:size=512m,mode=1777')
    compose_line(r'^    mem_limit:.*$', '    mem_limit: 1024m')
    compose_text = compose_text[:start] + service + compose_text[end:]
    ignore_text = ignore.read_text(encoding='utf-8') if ignore.exists() else ''
    if not any(line.strip() in ('/.env', '.env') for line in ignore_text.splitlines()):
        ignore_text = (ignore_text.rstrip()+'\n' if ignore_text else '') + '.env\n'

    docker_text = docker.read_text(encoding='utf-8')
    if 'COPY minute_batch.py /app/minute_batch.py' not in docker_text:
        needle = 'COPY main.py /app/main.py'
        if docker_text.count(needle) != 1:
            raise SystemExit('Dockerfile COPY main.py anchor missing; no source was changed.')
        docker_text = docker_text.replace(needle, needle + '\nCOPY minute_batch.py /app/minute_batch.py')

    if 'COPY news_briefing.py /app/news_briefing.py' not in docker_text:
        docker_text = docker_text.replace('COPY minute_batch.py /app/minute_batch.py',
                                          'COPY minute_batch.py /app/minute_batch.py\nCOPY news_briefing.py /app/news_briefing.py')

    if 'COPY earnings_calls.py /app/earnings_calls.py' not in docker_text:
        anchor = 'COPY news_briefing.py /app/news_briefing.py'
        docker_text = docker_text.replace(anchor, anchor + '\nCOPY earnings_calls.py /app/earnings_calls.py')

    if 'COPY youtube_analysis.py /app/youtube_analysis.py' not in docker_text:
        anchor = 'COPY earnings_calls.py /app/earnings_calls.py'
        if docker_text.count(anchor) != 1:
            raise SystemExit('Dockerfile YouTube anchor missing; no source was changed.')
        install_youtube = ('RUN python3 -m pip install --no-cache-dir yt-dlp==2026.12.6 yt-dlp-ejs==0.9.0'
                           ' && if getconf GNU_LIBC_VERSION >/dev/null 2>&1; then '
                           'python3 -m pip install --no-cache-dir deno==2.9.9; fi')
        docker_text = docker_text.replace(anchor, anchor + '\n' + install_youtube + '\n'
                                          + '\n'.join(f'COPY {name} /app/{name}' for name in youtube_files))

    run_text = run.read_text(encoding='utf-8')
    if '--premarket-handoff' not in run_text:
        command = 'exec docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1'
        if run_text.count(command) != 1:
            raise SystemExit('run.sh entry differs; no source was changed.')
        run_text = run_text.replace(command,
            'if [ "${1:-}" = premarket ]; then\n'
            '  docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1\n'
            '  python3 minute_batch.py --premarket-handoff config.json >> data/collector.log 2>&1\n'
            '  exit 0\nfi\n' + command)

    if '--fundamentals-handoff' not in run_text:
        command = 'exec docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1'
        if run_text.count(command) != 1:
            raise SystemExit('run.sh entry differs; no source was changed.')
        run_text = run_text.replace(command,
            'case "${1:-}" in\n'
            '  fundamentals|export|run)\n'
            '    docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1\n'
            '    for arg in "$@"; do [ "$arg" != --local-only-export ] || exit 0; done\n'
            '    python3 minute_batch.py --fundamentals-handoff config.json >> data/collector.log 2>&1\n'
            '    exit 0 ;;\nesac\n' + command)

    if '--market-chips-handoff' not in run_text and '--export-handoff' not in run_text:
        handoff = '    python3 minute_batch.py --fundamentals-handoff config.json >> data/collector.log 2>&1'
        if run_text.count(handoff) != 1:
            raise SystemExit('run.sh handoff entry differs; no source was changed.')
        run_text = run_text.replace(handoff,
            '    case "$1" in export|run) python3 minute_batch.py --market-chips-handoff config.json >> data/collector.log 2>&1 ;; esac\n' + handoff)

    if '--export-handoff' not in run_text:
        old = ('    case "$1" in export|run) python3 minute_batch.py --market-chips-handoff config.json >> data/collector.log 2>&1 ;; esac\n'
               '    python3 minute_batch.py --fundamentals-handoff config.json >> data/collector.log 2>&1')
        if run_text.count(old) != 1:
            raise SystemExit('run.sh export handoff entry differs; no source was changed.')
        run_text = run_text.replace(old,
            '    case "$1" in\n'
            '      export|run) python3 minute_batch.py --export-handoff config.json 2>> data/collector.log ;;\n'
            '      fundamentals) python3 minute_batch.py --fundamentals-handoff config.json >> data/collector.log 2>&1 ;;\n'
            '    esac')

    if 'news_briefing.py --handoff' not in run_text:
        command = 'exec docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1'
        if run_text.count(command) != 1:
            raise SystemExit('run.sh news entry differs; no source was changed.')
        run_text = run_text.replace(command,
            'if [ "${1:-}" = news-briefing ]; then\n'
            '  docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1\n'
            '  for arg in "$@"; do case "$arg" in -h|--help) exit 0 ;; esac; done\n'
            '  python3 news_briefing.py --handoff config.json >> data/collector.log 2>&1\n'
            '  exit 0\nfi\n' + command)
        core_export = '      export|run) python3 minute_batch.py --export-handoff config.json 2>> data/collector.log ;;'
        if run_text.count(core_export) != 1:
            raise SystemExit('run.sh export handoff differs; no source was changed.')
        run_text = run_text.replace(core_export, core_export[:-3]+' && '
            'python3 news_briefing.py --handoff-if-ready config.json >> data/collector.log 2>&1 ;;')

    if 'earnings_calls.py --handoff config.json' not in run_text:
        anchor = 'if [ "${1:-}" = news-briefing ]; then'
        if run_text.count(anchor) != 1:
            raise SystemExit('run.sh earnings call entry differs; no source was changed.')
        run_text = run_text.replace(anchor,
            'if [ "${1:-}" = earnings-calls ]; then\n'
            '  docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1\n'
            '  for arg in "$@"; do case "$arg" in -h|--help) exit 0 ;; esac; done\n'
            '  python3 earnings_calls.py --handoff config.json >> data/collector.log 2>&1\n'
            '  exit 0\nfi\n' + anchor)

    if 'youtube_analysis.py --handoff' not in run_text:
        anchor = 'if [ "${1:-}" = earnings-calls ]; then'
        if run_text.count(anchor) != 1:
            raise SystemExit('run.sh YouTube analysis entry differs; no source was changed.')
        run_text = run_text.replace(anchor,
            'if [ "${1:-}" = youtube-analysis ]; then\n'
            '  status=0\n'
            '  docker compose run --rm --no-deps collector "$@" >> data/collector.log 2>&1 || status=$?\n'
            '  [ "$status" -ne 86 ] || exit 0\n'
            '  [ "$status" -eq 0 ] || exit "$status"\n'
            '  for arg in "$@"; do case "$arg" in -h|--help) exit 0 ;; esac; done\n'
            '  shift\n'
            '  exec python3 youtube_analysis.py --handoff config.json "$@" >> data/collector.log 2>&1\n'
            'fi\n' + anchor)

    youtube_updates = []
    for name in youtube_files:
        updated = source.with_name(name).read_text(encoding='utf-8')
        if name.endswith('.py'):
            ast.parse(updated, filename=name)
        else:
            import json
            json.loads(updated)
        youtube_updates.append((base/name, updated))
    calls_text = source.with_name(calls.name).read_text(encoding='utf-8')
    ast.parse(calls_text, filename=str(calls))
    news_text = pathlib.Path(__file__).resolve().with_name(news.name).read_text(encoding='utf-8')
    ast.parse(news_text, filename=str(news))
    module_text = source.read_text(encoding='utf-8')
    ast.parse(text, filename=str(main))
    ast.parse(module_text, filename=str(module))
    for path in (main, docker, run, compose):
        backup = path.with_name(path.name + '.before-minute-batch')
        if not backup.exists():
            shutil.copy2(path, backup)
    for path, updated in (*youtube_updates, (module, module_text), (news, news_text), (calls, calls_text), (ignore, ignore_text), (compose, compose_text),
                          (docker, docker_text), (run, run_text), (main, text)):
        if path.is_file() and path.read_text(encoding='utf-8') == updated:
            continue
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=base, delete=False) as temp:
            staged = pathlib.Path(temp.name)
            try:
                temp.write(updated)
                temp.close()
                if path.is_file():
                    shutil.copymode(path, staged)
                else:
                    staged.chmod(0o644)
                os.replace(staged, path)
            finally:
                if staged.exists():
                    staged.unlink()
    print('Minute, premarket, fundamentals, cash flows, TAIFEX market chips and news briefing integration ready. Rebuild the collector image.')


if __name__ == '__main__':
    install(pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/volume1/docker/nas-collector'))
