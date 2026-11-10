"""Historical storage acceptance is explicit; daily publication stays current-only."""
import contextlib,datetime as dt,io,json,unittest
from unittest.mock import patch
from test_nasdata import m,t86
from test_repair_v036 import PublishFixture,NOW,TODAY
AFTER=dt.datetime.fromisoformat('2026-11-10T23:59:00+08:00')

class RetainedAcceptance(PublishFixture):
 def cfg(self):
  m.write(self.out/'calendar.json',m.encoded(self.cal.doc));m.write(self.root/'sectors.json',b'[]')
  return {'database':'data/stock-lens-v03.sqlite3','output_directory':'data','calendar_file':'data/calendar.json','universe_file':'data/universe.json','raw_directory':'data/raw','sectors_file':'sectors.json'}
 def select(self):return m.select_acceptance_generation(self.out,self.store,self.cal,now=AFTER)
 def test_previous_day_acceptance_is_dated_and_not_claimed_as_current(self):
  manifest,quality=self.select();self.assertEqual(manifest['targetTradeDate'],TODAY);self.assertTrue(quality['acceptanceOnly']);self.assertFalse(quality['currentDailyPublishable']);self.assertEqual(quality['currentTradeDate'],'2026-11-10');self.assertEqual(quality['validationBasis'],'REVALIDATED_RETAINED_SOURCE_HASHES')
 def test_daily_validation_still_rejects_previous_day(self):
  with self.assertRaisesRegex(m.Invalid,'TARGET_DATE_NOT_CURRENT'):m.validate_daily_snapshot(self.store,self.cal,self.masters,self.out,self.manifest,self.run,now=AFTER)
 def test_later_failed_preview_cannot_destroy_retained_acceptance(self):
  good=self.manifest['generationId'];m.export(self.store,self.cal,'2026-11-10',[],self.out,self.masters,'failed-next-day');m.write(self.out/'quote_attempts.json',m.encoded({'targetTradeDate':'2026-11-10','markets':{'TWSE':{'error':'FAILED'}}}));m.write(self.out/'run_status.json',m.encoded({'marketCollectionSucceeded':False}));root_before=(self.out/'latest.json').read_bytes()
  manifest,quality=self.select();self.assertEqual(manifest['generationId'],good);self.assertTrue(quality['selectionFailures']);self.assertEqual(root_before,(self.out/'latest.json').read_bytes())
 def test_tampered_old_quote_is_not_accepted_by_rebuilding_hash(self):
  path=self.out/self.manifest['files']['market_latest.json']['path'];doc=m.load(path);doc['stocks'][0]['close']='9999';m.write(path,m.encoded(doc))
  with self.assertRaisesRegex(m.Invalid,'NO_VALID_RETAINED') as caught:self.select()
  self.assertEqual(caught.exception.details['candidates'][0]['errorCode'],'PUBLISH_QUOTE_VALUES_CHANGED')
 def test_archived_master_hash_is_required_not_current_universe(self):
  version=self.manifest['masterStatus']['masterVersion'];m.write(self.out/'master-cache'/version/'universe.json',b'[]')
  with self.assertRaisesRegex(m.Invalid,'NO_VALID_RETAINED') as caught:self.select()
  self.assertEqual(caught.exception.details['candidates'][0]['errorCode'],'ACCEPTANCE_MASTER_HASH_MISMATCH')
 def test_missing_original_raw_evidence_does_not_fetch_or_guess(self):
  (self.store.raw_dir/(self.attempts['TPEx']['rawHash']+'.body')).unlink()
  with patch.object(m.HTTP,'read',side_effect=AssertionError('no network recovery in retained acceptance')):
   with self.assertRaisesRegex(m.Invalid,'NO_VALID_RETAINED'):self.select()
 def test_explicit_acceptance_stages_without_running_collection(self):
  cfg=self.cfg()
  with patch.object(m,'run_job',side_effect=AssertionError('no collection')),contextlib.redirect_stdout(io.StringIO()):result=m.daily_publish(self.root/'config.json',cfg,stage_requested=True,reuse_preview=True,retained_acceptance=True,now=AFTER)
  self.assertTrue(result['acceptanceOnly']);self.assertFalse(result['currentDailyPublishable']);self.assertEqual(result['targetTradeDate'],TODAY);self.assertFalse(result['remoteVerified'])
 def test_reuse_flag_alone_does_not_relax_normal_daily_validation(self):
  cfg=self.cfg();m.write(self.out/'run_status.json',m.encoded(self.run))
  with contextlib.redirect_stdout(io.StringIO()):
   with self.assertRaisesRegex(m.Invalid,'DAILY_PUBLISH_BLOCKED'):m.daily_publish(self.root/'config.json',cfg,reuse_preview=True,now=AFTER)
  self.assertEqual(m.load(self.out/'publication_report.json')['errorCode'],'PUBLISH_TARGET_DATE_NOT_CURRENT')
 def test_retained_mode_requires_explicit_stage_and_reuse(self):
  with self.assertRaisesRegex(m.Invalid,'EXPLICIT_STAGE_REUSE'):m.daily_publish(self.root/'config.json',self.cfg(),retained_acceptance=True,now=AFTER)
 def test_history_counts_describe_selected_files_not_later_sqlite_progress(self):
  raw=t86(TODAY);body=m.encoded(raw);h=m.digest(body);m.write(self.store.raw_dir/(h+'.body'),body);self.store.save_day('TWSE',TODAY,m.institutional(raw,'TWSE',TODAY,self.masters['TWSE']),m.report_url('TWSE',TODAY),h)
  manifest,quality=self.select();self.assertEqual(quality['history']['TWSE']['verifiedReportDays'],0);self.assertEqual(quality['history']['TWSE']['basis'],'RETAINED_GENERATION')
 def test_legacy_manifest_without_master_version_requires_revalidated_same_age_master(self):
  path=self.out/self.manifest['files']['market_latest.json']['path'];doc=m.load(path);doc['masterStatus'].pop('masterVersion');m.write(path,m.encoded(doc))
  manifest,quality=self.select();self.assertEqual(quality['masterEvidenceBasis'],'LEGACY_MASTER_REVALIDATED_AGAINST_ORIGINAL_ISIN_RESPONSE');self.assertTrue(quality['acceptanceOnly'])
 def test_forged_historical_report_count_is_not_accepted(self):
  path=self.out/self.manifest['files']['institutional_latest.json']['path'];index=m.load(path);index['marketIntegrity']['TPEx']['reportsVerified']=60;m.write(path,m.encoded(index))
  with self.assertRaisesRegex(m.Invalid,'NO_VALID_RETAINED') as caught:self.select()
  self.assertEqual(caught.exception.details['candidates'][0]['errorCode'],'ACCEPTANCE_HISTORY_COUNTS_INVALID')
 def test_recomputed_file_hash_cannot_hide_fake_period_totals(self):
  path=self.out/self.manifest['files']['institutional_latest.json']['path'];index=m.load(path);entry=index['shards'][0];shard_path=self.out/entry['path'];shard=m.load(shard_path);shard['stocks'][0]['periods'][0]['total']=999999;m.write(shard_path,m.encoded(shard));entry.update(sha256=m.file_sha256(shard_path),bytes=shard_path.stat().st_size);m.write(path,m.encoded(index))
  with self.assertRaisesRegex(m.Invalid,'NO_VALID_RETAINED') as caught:self.select()
  self.assertEqual(caught.exception.details['candidates'][0]['errorCode'],'ACCEPTANCE_STOCK_PERIODS_INVALID')
 def test_acceptance_still_rejects_future_trading_date_and_selects_valid_older_packet(self):
  good=self.manifest['generationId'];m.export(self.store,self.cal,'2026-11-11',[],self.out,self.masters,'future-packet')
  manifest,quality=self.select();self.assertEqual(manifest['generationId'],good);self.assertIn('PUBLISH_FUTURE_TRADE_DATE',{r['errorCode'] for r in quality['selectionFailures']})
