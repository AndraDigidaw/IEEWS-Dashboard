export function distribution(values) {
  const x = values.filter(Number.isFinite).sort((a,b)=>a-b)
  if (!x.length) return {min:null,mean:null,median:null,max:null,p95:null,sd:null}
  const n=x.length, mean=x.reduce((a,b)=>a+b,0)/n
  return {min:x[0],mean,median:(x[Math.floor((n-1)/2)]+x[Math.floor(n/2)])/2,
    max:x[n-1],p95:x[Math.ceil(n*.95)-1],sd:Math.sqrt(x.reduce((a,v)=>a+(v-mean)**2,0)/n)}
}
export function summarize(rows) {
  const sorted=[...rows].sort((a,b)=>a.seq-b.seq)
  const last=sorted.at(-1), reports=sorted.filter(r=>r.unique_rx!==null), rx=reports.at(-1)
  const sameBoot=new Set(reports.map(r=>r.receiver_boot)).size===1
  const covered=rx && sameBoot ? rx.seq : null
  const unique=covered ? rx.unique_rx : null
  return {transmitted:last?.seq??null, acknowledged:last?.acked??null,
    ack_success_pct:last?100*last.acked/last.seq:null, receiver_through_seq:covered,
    unique_rx:unique, missing:covered?covered-unique:null, forward_pdr_pct:covered?100*unique/covered:null,
    forward_loss_pct:covered?100*(covered-unique)/covered:null, duplicates:covered?rx.duplicates:null,
    reordered:covered?rx.reordered:null, rtt_samples:reports.length,...distribution(reports.map(r=>r.rtt_ms))}
}

export function csvText(rows) {
  const keys=Object.keys(rows[0]??{})
  const cell=v=>{
    let s=String(v??'')
    if(typeof v==='string' && /^[=+@\-\s]/.test(s)) s="'"+s
    return '"'+s.replaceAll('"','""')+'"'
  }
  return [keys,...rows.map(r=>keys.map(k=>r[k]))].map(row=>row.map(cell).join(',')).join('\r\n')
}
