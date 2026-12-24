'use strict';
// v0 和 v1 候选 只接受清单锁定的原件。装载段和 g_panel 地址从本地 ELF 解析。
async function readArchive(file,cfg){
 if(!file || file.size>16*1024*1024)throw Error('请选择归档 firmware.elf');
 const bytes=await file.arrayBuffer();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const candidate=cfg.archive==='panel-fw-v1-rc1'&&cfg.readOnly===true;
 if((!candidate&&cfg.archive!=='panel-fw-v0')||digest!==cfg.elfHash)throw Error('归档不匹配');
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
   if(u32(j+8)===(candidate?96:88)&&new TextDecoder().decode(new Uint8Array(bytes,strings+u32(j),8))==='g_panel\0')base=u32(j+4);
  }
 }
 if(!size||base<0x24000000||base+(candidate?96:88)>0x24050000||base%4)throw Error('缺少面板接口');
 const image=new Uint8Array(size);let offset=0;
 for(const part of parts){image.set(part,offset);offset+=part.length}
 if(candidate){
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',image)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==cfg.flashHash||base!==0x24001ff8)throw Error('Flash 摘要或布局不符');
 }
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
