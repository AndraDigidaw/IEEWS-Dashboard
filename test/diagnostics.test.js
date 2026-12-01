import process from 'node:process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { summarize,distribution,csvText } from '../src/performanceStats.js'

test('timeouts and missing return paths do not imply forward loss',()=>{
  const ack={seq:2,acked:1,unique_rx:2,receiver_boot:77,duplicates:1,reordered:0,rtt_ms:80}
  const timeout={seq:3,acked:1,unique_rx:null,receiver_boot:null,rtt_ms:null}
  const s=summarize([timeout,ack])
  assert.equal(s.forward_pdr_pct,100)
  assert.equal(s.receiver_through_seq,2)
  assert.equal(s.ack_success_pct,100/3)
  assert.equal(s.min,80)
  assert.equal(summarize([timeout]).missing,null)
  assert.equal(summarize([ack,{...ack,receiver_boot:78}]).forward_pdr_pct,null)
})
test('latency distribution and CSV exports preserve unavailable values',()=>{
  assert.deepEqual(distribution([null,1,3]),{min:1,mean:2,median:2,max:3,p95:3,sd:1})
  assert.equal(csvText([{rtt_ms:null,environment:'room, "A"'}]),'"rtt_ms","environment"\r\n"","room, ""A"""')
  assert.match(csvText([summarize([])]),/"forward_pdr_pct"/)
})
test('closed SQLite recording survives a server process restart',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ieews-test-'))
  function run(script) {
    const r=spawnSync(process.execPath,['--input-type=module','-e',
      "import * as db from './Server/telemetryStore.js'; import assert from 'node:assert/strict';"+script],
      {cwd:new URL('../',import.meta.url),env:{...process.env,IEEWS_DB_PATH:join(dir,'test.sqlite')},encoding:'utf8'})
    assert.equal(r.status,0,r.stderr)
  }
  try {
    run("db.startRun({sid:123,peer:101,distance:2,environment:'fixture',probes:2,interval_ms:5000});"+
      "const f={session:123,peer:101,node_id:'INNER_NODE_201',boot:42,seq:1,rtt_ms:null};"+
      "assert.equal(db.recordResult(f),1);assert.equal(db.recordResult(f),0);db.stopRun(123);assert.equal(db.recordResult({...f,seq:2}),0)")
    run("assert.equal(db.runs()[0].distance,2);assert.equal(db.results(123).length,1);assert.equal(db.results(123)[0].rtt_ms,null)")
  } finally {rmSync(dir,{recursive:true,force:true})}
})
