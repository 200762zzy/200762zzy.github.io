'use strict';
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
