import copy
import hashlib
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import minute_batch as collector


GENERATION = '20261127T173000000000'
VALUES = {
    '2026-11-20': (3140948, -2598741, 96312),
    '2026-11-23': (79698, -6239285, 493938),
    '2026-11-24': (-995764, -16342, 100109),
    '2026-11-25': (5270303, -1142814, -183239),
    '2026-11-26': (8776861, -179225, 167457),
    '2026-11-27': (-3560695, -750000, 73788),
}
DATES = list(VALUES)
SHARD = 'institutional/TWSE/23.json'


class InstitutionalGenerationTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.root, self.sync = self.base/'data', self.base/'r2-sync'
        self.sync.mkdir()
        self.config = self.base/'config.json'
        self.config.write_text('{"output_directory":"data"}')
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.execute('CREATE TABLE institutions(market,date,symbol,data,PRIMARY KEY(market,date,symbol))')
        self.meta = {'generationId':GENERATION, 'targetTradeDate':DATES[-1]}
        self.masters = {'TWSE':{'2327'}}
        self.rows = [{'date':date,'symbol':'2327','unit':'shares','foreign':values[0],
                      'trust':values[1],'dealer':values[2],'total':sum(values)} for date,values in VALUES.items()]
        self.db.executemany('INSERT INTO institutions VALUES(?,?,?,?)',
                            [('TWSE',row['date'],'2327',json.dumps(row)) for row in reversed(self.rows)])
        periods = []
        for window in collector.INSTITUTIONAL_AUDIT_WINDOWS:
            chosen = self.rows[-window:]
            periods.append({'period':window,'expectedDates':DATES[-window:],'actualDates':DATES[-window:],
                            'availableDays':len(chosen),'unit':'shares',
                            **{k:sum(r[k] for r in chosen) for k in collector.INSTITUTIONAL_GROUPS}})
        self.stock = {'symbol':'2327','market':'TWSE','daily':self.rows,'periods':periods}
        file = self.write_generation(SHARD, {'market':'TWSE','prefix':'23','unit':'shares','count':1,'stocks':[self.stock]})
        self.index = {**self.meta,'count':1,'expectedDatesByMarket':{'TWSE':DATES},
                      'shards':[{'market':'TWSE','prefix':'23','count':1,**file}]}
        self.files = {SHARD:file,'institutional_latest.json':self.write_generation('institutional_latest.json',self.index)}
        for name in ('market_latest.json','market_chips_latest.json','sectors_latest.json','etfs_latest.json'):
            self.files[name] = self.write_generation(name)
        self.files['minutes_latest.json'] = self.write_generation('minutes_latest.json',
                                    {'shards':[{'path':f'generations/{GENERATION}/minutes/TWSE/23.json'}]})
        self.files['minutes/TWSE/23.json'] = self.write_generation('minutes/TWSE/23.json')
        self.files['daily/TWSE/23.json'] = self.write_generation('daily/TWSE/23.json')
        self.files['fundamentals_summary.json'] = self.write_generation('fundamentals_summary.json',
                                                                    {'shards':['fundamentals/TWSE/23.json']})
        self.files['fundamentals/TWSE/23.json'] = self.write_generation('fundamentals/TWSE/23.json')

    def write_generation(self, name, content=None):
        relative = f'generations/{GENERATION}/{name}'
        data = json.dumps({**self.meta, **(content or {})}).encode()
        path = self.root/relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return {'path':relative,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)}

    def audit(self):
        return collector.audit_institutional_export(self.db,self.root,self.index,self.masters)

    def test_2327_cumulative_shares_and_rounding(self):
        periods = self.stock['periods']
        self.assertEqual([round(periods[i]['foreign']/1000) for i in range(3)], [-3561,10486,9570])
        self.assertEqual(round(periods[2]['trust']/1000), -8328)
        self.assertEqual([round(periods[i]['dealer']/1000) for i in range(3)], [74,58,652])
        self.assertEqual(self.audit()['windows'],7)

    def test_audit_rejects_wrong_order_omissions_and_wrong_period(self):
        for failure, expected in [('reversed','DATES_MISMATCH'),('omitted','DATES_MISMATCH'),
                                  ('period','TOTAL_MISMATCH'),('other_market','STOCK_IDENTITY_INVALID')]:
            with self.subTest(failure=failure):
                stock = copy.deepcopy(self.stock)
                if failure == 'reversed':
                    stock['daily'].reverse()
                elif failure == 'omitted':
                    stock['daily'].pop(2)
                elif failure == 'period':
                    stock['periods'][1]['foreign'] -= 1001
                else:
                    stock['market'] = 'TPEx'
                self.write_generation(SHARD, {'market':'TWSE','prefix':'23','unit':'shares','count':1,'stocks':[stock]})
                with self.assertRaisesRegex(ValueError, expected + ': TWSE/2327'):
                    self.audit()

    def test_handoff_validates_complete_generation_and_aliases(self):
        manifest = {**self.meta,'files':self.files,'institutionalAudit':self.audit()}
        (self.root/'latest.json').write_text(json.dumps(manifest))
        older = {'generationId':'20261126T173000000000','targetTradeDate':'2026-11-26'}
        pointer = self.sync/'latest.json'
        pointer.write_text(json.dumps(older))
        (self.root/self.files[SHARD]['path']).unlink()
        with self.assertRaisesRegex(ValueError, 'EXPORT_HANDOFF_HASH_MISMATCH'):
            collector.handoff_export(self.config)
        self.assertEqual(json.loads(pointer.read_bytes()), older)
        self.write_generation(SHARD, {'market':'TWSE','prefix':'23','unit':'shares','count':1,'stocks':[self.stock]})
        real_replace = os.replace
        def omit_alias(source, destination):
            if destination != self.sync/SHARD:
                real_replace(source, destination)
        with patch('os.replace', side_effect=omit_alias):
            with self.assertRaisesRegex(ValueError, 'EXPORT_HANDOFF_ALIAS_MISMATCH'):
                collector.handoff_export(self.config)
        self.assertEqual(json.loads(pointer.read_bytes()), older)
        collector.handoff_export(self.config)
        self.assertEqual(json.loads(pointer.read_bytes()),manifest)
        for name, info in self.files.items():
            self.assertEqual((self.sync/name).read_bytes(),(self.sync/info['path']).read_bytes())
            self.assertEqual(json.loads((self.sync/name).read_bytes())['generationId'],GENERATION)


if __name__ == '__main__':
    unittest.main()
