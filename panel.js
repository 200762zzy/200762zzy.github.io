'use strict';
const $=id=>document.getElementById(id), wheels=['左前','右前','左后','右后'], ids=['lf','rf','lr','rr'];
const pair=new URLSearchParams(location.hash.slice(1)), port=pair.get('port'), token=pair.get('key');
const paired=!!(port && /^\d{4,5}$/.test(port) && /^[a-f0-9]{64}$/.test(token));
if(location.hash)history.replaceState(null,'',location.pathname);
let direct=false;
let real=paired,pending=false;
let firmware='模拟',cfg,mod,busy=false,ready=!real,cancel=false,seq=0;
const historyRows=[];
const say=text=>$('state').textContent=text;
function controls(){
 for(const id of ['module','mode','value','connect','csv','sync','transport','release','elf','rpm']) $(id).disabled=busy||pending;
 $('csv').disabled=busy||!historyRows.length;
 $('run').disabled=busy||pending||!ready;
 $('stop').disabled=!busy;
 $('usb').hidden=!direct;
 $('release').hidden=!usbPanel.device;
 $('elf').disabled=busy||pending||!!usbPanel.device;
 $('help').hidden=!real||direct||paired;
 $('connect').hidden=!real||ready||(!direct&&!paired);
 $('sync').hidden=!real||(!direct&&!paired)||!mod.hardware;
 $('sync').textContent='同步烧录 · '+cfg.archive;
 if(real&&!direct&&!paired)$('run').disabled=true;
}
function range(){
 const bounds=mod.modes[$('mode').value]; $('param').hidden=!bounds;
 if(bounds){const [min,max]=bounds;Object.assign($('value'),{min,max,value:min});$('limit').textContent=`${min} – ${max}`}
}
function choose(){
 mod=available()[$('module').selectedIndex];const list=Object.keys(mod.modes);$('rpmField').hidden=!mod.trial;$('rpm').value=10;if(!real)ready=true;
 $('mode').replaceChildren(...(list.length?list:['只读']).map(x=>new Option(x,x)));
 $('run').textContent=real?'实车启动一次':list.length?'开始模拟':'模拟采集';range();controls();
}
async function request(action,args={}){
 if(direct)return usbPanel.request(action,args,cfg,$('elf').files[0]);
 const res=await fetch(`http://127.0.0.1:${port}/panel`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,version:cfg.version,...args}),signal:AbortSignal.timeout(action==='sync'?300000:action==='connect'?30000:1500)});
 const data=await res.json();if(!res.ok)throw Error(data.error||'本机服务拒绝连接');return data;
}
const colors=['#128d85','#dd8434','#6486ed','#c85cab'];
let samples=[];
$('theme').onclick=()=>{document.body.classList.toggle('night');localStorage.setItem('h7-theme',document.body.className)};
if(localStorage.getItem('h7-theme')==='night')document.body.classList.add('night');
wheels.forEach((name,i)=>{const item=document.createElement('span');item.textContent=name;item.style.borderColor=colors[i];$('legend').append(item)});
function graph(data){
 const ctx=$('plot').getContext('2d');ctx.clearRect(0,0,960,184);
 if(data.状态==='准备中'){samples=[];$('spread').textContent='轮差 —'}
 const values=wheels.map(w=>data[w+' mm']);
 if(values.every(Number.isFinite)){
   samples.push([data['耗时 ms'],...values]);$('spread').textContent='轮差 '+(Math.max(...values)-Math.min(...values)).toFixed(2)+' mm';
 }
 const top=Math.max(10,...samples.flatMap(row=>row.slice(1))),end=Math.max(1000,samples.at(-1)?.[0]||0);
 ctx.font='14px system-ui';ctx.fillStyle='#8195a2';ctx.strokeStyle='#8295a340';ctx.lineWidth=1;
 for(let i=0;i<=4;i++){const y=150-33*i;ctx.fillText((top*i/4).toFixed(1),0,y+5);ctx.beginPath();ctx.moveTo(56,y);ctx.lineTo(934,y);ctx.stroke();ctx.fillText((end*i/4000).toFixed(1)+'s',48+218*i,177)}
 colors.forEach((color,i)=>{ctx.strokeStyle=color;ctx.lineWidth=3;ctx.setLineDash([7,21]);ctx.lineDashOffset=i*7;ctx.beginPath();samples.forEach(row=>ctx.lineTo(56+878*row[0]/end,150-132*row[i+1]/top));ctx.stroke()});ctx.setLineDash([]);
}
graph({});
function show(data,ratio){graph(data);ids.forEach((id,i)=>$(id).textContent=data[wheels[i]+' mm']??'—');$('bar').value=Math.min(1,ratio);say(data.状态+' · '+(data['耗时 ms']??0)+' ms')}
function compareRows(){
 const groups=new Map();
 for(const r of historyRows){
  if(!r['目标 RPM'])continue;
  const key=`${r.来源} · ${r.目标} · ${r['目标 RPM']} RPM`;
  if(!groups.has(key))groups.set(key,[]);
  if(r.状态!=='完成'||r['目标 RPM']!==r['锁存 RPM']||!['','否'].includes((r['卡线（是/否）']||'').trim())||r.异常说明?.includes('卡线'))continue;
  const a=['实测距离 mm','车头右偏 mm','车尾右偏 mm'].map(k=>r[k]?.trim());
  if(a.some(x=>!x||!Number.isFinite(Number(x))))continue;
  const [x,h,t]=a.map(Number),mid=(h+t)/2;
  if(x>=0)groups.get(key).push([mid,Math.abs(mid),h-t,r.模式==='距离 mm'?x-r.目标值:null]);
 }
 $('comparison').hidden=!groups.size;
 $('stats').textContent=[...groups].sort().map(([k,g])=>{
  const means=[0,1,2,3].map(i=>g[0]?.[i]==null?'—':(g.reduce((a,b)=>a+b[i],0)/g.length).toFixed(2));
  return `${k} · 有效 ${g.length} 趟 · ${means.join(' / ')}`;
 }).join('\n');
}
function record(row,fields){
 for(const field of fields)row[field]??='';
 historyRows.push(row);$('count').textContent=historyRows.length+' 次 · 完成 '+historyRows.filter(x=>x.状态.includes('完成')).length+' 次';const tr=$('rows').insertRow(0);
 for(const key of ['时间','来源','模块','目标'])tr.insertCell().textContent=row[key];
 tr.insertCell().textContent=row['目标 RPM']?`${row['目标 RPM']} / ${row['锁存 RPM']}`:'—';tr.insertCell().textContent=row.状态;
 const btn=document.createElement('button');btn.textContent='补录';tr.insertCell().append(btn);
 const cells=fields.map(()=>tr.insertCell());
 if(fields.length===1)cells[0].colSpan=4;
 if(fields.length<5)tr.insertCell().textContent='—';compareRows();
 const render=()=>cells.forEach((cell,i)=>cell.textContent=row[fields[i]]||'—');render();
 const wheelText=wheels.map(w=>row[w+' mm']??'—').join(' / ');
 tr.insertCell().textContent=wheelText;
 btn.onclick=()=>{if(busy)return;const form=$('manual');form.hidden=false;form.replaceChildren(`记录 ${row.时间} · ${row.目标} · 轮程 ${wheelText} mm`,document.createElement('br'));
 for(const name of fields){const label=document.createElement('label'),input=document.createElement('input');label.textContent=name;input.name=name;input.value=row[name]??'';label.append(input);form.append(label)}
 const save=document.createElement('button');save.textContent='保存补录';form.append(save);form.onsubmit=e=>{e.preventDefault();Object.assign(row,Object.fromEntries(new FormData(form)));render();compareRows();form.hidden=true;btn.textContent='修改'};};
}
async function run(){
 if(busy||pending||!ready)return;const mode=$('mode').value,value=Number($('value').value);
 if(mod.modes[mode]&&!$('value').reportValidity())return;
 const rpm=Number($('rpm').value),v=80*Math.PI*rpm/60000;
 if(mod.trial&&(real||!$('rpm').reportValidity()||!Number.isInteger(rpm)||mode==='时长 ms'&&v*value>600)){
  say('仅模拟，轮速 10～20 整数 RPM，预计行程不得超过 600 mm');return;
 }
 if(real&&!confirm(`确认四轮悬空、可立即断电，执行一次 ${value} ${mode}？`))return;
 busy=true;cancel=false;controls();$('manual').hidden=true;let data={状态:'准备中'};show(data,0);
 const duration=mode==='距离 mm'?(mod.trial?value/v:value*24):value;
 const limit=mode==='距离 mm'?Math.ceil(1.25*duration)+500:duration+200;
 try{
 if(real){const result=await request('start',{mode,value,seq});seq=result.seq}
 const begin=performance.now();let sent=false,last=begin;
 while(true){
 if(real){const r=await request(cancel&&!sent?'stop':'poll',{seq});sent=cancel&&r.stopping;data=r.data;show(data,(data['耗时 ms']||0)/duration);if(r.done){if(data.状态!=='完成')ready=false;break}}
 else if(mod.trial){
  const now=performance.now(),ms=Math.floor(now-begin),mm=Math.min(600,v*Math.min(ms,duration));
  const fault=cancel?'已中止':ms>=limit||now-last>=450?'超时':wheels.some(w=>data[w+' mm']<0||data[w+' mm']>mm+v*200)?'轮程异常':'';
  last=now;
  const done=!!fault||ms>=duration;
  data={状态:fault||(done?'完成':'模拟中'),'耗时 ms':ms,零速位图:done?15:0,失能位图:done?15:0};
  for(const w of wheels)data[w+' mm']=+mm.toFixed(3);
  show(data,ms/duration);
  if(fault){ready=false;say(fault+' · 模拟锁定，请重新选择模块')}
  if(done)break;
 }
 else if(!mod.modes[mode]){data={状态:'示例采集完成',示例数值:42};show(data,1);break}
 else{const ms=Math.min(Math.round(performance.now()-begin),duration);data={状态:cancel?'已中止':ms===duration?'完成':'模拟中','耗时 ms':ms};for(const w of wheels)data[w+' mm']=+(ms/24).toFixed(3);show(data,ms/duration);if(cancel||ms===duration)break}
 await new Promise(resolve=>setTimeout(resolve,60));
 }
 }catch(e){ready=false;data.状态='状态未知，请立即检查停车并按需断电：'+e.message;say(data.状态)}
 finally{record({时间:new Date().toLocaleString(),来源:$('source').textContent,模块:mod.name,目标:mod.modes[mode]?`${value} ${mode}`:'只读',版本:cfg.version,固件系列:cfg.series,固件标识:firmware,...(mod.trial?{模式:mode,目标值:value,'目标 RPM':rpm,'锁存 RPM':rpm,'实测 RPM':'',固件系列:'v1 草案',固件标识:'模拟 ABI 2 / 0x07'}:{}),...data},mod.manual);busy=false;controls()}
}
$('sync').onclick=async()=>{
 if(!real||(!direct&&!paired)||busy||pending||document.hidden)return;
 pending=true;ready=false;controls();say('请检查确认框，操作完成前请勿断电');
 try{const r=await request('sync',{module:mod.name,mode:$('mode').value});say(r.status)}
 catch(e){say((direct?'同步未完成，保持电机断电，检查设备 · ':'同步未确认完成，请检查本机面板版本和设备，勿重复操作 · ')+e.message)}
 finally{pending=false;controls()}
};
$('connect').onclick=async()=>{if(busy||pending||(!direct&&!paired)||!real)return;pending=true;controls();say('正在校验设备和固件…');try{const r=await request('connect',{module:mod.name});seq=r.seq;firmware=r.build;ready=true;say('已连接 · 固件 '+r.build+' · 等待单次操作')}catch(e){say('连接失败：'+e.message+(direct?'。检查 USB 授权、归档及供电。':'。检查本机面板及浏览器本地网络权限。'))}pending=false;controls()};
navigator.usb?.addEventListener('disconnect',e=>{
 if(usbPanel.device!==e.device)return;
 ready=false;cancel=true;usbPanel.close().catch(()=>{});controls();say('USB 已断开，请核实停车并按需断电');
});
$('run').onclick=run;$('stop').onclick=()=>{cancel=true};document.addEventListener('keydown',e=>{if(e.key==='Escape')cancel=true});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&busy)cancel=true});
$('csv').onclick=()=>{const keys=[...new Set(historyRows.flatMap(Object.keys))];const cell=x=>{let s=String(x??'');if(typeof x==='string'&&!/^[+-]?[0-9]+(?:[.][0-9]+)?$/.test(s)&&/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};const csv=[keys,...historyRows.map(r=>keys.map(k=>r[k]))].map(r=>r.map(cell).join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.download='H7-'+Date.now()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
function available(){return cfg.modules.filter(m=>!real||m.hardware)}
$('release').onclick=async()=>{
 pending=true;ready=false;controls();try{await usbPanel.close();say('已断开 USB')}finally{pending=false;controls()}
};
function switchSource(){
 if(usbPanel.device){$('transport').selectedIndex=1;say('请先断开 USB');return}
 direct=$('transport').selectedIndex===1;
 real=$('transport').selectedIndex!==0;ready=!real;firmware='模拟';
 $('source').textContent=direct?'无线 DAP · 直连':real?(paired?'无线 DAP · 已配对':'无线 DAP · 待配对'):'离线模拟';
 $('source').className=real?'real':'';
 $('module').replaceChildren(...available().map(m=>new Option(m.name,m.name)));
 choose();show({状态:'准备中'},0);say(direct?'选择归档并授权 Horco 接收器':real?(paired?'请连接或同步烧录，保持四轮悬空':'请按说明配对本机面板'):'模拟模式 · 不会控制实车');
}
fetch('panel.json',{cache:'no-store'}).then(r=>r.json()).then(c=>{
 cfg=c;$('ver').textContent='v'+c.version+' · 固件 '+c.series;
 ids.forEach((id,i)=>$(id).dataset.name=wheels[i]);
 $('transport').selectedIndex=paired?2:0;$('transport').onchange=switchSource;
 $('module').onchange=choose;$('mode').onchange=range;switchSource();
}).catch(()=>say('配置读取失败，请刷新页面'));
