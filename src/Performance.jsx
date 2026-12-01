import { useEffect, useState } from 'react'
import { Line } from 'react-chartjs-2'
import 'chart.js/auto'
import { apiUrl } from './assets/apiUrl'
import { distribution, summarize, csvText } from './performanceStats'

const format=v=>Number.isFinite(v)?Number(v.toFixed(2)):'Unavailable'
async function request(path,body) {
  const res=await fetch(apiUrl(path),body===undefined?{}:{
    method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  if (!res.ok) throw Error(await res.text())
  return res
}
function download(name,rows) {
  const csv=csvText(rows)
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}))
  const a=document.createElement('a'); a.href=url; a.download=name; a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function Trend({title,rows,value}) {
  if (!rows.some(r=>Number.isFinite(value(r)))) return <p>{title} history unavailable</p>
  return <Line options={{animation:false,scales:{y:{title:{display:true,text:title}}}}}
    data={{labels:rows.map(r=>new Date(r.received_at).toLocaleTimeString()),datasets:[{
      label:title,data:rows.map(value),borderColor:'#248a9b',spanGaps:false}]}}/>
}
export default function Performance({nodes,now,settings}) {
  const [list,setList]=useState([]),[sid,setSid]=useState(''),[node,setNode]=useState('')
  const [history,setHistory]=useState([]),[records,setRecords]=useState([]),[error,setError]=useState('')
  const [revision,refresh]=useState(0)
  const [archiveNodes,setArchiveNodes]=useState([])
  const selected=node||nodes[0]||archiveNodes[0]||'', session=list.find(r=>String(r.sid)===sid)
  useEffect(()=>{
    let active=true
    async function load(){
      try {
        const get=async path=>(await request(path)).json()
        const [runs,frames,probes,archived]=await Promise.all([get('/api/diagnostics'),
          selected?get('/api/link-history/'+encodeURIComponent(selected)):[],sid?get('/api/diagnostics/'+sid):[], get('/api/link-history')])
        if(active){setArchiveNodes(archived);setList(runs);setHistory(frames);setRecords(probes);setError('')}
      } catch(e){if(active)setError(e.message)}
    }
    load();const timer=setInterval(load,3000)
    return ()=>{active=false;clearInterval(timer)}
  },[selected,sid,revision])
  useEffect(()=>{
    function received({detail}){
      if (String(detail.session)===sid) refresh(x=>x+1)
    }
    window.addEventListener('ieews-diagnostic',received)
    return ()=>window.removeEventListener('ieews-diagnostic',received)
  },[sid])
  const link=history.filter(r=>r.node_id===selected),latest=link.at(-1)
  const samples=records.filter(r=>String(r.session)===sid)
  const identities=new Set(samples.map(r=>r.node_id+'/'+r.boot))
  const stats=summarize(identities.size>1?[]:samples)
  const rssi=r=>r.communication?.rssi_dbm??null
  const signal=distribution(link.map(rssi))
  const ackSignal=distribution(samples.map(r=>r.rssi_dbm))
  const gateway=latest?.gateway
  async function start(e){
    e.preventDefault()
    const data=Object.fromEntries(new FormData(e.target))
    for(const key of ['sid','peer','probes','interval_ms','distance']) data[key]=data[key]===''?null:Number(data[key])
    try {await request('/api/diagnostics',data); setSid(String(data.sid));refresh(x=>x+1)}catch(err){setError(err.message)}
  }
  return <section className="performance-page"><h2>Link history</h2><p>Latest 500 hardware telemetry records per node</p><label>Node <select value={selected} onChange={e=>setNode(e.target.value)}>
    {[...new Set([...nodes,...archiveNodes,selected])].filter(Boolean).map(n=><option key={n}>{n}</option>)}</select></label>
    <p>{latest?(now-Date.parse(latest.received_at)>=settings.staleSeconds*1000?'Stale':'Current'):'Awaiting telemetry'} · Uptime {format(latest?.uptime_ms)} ms</p>
    <p>RSSI (dBm) · Latest {format(rssi(latest??{}))} · Mean {format(signal.mean)} · Min {format(signal.min)} · Max {format(signal.max)}</p>
    <Trend title="LoRa RSSI (dBm)" rows={link} value={rssi}/>
    <p>Gateway Wi-Fi {format(gateway?.wifi_rssi_dbm)} dBm · Previous HTTP RTT {format(gateway?.http_rtt_ms)} ms · UART errors {format(gateway?.uart_errors)} · Queue drops {format(gateway?.queue_drops)} · HTTP failures {format(gateway?.http_failures)}</p>
    <button disabled={!link.length} onClick={()=>download('link-history.csv',link.map(r=>({node:r.node_id,received_at:r.received_at,uptime_ms:r.uptime_ms,rssi_dbm:rssi(r),...r.gateway})))}>Export link history</button>
    <h2>Test recordings</h2><form onSubmit={start}>
    {[['sid','Session ID',1,4294967295],['peer','Outer node ID',1,65535],['probes','Probes',1,256,20],
      ['interval_ms','Interval (ms)',5000,3600000,10000],['distance','Distance (m)',0,undefined]].map(([k,label,min,max,v])=>
      <label key={k}>{label} <input name={k} type="number" min={min} max={max} defaultValue={v} required={k!=='distance'} step={k==='distance'?'any':1}/>{' '}</label>)}
    <label>Environment <input name="environment" maxLength={160}/></label> <button>Start recording</button></form>
    <label>Recording <select value={sid} onChange={e=>setSid(e.target.value)}><option value="">Select session</option>
    {list.map(r=><option key={r.sid} value={r.sid}>{r.sid} · Outer {r.peer} · {r.started}</option>)}</select></label>
    {session&&<><p>{session.environment} · {format(session.distance)} m · {session.stopped?'Closed':'Recording'}</p>
    {!session.stopped&&<><p>On the outer node enter <code>diag listen {sid} INNER_ID</code> with the commissioned inner node ID. Then on the inner node enter <code>diag {sid} {session.peer} {session.probes} {session.interval_ms}</code>.</p>
    <button onClick={async()=>{try{await request('/api/diagnostics/'+sid+'/stop',{});refresh(x=>x+1)}catch(e){setError(e.message)}}}>Close recording</button></>}
    {identities.size>1&&<p>Multiple initiator boots recorded. Aggregate statistics unavailable.</p>}
    <p>Transmitted {format(stats.transmitted)} · Acknowledged {format(stats.acknowledged)} · ACK success {format(stats.ack_success_pct)}%</p>
    <p>Forward link through receiver-confirmed sequence {format(stats.receiver_through_seq)} · Unique {format(stats.unique_rx)} · Missing {format(stats.missing)} · PDR {format(stats.forward_pdr_pct)}% · Loss {format(stats.forward_loss_pct)}% · Duplicates {format(stats.duplicates)} · Out of order {format(stats.reordered)}</p>
    <p>LoRa RTT (ms) · Min {format(stats.min)} · Mean {format(stats.mean)} · Median {format(stats.median)} · Max {format(stats.max)} · P95 {format(stats.p95)} · Standard deviation {format(stats.sd)}</p>
    <p>ACK RSSI (dBm) · Latest {format(samples.at(-1)?.rssi_dbm)} · Mean {format(ackSignal.mean)} · Min {format(ackSignal.min)} · Max {format(ackSignal.max)}</p>
    <Trend title="ACK RSSI (dBm)" rows={samples} value={r=>r.rssi_dbm}/>
    <Trend title="LoRa RTT (ms)" rows={samples} value={r=>r.rtt_ms}/>
    <button disabled={!samples.length} onClick={()=>download('probes-'+sid+'.csv',samples.map(({gateway,...r})=>({...r,...gateway})))}>Export raw probes</button>
    <button onClick={()=>download('summary-'+sid+'.csv',[{...session,...stats,rssi_min_dbm:ackSignal.min,rssi_mean_dbm:ackSignal.mean,rssi_max_dbm:ackSignal.max}])}>Export summary</button></>}
    {error&&<p role="alert">{error}</p>}</section>
}
