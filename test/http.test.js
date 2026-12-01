import test from 'node:test'
import assert from 'node:assert/strict'
import process from 'node:process'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {WebSocket} from 'ws'
import {controllerStatus} from '../src/assets/telemetry.js'

test('isolated JSONL-v1 ingestion, WebSocket events and diagnostic recording', {timeout:12000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'ieews-http-'))
  const server=spawn(process.execPath,['Server/server.js'],{cwd:new URL('../',import.meta.url),
    env:{...process.env,IEEWS_PORT:'0',IEEWS_BIND:'127.0.0.1',IEEWS_TOKEN:'fixture-key',IEEWS_DB_PATH:join(dir,'test.sqlite')}})
  let ws
  try {
    const port=await new Promise((resolve,reject)=>{
      let log=''
      server.stdout.on('data',data=>{log+=data;const m=log.match(/HTTP:\s+http:\/\/localhost:(\d+)/);if(m)resolve(m[1])})
      server.once('exit',code=>reject(Error('backend exited '+code)))
    })
    const base='http://127.0.0.1:'+port
    const post=(path,data)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','x-api-key':'fixture-key'},body:JSON.stringify(data)})
    ws=new WebSocket('ws://127.0.0.1:'+port);await once(ws,'open')
    const nextPacket=type=>new Promise(resolve=>{
      function listener(bytes){const p=JSON.parse(bytes);if(p.type===type){ws.off('message',listener);resolve(p.data)}}
      ws.on('message',listener)
    })
    for(const active of [false,true,false]){
      const status={system_state:active?'ALARM':'NORMAL',alert_active:active,pending_alert:false,sensor_ok:false,
        actuators_enabled:false,outputs:{audio_cmd:false,siren_cmd:false,elevator_cmd:false,gas_cutoff_cmd:false}}
      const pending=nextPacket('NODE_TELEMETRY')
      assert.equal((await post('/api/telemetry',{version:1,seq:1,uptime_ms:10,role:'INNER',type:'inner_status',
        node_id:'INNER_NODE_201',source:'HARDWARE',seismic:null,status})).status,200)
      assert.equal(controllerStatus((await pending).status).state,status.system_state)
    }
    assert.equal((await post('/api/diagnostics',{sid:2,peer:101,probes:1,interval_ms:5000,distance:null,environment:'fixture'})).status,201)
    const record={type:'diagnostic',version:1,node_id:'INNER_NODE_201',source:'HARDWARE',role:'INNER',session:2,peer:101,
      seq:1,boot:33,acked:0,uptime_ms:2000,rtt_ms:null,rssi_dbm:null,duplicates:null,reordered:null,unique_rx:null,receiver_boot:null}
    const pending=nextPacket('DIAGNOSTIC')
    assert.equal((await post('/api/telemetry',record)).status,200)
    assert.equal((await pending).session,2)
    assert.equal((await post('/api/telemetry',{...record,source:'SIMULATOR'})).status,400)
    assert.equal((await (await fetch(base+'/api/diagnostics/2')).json()).length,1)
    const latest=await (await fetch(base+'/api/telemetry')).json()
    assert.ok(!JSON.stringify(latest).includes('"type":"diagnostic"'))
  } finally {
    ws?.terminate()
    const closed=once(server,'close');server.kill();await closed
    rmSync(dir,{recursive:true,force:true})
  }
})
