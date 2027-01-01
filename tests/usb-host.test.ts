import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostHidHeader, mouseParser } from '../src/codegen/usbHost.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('OTG HID host', () => {
  it('defaults to boot, both interfaces and decoded events', () => {
    const header = hostHidHeader({});
    expect(header).toContain('STL_HID_REPORT 0');
    expect(header).toContain('STL_HID_MOUSE 1');
    expect(header).toContain('STL_HID_KEYBOARD 1');
    expect(header).toContain('STL_HID_RAW 0');
    expect(header).toContain('STL_HID_DECODE 1');
  });

  it.each(['FS','HS'])('F407 %s connects report protocol and callbacks to the host stack', async core => {
    const p = await loadProjectFile('tests/fixtures/STM32F407ZGTx.mgproj');
    const id = 'USB_OTG_'+core;
    p.pins = {
      [core==='FS'?'PA11':'PB14']:{signal:id+'_DM'},
      [core==='FS'?'PA12':'PB15']:{signal:id+'_DP'},
    };
    p.peripherals = {[id]:{mode:'Enabled',params:{usbRole:'host',hidProtocol:'report',hidInterfaces:'mouse',hidCallback:'both'}}};
    const r = await resolveProject(p);
    expect(r.diagnostics.filter(d=>d.severity==='error')).toEqual([]);
    const files = renderProject(r);
    const get = (name:string)=>files.find(f=>f.path.endsWith('/'+name))!.content;
    expect(get('stl_usb.c')).toContain('&STL_HID_cb');
    expect(get('stl_usb.h')).toContain('STL_HID_REPORT 1');
    expect(get('stl_usb.h')).toContain('STL_HID_KEYBOARD 0');
    expect(get('stl_usb.h')).toContain('STL_HID_RAW 1');
    expect(get('usbh_usr.c')).toContain('wIndex.w=a->iface');
    expect(get('usbh_usr.c')).toContain('USER CODE BEGIN HID_MOUSE_EVENT');
    expect(get('usbh_usr.c')).toContain('USER CODE BEGIN HID_RAW');
  });

  // Replay the receiver's 75-byte descriptor without requiring a board.
  it.skipIf(spawnSync('gcc',['--version']).status !== 0)('decodes mouse buttons, signed axes, report IDs and wheel', () => {
    const dir = mkdtempSync(join(tmpdir(),'hicode-hid-'));
    try {
      const source = `#include <assert.h>
#include <string.h>
#include <stdio.h>
${hostHidHeader({})}
${mouseParser}
int main(void) {
 uint8_t desc[]={5,1,9,2,161,1,9,1,161,0,5,9,25,1,41,5,21,0,37,1,149,5,117,1,129,2,149,1,117,3,129,3,5,1,9,48,9,49,22,0,128,38,255,127,117,16,149,2,129,6,9,56,21,129,37,127,117,8,149,1,129,6,5,12,10,56,2,149,1,117,8,129,6,192,192};
 MouseLayout m; STL_HID_Mouse a;
 assert(parseMouse(&m,desc,sizeof(desc)));
 for(int b=0;b<32;b++){
  uint8_t buf[]={b,0x7F,0xFF,0x22,0x01,0xFF,0};
  assert(decodeMouse(&m,buf,7,&a));
  assert(a.x==-129 && a.y==290 && a.wheel==-1 && a.buttons==b);
  assert(!decodeMouse(&m,buf,4,&a));
 }
 uint8_t packed[]={0x85,5,5,1,9,48,9,49,117,12,149,2,129,6};
 uint8_t dat[]={5,0xFF,0x1F,0};
 assert(parseMouse(&m,packed,sizeof(packed)));
 assert(decodeMouse(&m,dat,4,&a) && a.x==-1 && a.y==1);
 dat[0]=6;assert(!decodeMouse(&m,dat,4,&a));
 assert(!parseMouse(&m,packed,sizeof(packed)-1));
 puts("PASS 32 button masks, signed XY16/wheel, ID, packed XY12, short input");
}`;
      const file = join(dir,'mouse.c');
      const exe = join(dir,process.platform==='win32'?'mouse.exe':'mouse');
      writeFileSync(file,source);
      execFileSync('gcc',['-std=c99','-Wall','-Werror',file,'-o',exe]);
      expect(execFileSync(exe,{encoding:'utf8'})).toContain('PASS 32');
    } finally {
      rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
    }
  },15000);
});
