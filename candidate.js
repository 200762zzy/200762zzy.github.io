'use strict';
const el=id=>document.getElementById(id),historyRows=[];
const params=new URLSearchParams(location.hash.slice(1)),port=params.get('port'),token=params.get('key');
const paired=/^\d{4,5}$/.test(port)&&/^[a-f0-9]{64}$/.test(token);
if(location.hash)history.replaceState(null,'',location.pathname);
if(paired){el('source').textContent='桌面配对 · 只读';el('local').hidden=true}
let spec;
function decodeCandidate(d,s){
 if(d.length!==24||d[0]!==0x504e4c31||d[1]!==2||d[2]!==7)throw Error('签名、ABI、能力或字数不符');
 let result='只读一致，仍禁止运动';
 if(d[3]!==d[8]||![0,2].includes(d[9]))result='禁止继续：请求未确认或非空闲';
 else if(d[22]<10||d[22]>20||d[23]!== (d[9]===0?0:d[22]))result='禁止继续：目标或锁存异常';
 else if(d[9]===2&&(d[18]!==15||d[20]!==15||d[10]))result='禁止继续：停车证据不完整或有故障';
 const row={时间:new Date().toISOString(),来源:'WebUSB 只读',软件版本:s.version,候选:s.archive,固件提交:s.commit,ELF:s.elfHash,Flash:s.flashHash,ABI:d[1],能力:d[2],状态:['空闲','运行中','完成','故障锁定'][d[9]]||'未知',判定:result,请求:d[3],应答:d[8],原因:d[10],阶段:d[11],结果码:d[17],失能:d[18],零速:d[20],地址:d[21],'目标 mm':d[4],'目标 ms':d[5],'耗时 ms':d[12],'最长周期 ms':d[19],'目标 RPM':d[22],'锁存 RPM':d[23],'实测 RPM':''};
 ['左前','右前','左后','右后'].forEach((w,i)=>row[w+' mm']=(d[13+i]|0)/1000);
 return row;
}
async function readCandidate(cpu,archive,s){
 const {base,words}=archive;
 if((await cpu.readMem32(0x5c001000)&0xfff)!==0x483||await cpu.isHalted())throw Error('目标型号或运行状态不符');
 const actual=await blocks(cpu,0x08000000,new Uint32Array(words.length));
 if(!actual.every((v,i)=>v===words[i]))throw Error('板端 Flash 与候选不一致');
 const read=()=>blocks(cpu,base,new Uint32Array(24));
 const first=await read(),second=await read();
 if(!first.every((v,i)=>v===second[i]))throw Error('两次读回不一致');
 return decodeCandidate(first,s);
}
async function snapshot(){
 if(paired){
  const res=await fetch(`http://127.0.0.1:${port}/panel`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'snapshot',token,version:spec.version,archive:spec.archive,elfHash:spec.elfHash}),signal:AbortSignal.timeout(60000)});
  const r=await res.json();if(!res.ok)throw Error(r.error);
  if(r.ELF!==spec.elfHash||r.Flash!==spec.flashHash||r.ABI!==2||r.能力!==7||r.固件提交!==spec.commit)throw Error('配对端候选信息不符');
  return r;
 }
 if(!navigator.usb||!el('elf').files[0])throw Error('请使用 Edge / Chrome 并选择候选原件');
 const archive=await readArchive(el('elf').files[0],spec);
 const device=await navigator.usb.requestDevice({filters:[{vendorId:0xfaed,productId:0x4874}]});
 const timer=setTimeout(()=>device.close().catch(()=>{}),60000);
 try{
  const cpu=new DAPjs.CortexM(new DAPjs.WebUSB(device),1,500000);
  await cpu.connect();return await readCandidate(cpu,archive,spec);
 }finally{clearTimeout(timer);if(device.opened)await device.close()}
}
el('connect').onclick=async()=>{
 el('connect').disabled=true;el('state').textContent='正在核对 Flash 和控制块…';
 try{
  const row=await snapshot();historyRows.push(row);el('rows').replaceChildren();
  for(const [k,v] of Object.entries(row)){const tr=el('rows').insertRow();tr.insertCell().textContent=k;tr.insertCell().textContent=v}
  el('state').textContent=row.判定;el('save').disabled=false;
 }catch(e){el('state').textContent='未新增快照 · '+e.message}finally{el('connect').disabled=false}
};
el('save').onclick=()=>{
 const keys=Object.keys(historyRows[0]);
 const csv=[keys,...historyRows.map(r=>keys.map(k=>r[k]))].map(row=>row.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.download='H7-v1-rc1-'+Date.now()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
fetch('candidate.json',{cache:'no-store'}).then(r=>r.json()).then(s=>{
 if(!s.readOnly||s.archive!=='panel-fw-v1-rc1'||s.abi!==2||s.capabilities!==7||s.words!==24)throw Error('候选配置不符');
 spec=s;el('connect').disabled=false;el('state').textContent='尚未读取设备 · Flash '+s.flashHash.slice(0,12);
}).catch(e=>el('state').textContent=e.message);
