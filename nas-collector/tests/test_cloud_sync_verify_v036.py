"""GET-only synthetic remote verification. Not real NAS / private R2 evidence."""
import contextlib,io,json,pathlib,unittest
from unittest.mock import patch
from test_nasdata import m
from test_repair_v036 import PublishFixture,NOW,TODAY
from test_r2_v035 import FakeS3,StorageError
OLD_POINTER=m.encoded({'schemaVersion':'nas-cloud-sync-v1','namespace':'nas-v036','releases':[{'generationId':'20000101T000000000000'}]})

class RemoteVerification(PublishFixture):
 def setUp(self):
  super().setUp();self.staged=m.stage_cloud_release(self.out,self.manifest,self.quality());self.stage=self.out/'publish-staging'/self.manifest['generationId'];self.remote=FakeS3();self.remote.objects=self.cloud(self.staged);self.remote.objects.pop('nas-v036/latest.json');self.remote.objects['nas-v036/latest.json']=OLD_POINTER
  self.cfg={'r2_verify':{'ACCOUNT_ID':'a'*32,'ACCESS_KEY':'SYNTHETIC_READ_ONLY_ACCESS','SECRET_KEY':'SYNTHETIC_READ_ONLY_SECRET','BUCKET_NAME':'stock-lens-private'}};m.write(self.out/'publication_report.json',m.encoded(self.quality()))
 def verify(self,phase,**kwargs):return m.verify_cloud_release(self.out,self.cfg,phase,client=self.remote,attempts=1,**kwargs)
 def test_objects_then_pointer_exact_hash_all_files_get_only(self):
  result=self.verify('objects');self.assertFalse(result['remoteVerified']);self.assertEqual(result['state'],'REMOTE_OBJECTS_VERIFIED_POINTER_NOT_COMMITTED');self.assertEqual(self.remote.objects['nas-v036/latest.json'],OLD_POINTER)
  self.remote.objects['nas-v036/latest.json']=(self.stage/'nas-v036/latest.json').read_bytes()  # Simulated existing Cloud Sync.
  result=self.verify('pointer');self.assertTrue(result['remoteVerified']);self.assertEqual(result['objectsVerified'],len(self.manifest['files'])+2);self.assertTrue(m.load(self.out/'publication_report.json')['remoteVerified']);self.assertTrue(all(kind=='get' for kind,key in self.remote.calls))
 def test_missing_objects_do_not_promote_pointer_or_create_receipt(self):
  key=next(k for k in self.remote.objects if '/generations/' in k);self.remote.objects.pop(key)
  with self.assertRaisesRegex(m.Invalid,'NOT_SYNCED_YET'):self.verify('objects')
  self.assertFalse((self.stage/'pointer.sha256').exists());self.assertFalse((self.stage/'remote-objects-receipt.json').exists());self.assertEqual(self.remote.objects['nas-v036/latest.json'],OLD_POINTER);self.assertFalse(m.load(self.out/'remote_verification.json')['remoteVerified'])
 def test_cloud_sync_out_of_order_has_bounded_wait_and_then_verifies(self):
  key=next(k for k in self.remote.objects if '/generations/' in k);body=self.remote.objects.pop(key);wait=[]
  def sync_arrives(seconds):wait.append(seconds);self.remote.objects[key]=body
  result=m.verify_cloud_release(self.out,self.cfg,'objects',client=self.remote,attempts=2,sleep=sync_arrives);self.assertEqual(wait,[30]);self.assertEqual(result['attempt'],2);self.assertFalse(result['remoteVerified'])
 def test_corrupt_remote_never_promotes_pointer(self):
  key=next(k for k in self.remote.objects if '/generations/' in k);self.remote.objects[key]=b'X'+self.remote.objects[key][1:]
  with self.assertRaisesRegex(m.Invalid,'HASH_MISMATCH'):self.verify('objects')
  self.assertFalse((self.stage/'pointer.sha256').exists());self.assertEqual(self.remote.objects['nas-v036/latest.json'],OLD_POINTER)
 def test_permission_error_is_sanitized_and_not_retried(self):
  with patch.object(self.remote,'get_object',side_effect=StorageError('AccessDenied')) as calls:
   with self.assertRaisesRegex(m.Invalid,'AccessDenied'):self.verify('objects')
  self.assertEqual(calls.call_count,1);report=(self.out/'remote_verification.json').read_text();self.assertNotIn('PRIVATE_TEST_SECRET',report);self.assertNotIn('SYNTHETIC_READ_ONLY_SECRET',report)
 def test_pointer_cannot_be_confirmed_without_object_receipt(self):
  with self.assertRaisesRegex(m.Invalid,'RECEIPT_REQUIRED'):self.verify('pointer')
  self.assertFalse(m.load(self.out/'publication_report.json')['remoteVerified'])
 def test_bad_pointer_or_later_corruption_is_not_false_rollback(self):
  self.verify('objects');self.remote.objects['nas-v036/latest.json']=b'OTHER_CATALOG'
  with self.assertRaisesRegex(m.Invalid,'HASH_MISMATCH'):self.verify('pointer')
  report=m.load(self.out/'remote_verification.json');self.assertEqual(report['state'],'REMOTE_POINTER_NOT_CONFIRMED');self.assertFalse(report['remoteVerified']);self.assertFalse(m.load(self.out/'publication_report.json')['remoteVerified'])
 def test_missing_read_config_stops_before_sdk_or_handoff(self):
  with patch.object(m,'make_r2_client',side_effect=AssertionError('no SDK call without read configuration')):
   with self.assertRaisesRegex(m.Invalid,'CONFIG_REQUIRED'):m.verify_cloud_release(self.out,{},'preflight')
  self.assertEqual(self.remote.calls,[])
 def test_wrong_bucket_cannot_be_read(self):
  self.cfg['r2_verify']['BUCKET_NAME']='some-other-private-bucket'
  with self.assertRaisesRegex(m.Invalid,'STOCK_LENS_PRIVATE'):self.verify('objects')
  self.assertEqual(self.remote.calls,[])
 def test_publish_acceptance_reuses_verified_preview_without_recollection(self):
  cfg={'database':'data/stock-lens-v03.sqlite3','output_directory':'data','calendar_file':'data/calendar.json','universe_file':'data/universe.json','raw_directory':'data/raw','sectors_file':'sectors.json'}
  m.write(self.out/'run_status.json',m.encoded(self.run));m.write(self.out/'calendar.json',m.encoded(self.cal.doc));m.write(self.root/'sectors.json',b'[]')
  with patch.object(m,'run_job',side_effect=AssertionError('must not repeat collection/backfill')),contextlib.redirect_stdout(io.StringIO()):result=m.daily_publish(self.root/'config.json',cfg,reuse_preview=True,now=NOW)
  self.assertTrue(result['dailyMarketPublishable']);self.assertFalse(result['remoteVerified'])
 def test_changed_local_publication_cannot_leave_remote_verified_true_on_failure(self):
  self.verify('objects');self.remote.objects['nas-v036/latest.json']=(self.stage/'nas-v036/latest.json').read_bytes();m.write(self.out/'publication_report.json',m.encoded({'generationId':'DIFFERENT_LOCAL_RUN','remoteVerified':False}))
  with self.assertRaisesRegex(m.Invalid,'PUBLICATION_GENERATION_MISMATCH'):self.verify('pointer')
  self.assertFalse(m.load(self.out/'remote_verification.json')['remoteVerified']);self.assertFalse(m.load(self.out/'publication_report.json')['remoteVerified'])
 def test_reuse_staging_does_not_recollect_or_charge_budget_again(self):
  budget=(self.out/'publication_budget.json').read_bytes();stage=m.stage_cloud_release(self.out,self.manifest,self.quality(),reuse_existing=True);self.assertIn('REUSED',stage['state']);self.assertEqual(budget,(self.out/'publication_budget.json').read_bytes())
 def test_newer_remote_generation_blocks_local_pointer_promotion(self):
  newer=m.encoded({'schemaVersion':'nas-cloud-sync-v1','namespace':'nas-v036','releases':[{'generationId':'20990101T000000000000'}]});self.remote.objects['nas-v036/latest.json']=newer
  with self.assertRaisesRegex(m.Invalid,'NEWER_RELEASE'):self.verify('objects')
  self.assertFalse((self.stage/'pointer.sha256').exists());self.assertEqual(self.remote.objects['nas-v036/latest.json'],newer)
 def test_real_boto3_request_contract_stubber_only_get_requests(self):
  from botocore.stub import Stubber
  client=m.make_r2_client(self.cfg['r2_verify']);catalog=m.load(self.stage/'nas-v036/latest.json');descriptor=catalog['releases'][0];keys=[descriptor['path']]+['nas-v036/'+info['path'] for name,info in sorted(self.manifest['files'].items())]+['nas-v036/latest.json']
  with Stubber(client) as stub:
   for key in keys:
    data=self.remote.objects[key];stub.add_response('get_object',{'Body':io.BytesIO(data),'ContentLength':len(data)},{'Bucket':'stock-lens-private','Key':key})
   result=m.verify_cloud_release(self.out,self.cfg,'objects',client=client,attempts=1);self.assertTrue(result['remoteObjectsVerified']);self.assertFalse(result['remoteVerified']);stub.assert_no_pending_responses()
 def test_real_host_entry_without_read_credentials_never_copies_generation(self):
  import shutil,subprocess,sys
  project=self.root/'no-read-creds';(project/'daily-publisher').mkdir(parents=True);(project/'data').mkdir();(project/'r2-sync').mkdir();legacy=project/'r2-sync/latest.json';legacy.write_bytes(b'PREVIOUS_VALID_ROOT')
  shutil.copyfile(pathlib.Path(m.__file__),project/'real-main.py');m.write(project/'config.json',m.encoded({'output_directory':'data','sites_write_enabled':False}))
  program='#!/bin/sh\nexec "'+sys.executable+'" "'+str(project/'real-main.py')+'" --config "'+str(project/'config.json')+'" "$@"\n';(project/'run.sh').write_text(program)
  script=project/'daily-publisher/daily_publish_v036.sh';source=pathlib.Path(m.__file__).parent/'daily-publisher/daily_publish_v036.sh';script.write_bytes(source.read_bytes());(script.parent/'settings_v036.conf').write_text('MODE=publish\n')
  result=subprocess.run(['sh',str(script)],capture_output=True,text=True);self.assertNotEqual(result.returncode,0);self.assertEqual(legacy.read_bytes(),b'PREVIOUS_VALID_ROOT');self.assertEqual(list((project/'r2-sync').iterdir()),[legacy]);self.assertFalse(m.load(project/'data/remote_verification.json')['remoteVerified'])
 def test_retry_existing_generation_at_budget_limit_does_not_add_a_generation(self):
  m.write(self.out/'publication_budget.json',m.encoded({'generations':31,'bytes':2*1024**3}));before=(self.out/'publication_budget.json').read_bytes();result=m.stage_cloud_release(self.out,self.manifest,self.quality(),reuse_existing=True);self.assertIn('REUSED',result['state']);self.assertEqual(before,(self.out/'publication_budget.json').read_bytes())
 def test_old_remote_pointer_waits_for_cloud_sync_and_does_not_repeat_all_gets(self):
  self.verify('objects');self.remote.calls=[];wait=[]
  def sync_arrives(seconds):wait.append(seconds);self.remote.objects['nas-v036/latest.json']=(self.stage/'nas-v036/latest.json').read_bytes()
  result=m.verify_cloud_release(self.out,self.cfg,'pointer',client=self.remote,attempts=2,sleep=sync_arrives);self.assertTrue(result['remoteVerified']);self.assertEqual(wait,[30]);self.assertEqual(sum(key=='nas-v036/latest.json' for kind,key in self.remote.calls),2);self.assertEqual(sum(key!='nas-v036/latest.json' for kind,key in self.remote.calls),len(self.manifest['files'])+1)
 def test_historical_acceptance_never_rolls_back_newer_remote_trade_date(self):
  current=m.encoded({'schemaVersion':'nas-cloud-sync-v1','namespace':'nas-v036','releases':[{'generationId':'20000101T000000000000','targetTradeDate':'2026-11-10'}]});self.remote.objects['nas-v036/latest.json']=current
  with self.assertRaisesRegex(m.Invalid,'NEWER_TRADE_DATE'):self.verify('objects')
  self.assertEqual(self.remote.objects['nas-v036/latest.json'],current);self.assertFalse((self.stage/'pointer.sha256').exists())
 def test_reused_immutable_manifest_still_labels_current_acceptance_purpose(self):
  report=m.load(self.out/'publication_report.json');report.update(acceptanceOnly=True,currentDailyPublishable=False,currentTradeDate='2026-11-10',publicationPurpose='HISTORICAL_RUNTIME_ACCEPTANCE');m.write(self.out/'publication_report.json',m.encoded(report));self.verify('objects');pointer=m.load(self.stage/'nas-v036/latest.json');self.assertTrue(pointer['acceptanceOnly']);self.assertEqual(pointer['dataTradeDate'],'2026-11-09');self.assertEqual(pointer['publicationPurpose'],'HISTORICAL_RUNTIME_ACCEPTANCE')
