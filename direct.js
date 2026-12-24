'use strict';
// v0 只接受清单锁定的原件。装载段和 g_panel 地址从本地 ELF 解析。
async function readArchive(file,cfg){
 if(!file || file.size>16*1024*1024)throw Error('请选择归档 firmware.elf');
 const bytes=await file.arrayBuffer();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(cfg.archive!=='panel-fw-v0'||digest!==cfg.elfHash)throw Error('归档不匹配');
 const view=new DataView(bytes),u32=i=>view.getUint32(i,true),u16=i=>view.getUint16(i,true);
 const parts=[];let base=0,size=0;
 for(let i=0;i<u16(44);i++){
  const h=u32(28)+i*u16(42),n=u32(h+16);
  if(u32(h)!==1||!n)continue;
  if(u32(h+12)!==0x08000000+size||n%4||size+n>0x20000)throw Error('装载布局不符');
  parts.push(new Uint8Array(bytes,u32(h+4),n));size+=n;
 }
 const section=i=>u32(32)+i*u16(46);
 for(let i=0;i<u16(48);i++){
  const h=section(i);if(u32(h+4)!==2)continue;
  const strings=u32(section(u32(h+24))+16);
  for(let j=u32(h+16);j<u32(h+16)+u32(h+20);j+=16){
   if(u32(j+8)===88&&new TextDecoder().decode(new Uint8Array(bytes,strings+u32(j),8))==='g_panel\0')base=u32(j+4);
  }
 }
 if(!size||base<0x24000000||base+88>0x24050000||base%4)throw Error('缺少面板接口');
 const image=new Uint8Array(size);let offset=0;
 for(const part of parts){image.set(part,offset);offset+=part.length}
 return {base,words:new Uint32Array(image.buffer)};
}

// AHB-AP 在 1 KiB 边界可能回绕，分块重设地址。
async function blocks(cpu,address,words,write=false){
 for(let i=0;i<words.length;){
  const at=address+4*i,n=Math.min(words.length-i,256-((at>>>2)&255));
  if(write)await cpu.writeBlock(at,words.slice(i,i+n));
  else{
   const data=await cpu.readBlock(at,n);
   if(data.length!==n)throw Error('读回不完整');
   words.set(data,i);
  }
  i+=n;
 }
 return words;
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class UsbPanel{
 async close(){
  const device=this.device;this.device=null;this.cpu=null;this.seq=null;
  if(device?.opened)await device.close();
 }
 async state(idle=false){
  const d=await blocks(this.cpu,this.base,new Uint32Array(22));
  if(d[0]!==0x504e4c31||d[1]!==1||d[2]!==3)throw Error('签名、版本或能力不符');
  if(idle&&(d[3]!==d[8]||!(d[9]===0||d[9]===2&&d[18]===15&&d[20]===15)))throw Error('忙或停车证据不足');
  return d;
 }
 async open(action,args,cfg,file){
  if(!navigator.usb||!file)throw Error('请用 Edge / Chrome 并选择队内归档');
  if(!this.device)this.device=await navigator.usb.requestDevice({filters:[{vendorId:0xfaed,productId:0x4874}]});
  const {base,words}=await readArchive(file,cfg);this.base=base;
  if(!this.cpu){
   const transport=new DAPjs.WebUSB(this.device);
   const read=transport.read.bind(transport);
   transport.read=async()=>{
    const timer=setTimeout(()=>this.device?.close().catch(()=>{}),3000);
    try{return await read()}finally{clearTimeout(timer)}
   };
   this.cpu=new DAPjs.CortexM(transport,1,500000);await this.cpu.connect();
  }
  const cpu=this.cpu;
  if((await cpu.readMem32(0x5c001000)&0xfff)!==0x483||await cpu.isHalted())throw Error('目标型号或运行状态不符');
  const matches=async()=>{
   const actual=await blocks(cpu,0x08000000,new Uint32Array(words.length));
   return actual.every((v,i)=>v===words[i]);
  };
  const same=await matches();
  if(!same&&action==='connect')throw Error('板端固件不一致');
  const d=await this.state(true);
  if(action==='connect'){this.seq=d[8];return {seq:this.seq,build:cfg.build}}
  if(same)return {status:'固件一致，跳过烧录。请重新连接'};
  if(document.hidden||!confirm(`${args.mode} · ${cfg.archive} · 确认对应 H723，四轮静止悬空、电机断电、主控供电稳定？将擦写首扇区并复位。`))return {status:'已取消'};
  if((await this.state(true))[8]!==d[8])throw Error('设备状态变化');
  await programH723(cpu,words,matches);
  await this.state(true);return {status:'烧录并读回一致，请重新连接'};
 }
 async request(action,args,cfg,file){
  if(cfg.series!=='v0.x'||'rpm' in args||('module' in args&&args.module!=='四轮直行'))throw Error('仅允许 v0 固定速度');
  try{
   if(action==='connect'||action==='sync'){
    if(args.module!=='四轮直行'||action==='sync'&&!Object.hasOwn(cfg.modules[0].modes,args.mode))throw Error('模式不支持');
    const result=await this.open(action,args,cfg,file);
    if(action==='sync')await this.close();return result;
   }
   if(!this.cpu||args.seq!==this.seq)throw Error('请重新连接');
   const write=(index,v)=>this.cpu.writeMem32(this.base+index*4,v);
   if(action==='start'){
    const {value,mode}=args,dist=mode==='距离 mm';
    const d=await this.state(true);
    if(d[8]!==this.seq||this.seq===0xffffffff||!Number.isInteger(value)||
       !(dist?value>=20&&value<=600:mode==='时长 ms'&&value>=500&&value<=14000))throw Error('序号或目标无效');
    await write(4,dist?value:0);await write(5,dist?0:value);
    if(document.hidden||cancel)throw Error('已取消启动');
    this.pulse=d[6];this.stop=false;this.begin=this.last=performance.now();
    await write(3,++this.seq);return {seq:this.seq};
   }
   const d=await this.state(),now=performance.now();
   if(d[3]!==this.seq||now-this.begin>23000)throw Error('设备重启或超时');
   if((action==='stop'||document.hidden||cancel||now-this.last>350)&&!this.stop){await write(7,this.seq);this.stop=true}
   this.last=now;
   if(d[8]!==this.seq)return {done:false,data:{状态:'等待接单'},stopping:this.stop};
   if(![1,2,3].includes(d[9])||d[9]===2&&(d[18]!==15||d[20]!==15))throw Error('状态或停车证据异常');
   if(d[9]===1&&!this.stop)await write(6,this.pulse=(this.pulse+1)>>>0);
   const data={状态:['',this.stop?'正在中止':'运行','完成','故障锁定'][d[9]],序号:this.seq,原因码:d[10],阶段:d[11],'耗时 ms':d[12],结果码:d[17],失能位图:d[18],'最长周期 ms':d[19],零速位图:d[20],地址:d[21]};
   wheels.forEach((w,i)=>data[w+' mm']=(d[13+i]|0)/1000);
   return {done:d[9]!==1,data,stopping:this.stop};
  }catch(e){await this.close();throw e}
 }
}
const usbPanel=new UsbPanel();
