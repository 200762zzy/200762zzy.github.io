/* pyOCD 0.47.0 target_STM32H723xx.py，仅提取指令表，见 pyocd-LICENSE.txt
# pyOCD debugger
# Copyright (c) 2023 David van Rijn
# Copyright (c) 2026 Arm Limited
# SPDX-License-Identifier: Apache-2.0
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

*/
const flashCode=new Uint32Array([
        0xe7fdbe00,
        0x4603b510, 0x00def44f, 0x60e04c7f, 0x487ebf00, 0xf0006900, 0x28000004, 0x487cd1f9, 0x60604c7a,
        0x6060487b, 0xbd102000, 0x48774601, 0xf04068c0, 0x4a750001, 0x200060d0, 0xbf004770, 0x69004872,
        0x0001f000, 0xd1f92800, 0x486fbf00, 0xf0006900, 0x28000001, 0x486cd1f9, 0xf02068c0, 0x496a0030,
        0x460860c8, 0xf04068c0, 0x60c80008, 0x68c04608, 0x0080f040, 0xbf0060c8, 0x69004863, 0x0001f000,
        0xd1f92800, 0x68c04860, 0x0008f020, 0x60c8495e, 0x47702000, 0xf3c14601, 0xf1b14243, 0xd3376f00,
        0x6f01f1b1, 0xbf00d234, 0x69004857, 0x0004f000, 0xd1f92800, 0x68c04854, 0x60e0f420, 0x60d84b52,
        0x68c04618, 0x7330f647, 0x4b4f4398, 0x461860d8, 0x230468c0, 0x2302ea43, 0x4b4b4318, 0x461860d8,
        0xf04068c0, 0x60d80080, 0x4847bf00, 0xf0006900, 0x28000004, 0x4844d1f9, 0xf02068c0, 0x4b420004,
        0x461860d8, 0xf4006900, 0xb1080080, 0x47702001, 0xe7fc2000, 0x4603b5f0, 0x461c4616, 0x22004635,
        0x6f00f1b3, 0xf1b3d310, 0xd20d6f01, 0x4836bf00, 0xf0006900, 0x28000004, 0xbf00d1f9, 0x69004832,
        0x0001f000, 0xd1f92800, 0x00def44f, 0x60f84f2e, 0xf1b3e056, 0xd3536f00, 0x6f01f1b3, 0x482ad250,
        0xf64768c0, 0x43b87730, 0x60f84f27, 0x60f82002, 0xd30c2920, 0xe0062200, 0xf855686f, 0x60670b08,
        0x0b08f844, 0x2a041c52, 0x3920dbf6, 0x4620e017, 0x2200462f, 0xf817e004, 0xf800cb01, 0x1c52cb01,
        0xd3f8428a, 0xe0042200, 0x0cfff04f, 0xcb01f800, 0xf1c11c52, 0x45940c20, 0x2100d8f6, 0xbf00bf00,
        0x69004811, 0x0004f000, 0xd1f92800, 0x480ebf00, 0xf0006900, 0x28000001, 0x480bd1f9, 0xf4006900,
        0xb9683080, 0x6f00f1b3, 0xf1b3d308, 0xd2056f01, 0x68c04805, 0x0002f020, 0x60f84f03, 0xbdf02001,
        0xd1a62900, 0xe7fa2000, 0x52002000, 0x45670123, 0xcdef89ab, 0x00000000
    ]);
// pyOCD H723 算法约定：DTCM 入口、栈、静态基址和 1 KiB 页缓冲。只擦写首扇区。
async function programH723(cpu,words,matches){
 const ram=0x20000000,flash=0x08000000,buf=ram+0x220;
 if(!words.length||words.byteLength>0x20000)throw Error('超出首扇区');
 await cpu.halt(true,2000);
 await cpu.writeMem32(0xe000edfc,1);
 await cpu.writeMem32(0xe000ed0c,0x05fa0004);
 await delay(150);
 if(!await cpu.isHalted())throw Error('未进入复位停机状态');
 await cpu.writeMem32(0xe000edfc,0);
 await blocks(cpu,ram,flashCode,true);
 const check=await blocks(cpu,ram,new Uint32Array(flashCode.length));
 if(!check.every((v,i)=>v===flashCode[i]))throw Error('烧录算法装载失败');
 async function call(offset,...args){
  for(const [reg,v] of [[13,ram+0x1a20],[9,ram+0x218],[14,ram+1],[16,0x01000000],[15,ram+offset],...args.entries()])await cpu.writeCoreRegister(reg,v);
  await cpu.resume(false);
  const start=performance.now();
  while(!await cpu.isHalted()){
   if(performance.now()-start>12000)throw Error('烧录超时');
   await delay(5);
  }
  if(await cpu.readCoreRegister(0)!==0||await cpu.readCoreRegister(15)!==ram)throw Error('烧录算法返回异常');
 }
 await call(5,flash,0,1);await call(0x99,flash);await call(0x2d,1);
 await call(5,flash,0,2);
 for(let i=0;i<words.length;i+=256){
  const page=new Uint32Array(256).fill(0xffffffff);page.set(words.slice(i,i+256));
  await blocks(cpu,buf,page,true);await call(0x119,flash+4*i,1024,buf);
 }
 await call(0x2d,2);
 if(!await matches())throw Error('烧录读回失败，保持电机断电');
 await cpu.softReset();await delay(1000);
 if(await cpu.isHalted()||!await matches())throw Error('复位检查失败');
}
