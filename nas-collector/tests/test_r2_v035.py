"""Offline S3 behavior; fake storage and real boto3 Stubber are not R2 runtime proof."""
import copy,contextlib,io,json,pathlib,sys,tempfile,unittest
from types import SimpleNamespace
from unittest.mock import patch
from test_nasdata import m,annual,master,t86,tpex
try:
 import boto3
 from botocore.stub import Stubber,ANY
except ImportError:boto3=None

CFG={'r2_enabled':True,'r2':{'ACCOUNT_ID':'a'*32,'ACCESS_KEY':'PRIVATE_TEST_ACCESS','SECRET_KEY':'PRIVATE_TEST_SECRET','BUCKET_NAME':'stock-lens-test'}}
class StorageError(Exception):
 def __init__(self,code):self.response={'Error':{'Code':code}};super().__init__('secret signed request PRIVATE_TEST_SECRET')
class FakeS3:
 def __init__(self):self.objects={};self.calls=[];self.fail_key=None;self.corrupt_key=None;self.race=False;self.commit_error=False;self.fail_readback=False
 def etag(self,key):return '"'+m.digest(self.objects[key])+'"'
 def get_object(self,**kw):
  key=kw['Key'];self.calls.append(('get',key))
  if key not in self.objects:raise StorageError('NoSuchKey')
  if key=='latest.json' and self.commit_error and self.fail_readback:raise RuntimeError('PRIVATE_TEST_SECRET')
  data=self.objects[key]+(b'X' if self.corrupt_key==key else b'')
  return {'Body':io.BytesIO(data),'ContentLength':len(data),'ETag':self.etag(key)}
 def put_object(self,**kw):
  key=kw['Key'];self.calls.append(('put',key))
  if key==self.fail_key:raise RuntimeError('PRIVATE_TEST_ACCESS PRIVATE_TEST_SECRET https://signed.invalid')
  if key=='latest.json' and self.race:self.objects[key]=b'CONCURRENT_NEW_PUBLICATION'
  if kw.get('IfNoneMatch')=='*' and key in self.objects:raise StorageError('PreconditionFailed')
  if kw.get('IfMatch') and (key not in self.objects or kw['IfMatch']!=self.etag(key)):raise StorageError('PreconditionFailed')
  body=kw['Body'];data=body.read() if hasattr(body,'read') else body
  assert kw['ContentLength']==len(data)
  self.objects[key]=data
  if key=='latest.json' and self.commit_error:raise RuntimeError('ambiguous network failure PRIVATE_TEST_SECRET')
  return {'ETag':self.etag(key)}

class Fixture(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name);self.store=m.Store(self.root/'db.sqlite');self.cal=annual();self.masters={'TWSE':master('2330','TWSE'),'TPEx':master('6173')}
  self.out=self.root/'output';self.manifest=m.export(self.store,self.cal,'2026-11-06',[],self.out,self.masters)
 def tearDown(self):self.store.db.close();self.tmp.cleanup()
 def save(self,date,market='TWSE'):
  symbol='2330' if market=='TWSE' else '6173';raw=t86(date) if market=='TWSE' else tpex(date);body=m.encoded(raw);h=m.digest(body);m.write(self.store.raw_dir/(h+'.body'),body)
  self.store.save_day(market,date,m.institutional(raw,market,date,self.masters[market]),m.report_url(market,date),h)
 def history(self):
  index=m.load(self.out/'institutional_latest.json');return {**index,'stocks':[stock for shard in index['shards'] for stock in m.load(self.out/shard['path'])['stocks']]}
 def rebuild(self):self.manifest=m.export(self.store,self.cal,'2026-11-06',[],self.out,self.masters);return self.history()

class HistoryExportTests(Fixture):
 def test_two_markets_60_real_shaped_days_preserve_signed_shares_and_lots(self):
  days=self.cal.sessions('2026-11-06',60)
  for market in self.masters:
   for date in days:self.save(date,market)
  doc=self.rebuild();self.assertEqual(doc['count'],2)
  for stock in doc['stocks']:
   self.assertEqual(len(stock['daily']),60);self.assertTrue(stock['complete']);self.assertEqual(stock['missingDates'],[])
   self.assertEqual([p['period'] for p in stock['periods']],[3,5,10,20,30,60])
   p=stock['periods'][-1];self.assertTrue(p['complete']);self.assertEqual(m.D(p['lots']['total']),m.D(p['total'])/1000)
   self.assertEqual(stock['daily'][0]['dealer'],-1);self.assertTrue(doc['reportProofs'][stock['market']][days[0]]['rawVerified'])
 def test_30_days_never_become_complete_60_and_unquoted_stock_still_exported(self):
  for date in self.cal.sessions('2026-11-06',60)[-30:]:self.save(date)
  doc=self.rebuild();stock=next(s for s in doc['stocks'] if s['symbol']=='2330')
  self.assertEqual(len(stock['daily']),30);self.assertFalse(stock['complete']);self.assertEqual(len(stock['missingDates']),30);self.assertIsNone(stock['quote'])
  self.assertEqual(stock['periods'][-1]['availableDays'],30);self.assertTrue(stock['periods'][-2]['complete'])
 def test_corrupt_raw_is_excluded_from_history_and_sector(self):
  self.save('2026-11-06');self.store.db.execute("UPDATE reports SET raw_hash=?",('0'*64,));self.store.db.commit()
  self.store.save_quotes('TWSE',[{'symbol':'2330','date':'2026-11-06','close':'100','turnover':'1000'}],'test','a'*64)
  self.manifest=m.export(self.store,self.cal,'2026-11-06',[{'name':'test','members':[{'market':'TWSE','symbol':'2330'}]}],self.out,self.masters)
  self.assertEqual(next(s for s in self.history()['stocks'] if s['symbol']=='2330')['daily'],[])
  self.assertIsNone(m.load(self.out/'sectors_latest.json')['sectors'][0]['netAmount'])
 def test_all_generation_hashes_and_identity_consistent(self):
  self.assertTrue(m.R2_FILES.issubset(self.manifest['files']));self.assertEqual(len(self.manifest['files']),5)
  for name,info in self.manifest['files'].items():
   p=self.out/info['path'];self.assertEqual(m.file_sha256(p),info['sha256']);self.assertEqual(p.stat().st_size,info['bytes']);self.assertEqual(m.load(p)['generationId'],self.manifest['generationId'])

class R2Tests(Fixture):
 def test_disabled_no_client_and_no_credential_requirement(self):
  with patch.object(m,'make_r2_client',side_effect=AssertionError('network forbidden')):result=m.sync_r2(self.out,self.manifest,{'r2_enabled':False})
  self.assertEqual(result['state'],'DISABLED');self.assertFalse(result['synced'])
 def test_success_immutable_objects_then_manifest_and_hash_readback(self):
  client=FakeS3();result=m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertTrue(result['synced']);self.assertEqual(result['objectsVerified'],len(self.manifest['files']));self.assertEqual(client.calls[-2:],[('put','latest.json'),('get','latest.json')])
  self.assertEqual(json.loads(client.objects['latest.json']),self.manifest)
  self.assertEqual(set(client.objects),{'latest.json',*[i['path'] for i in self.manifest['files'].values()]})
 def test_same_generation_can_be_retried_without_mutation(self):
  client=FakeS3();m.sync_r2(self.out,self.manifest,CFG,client);before=copy.deepcopy(client.objects)
  self.assertTrue(m.sync_r2(self.out,self.manifest,CFG,client)['synced']);self.assertEqual(before,client.objects)
 def test_upload_failure_keeps_remote_manifest_and_redacts_secrets(self):
  client=FakeS3();client.fail_key=self.manifest['files']['market_latest.json']['path'];old=copy.deepcopy(self.manifest);old['generationId']='20200101T000000000000';client.objects['latest.json']=m.encoded(old);before=client.objects['latest.json']
  with self.assertRaises(m.Invalid) as e:m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertEqual(client.objects['latest.json'],before);status=(self.out/'r2_status.json').read_text()+str(e.exception)
  for secret in ['PRIVATE_TEST_ACCESS','PRIVATE_TEST_SECRET','signed.invalid']:self.assertNotIn(secret,status)
  self.assertEqual(json.loads((self.out/'r2_status.json').read_bytes())['publicationState'],'NOT_COMMITTED')
 def test_bad_local_hash_prevents_all_remote_requests(self):
  info=self.manifest['files']['market_latest.json'];(self.out/info['path']).write_bytes(b'corrupt');client=FakeS3()
  with self.assertRaisesRegex(m.Invalid,'R2_LOCAL_FILE_HASH'):m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertEqual(client.calls,[])
 def test_readback_mismatch_prevents_manifest_publish(self):
  client=FakeS3();client.corrupt_key=self.manifest['files']['market_latest.json']['path']
  with self.assertRaises(m.Invalid):m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertNotIn('latest.json',client.objects)
 def test_newer_remote_not_overwritten(self):
  client=FakeS3();old=copy.deepcopy(self.manifest);old['generationId']='20990101T000000000000';client.objects['latest.json']=m.encoded(old)
  with self.assertRaisesRegex(m.Invalid,'REMOTE_NEWER'):m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertFalse(any(op=='put' for op,key in client.calls))
 def test_conditional_commit_detects_concurrent_publish(self):
  client=FakeS3();client.race=True
  with self.assertRaises(m.Invalid):m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertEqual(client.objects['latest.json'],b'CONCURRENT_NEW_PUBLICATION');self.assertEqual(m.load(self.out/'r2_status.json')['publicationState'],'CURRENT_POINTER_CHANGED')
 def test_commit_network_failure_never_claims_rollback_or_success(self):
  client=FakeS3();client.commit_error=True;client.fail_readback=True
  with self.assertRaises(m.Invalid):m.sync_r2(self.out,self.manifest,CFG,client)
  status=m.load(self.out/'r2_status.json');self.assertFalse(status['synced']);self.assertEqual(status['publicationState'],'COMMIT_OUTCOME_UNKNOWN')
 def test_committed_response_lost_recovers_by_readback(self):
  client=FakeS3();client.commit_error=True;status=m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertTrue(status['synced']);self.assertTrue(status['commitRecoveredByReadback'])
 def test_cli_export_auto_syncs_without_manual_generation(self):
  cfg={**copy.deepcopy(CFG),'database':'db.sqlite','raw_directory':'raw','calendar_file':'calendar.json','universe_file':'universe.json','output_directory':'output','sectors_file':'sectors.json'}
  m.write(self.root/'config.json',m.encoded(cfg));m.write(self.root/'calendar.json',m.encoded(self.cal.doc));m.write(self.root/'universe.json',m.encoded([r for items in self.masters.values() for r in items.values()]));m.write(self.root/'sectors.json',b'[]');client=FakeS3()
  with patch.object(m.Calendar,'completed',return_value='2026-11-06'),patch.object(m,'make_r2_client',return_value=client),patch.object(sys,'argv',['main.py','--config',str(self.root/'config.json'),'export']),contextlib.redirect_stdout(io.StringIO()) as out:m.main()
  result=json.loads(out.getvalue());self.assertTrue(result['r2Synced']);self.assertEqual(result['generationId'],json.loads(client.objects['latest.json'])['generationId']);self.assertEqual(m.load(self.out/'r2_status.json')['state'],'VERIFIED')
 def test_run_rejects_prior_success_when_child_does_not_generate_fresh_snapshot(self):
  cfg={**copy.deepcopy(CFG),'database':'db.sqlite','calendar_file':'calendar.json','universe_file':'universe.json','output_directory':'output','minute_symbols':[]}
  m.write(self.root/'calendar.json',m.encoded(self.cal.doc));m.write(self.root/'universe.json',b'[]');m.sync_r2(self.out,self.manifest,CFG,FakeS3());calls=[]
  def child(command,**kw):calls.append((command,kw));return SimpleNamespace(returncode=0)
  with patch.object(m.subprocess,'run',side_effect=child),contextlib.redirect_stdout(io.StringIO()):
   with self.assertRaisesRegex(m.Invalid,'FRESHNESS_FAILURE'):m.run_job(self.root/'config.json',cfg)
  self.assertFalse(m.load(self.out/'run_status.json')['r2Synced']);self.assertEqual(next(kw['timeout'] for cmd,kw in calls if cmd[-1]=='export'),300)
 def test_failed_export_cannot_reuse_previous_success_status(self):
  cfg={**copy.deepcopy(CFG),'database':'db.sqlite','calendar_file':'calendar.json','universe_file':'universe.json','output_directory':'output','minute_symbols':[]}
  m.write(self.root/'calendar.json',m.encoded(self.cal.doc));m.write(self.root/'universe.json',b'[]');m.sync_r2(self.out,self.manifest,CFG,FakeS3())
  def child(command,**kw):return SimpleNamespace(returncode=1 if command[-1]=='export' else 0)
  with patch.object(m.subprocess,'run',side_effect=child),contextlib.redirect_stdout(io.StringIO()):
   with self.assertRaises(m.Invalid):m.run_job(self.root/'config.json',cfg)
  self.assertFalse(m.load(self.out/'run_status.json')['r2Synced'])
 def test_refuses_extra_database_paths(self):
  manifest=copy.deepcopy(self.manifest);manifest['files']['db.sqlite']={'path':'../db.sqlite'};client=FakeS3()
  with self.assertRaisesRegex(m.Invalid,'FILE_SET'):m.sync_r2(self.out,manifest,CFG,client)
  self.assertEqual(client.calls,[])
 def test_refuses_symlink_escape(self):
  info=self.manifest['files']['market_latest.json'];p=self.out/info['path'];p.unlink();p.symlink_to(self.root/'db.sqlite')
  with self.assertRaisesRegex(m.Invalid,'LOCAL_PATH'):m.sync_r2(self.out,self.manifest,CFG,FakeS3())
 def test_config_validation_does_not_echo_bad_values(self):
  for key in ['ACCOUNT_ID','BUCKET_NAME','SECRET_KEY']:
   cfg=copy.deepcopy(CFG);cfg['r2'][key]='PRIVATE_TEST_SECRET' if key!='SECRET_KEY' else ''
   with self.assertRaises(m.Invalid) as e:m.sync_r2(self.out,self.manifest,cfg,FakeS3())
   self.assertNotIn('PRIVATE_TEST_SECRET',str(e.exception));self.assertNotIn('PRIVATE_TEST_SECRET',(self.out/'r2_status.json').read_text())
 def test_transport_status_never_appears_in_immutable_snapshot(self):
  for info in self.manifest['files'].values():self.assertNotIn('r2Synced',m.load(self.out/info['path']))
  for secret in ['PRIVATE_TEST_ACCESS','PRIVATE_TEST_SECRET']:self.assertNotIn(secret,(self.out/'latest.json').read_text())
 def test_bad_shard_references_never_publish(self):
  index_path=self.out/self.manifest['files']['institutional_latest.json']['path'];index=m.load(index_path);index['shards'][0]['sha256']='0'*64;m.write(index_path,m.encoded(index));self.manifest['files']['institutional_latest.json'].update(sha256=m.file_sha256(index_path),bytes=index_path.stat().st_size);client=FakeS3()
  with self.assertRaisesRegex(m.Invalid,'HISTORY_INDEX_MISMATCH'):m.sync_r2(self.out,self.manifest,CFG,client)
  self.assertEqual(client.calls,[])
 def test_missing_shard_cannot_be_hidden_from_manifest(self):
  manifest=copy.deepcopy(self.manifest);manifest['files'].pop(next(n for n in manifest['files'] if n.startswith('institutional/')));client=FakeS3()
  with self.assertRaisesRegex(m.Invalid,'HISTORY_INDEX_MISMATCH'):m.sync_r2(self.out,manifest,CFG,client)
  self.assertEqual(client.calls,[])
 def test_no_credentials_enabled_fails_without_network_or_secret_output(self):
  with patch.object(m,'make_r2_client',side_effect=AssertionError('must not connect')):
   with self.assertRaisesRegex(m.Invalid,'CONFIG_REQUIRED_FIELDS'):m.sync_r2(self.out,self.manifest,{'r2_enabled':True})
  self.assertFalse(m.load(self.out/'r2_status.json')['synced'])
 def test_credentials_are_not_in_any_exported_json(self):
  m.sync_r2(self.out,self.manifest,CFG,FakeS3())
  for path in self.out.rglob('*.json'):
   text=path.read_text()
   for key in ['PRIVATE_TEST_ACCESS','PRIVATE_TEST_SECRET']:self.assertNotIn(key,text)
 def test_time_budget_is_bounded(self):
  with patch.object(m.time,'monotonic',side_effect=[0,181]):
   with self.assertRaisesRegex(m.Invalid,'TIME_BUDGET'):m.sync_r2(self.out,self.manifest,CFG,FakeS3())
 def test_sdk_errors_403_and_429_do_not_trigger_application_retry(self):
  for code in ['AccessDenied','429']:
   client=FakeS3()
   def fail(**kw):client.calls.append(('get',kw['Key']));raise StorageError(code)
   client.get_object=fail
   with self.assertRaises(m.Invalid):m.sync_r2(self.out,self.manifest,CFG,client)
   self.assertEqual(client.calls,[('get','latest.json')])
 @unittest.skipIf(boto3 is None,'boto3 installed by requirements.txt in venv/container')
 def test_real_boto3_client_settings_and_request_shapes_offline(self):
  client=m.make_r2_client(CFG['r2']);self.assertEqual(client.meta.endpoint_url,'https://'+'a'*32+'.r2.cloudflarestorage.com');self.assertEqual(client.meta.config.retries['total_max_attempts'],2)
  stub=Stubber(client);bucket=CFG['r2']['BUCKET_NAME'];stub.add_client_error('get_object',service_error_code='NoSuchKey',http_status_code=404,expected_params={'Bucket':bucket,'Key':'latest.json'})
  for name,info in sorted(self.manifest['files'].items()):
   data=(self.out/info['path']).read_bytes();params={'Bucket':bucket,'Key':info['path'],'Body':ANY,'ContentLength':len(data),'ContentType':'application/json','CacheControl':'public, max-age=31536000, immutable','Metadata':{'sha256':info['sha256'],'generation-id':self.manifest['generationId']},'IfNoneMatch':'*'}
   stub.add_response('put_object',{'ETag':'"test"'},params);stub.add_response('get_object',{'Body':io.BytesIO(data),'ContentLength':len(data),'ETag':'"test"'},{'Bucket':bucket,'Key':info['path']})
  payload=m.encoded(self.manifest);stub.add_response('put_object',{'ETag':'"latest"'},{'Bucket':bucket,'Key':'latest.json','Body':payload,'ContentLength':len(payload),'ContentType':'application/json','CacheControl':'no-store','Metadata':{'sha256':m.digest(payload),'generation-id':self.manifest['generationId']},'IfNoneMatch':'*'})
  stub.add_response('get_object',{'Body':io.BytesIO(payload),'ContentLength':len(payload),'ETag':'"latest"'},{'Bucket':bucket,'Key':'latest.json'})
  with stub:self.assertTrue(m.sync_r2(self.out,self.manifest,CFG,client)['synced']);stub.assert_no_pending_responses()

if __name__=='__main__':unittest.main(verbosity=2)
