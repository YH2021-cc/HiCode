import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { f4Signals } from '../src/core/f1Usb.js';

async function usbProject(id: string, params: Record<string, unknown>) {
  const project = await loadProjectFile(id === 'USB'
    ? 'workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj'
    : 'workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
  project.peripherals = { [id]: { mode: 'Enabled', params } };
  const [dm, dp] = id === 'USB_OTG_HS' ? ['PB14', 'PB15'] as const : ['PA11', 'PA12'] as const;
  project.pins = { [dm]: { signal: id+'_DM' }, [dp]: { signal: id+'_DP' } };
  return project;
}

describe('SPL USB device and host generation', () => {
  it.each(['USB', 'USB_OTG_FS', 'USB_OTG_HS'])('%s shares CDC queue and resets transfers', async id => {
    const project = await usbProject(id, { usbClass: 'cdc', baudRate: 9600 });
    const r = await resolveProject(project);
    expect(r.diagnostics.filter(x=>x.severity==='error')).toEqual([]);
    const files = renderProject(r);
    const get = (name:string) => files.find(x=>x.path.endsWith('/'+name))?.content ?? '';
    const source = get(id==='USB'?'usb_endp.c':'stl_usb.c');
    expect(source).toContain('USB_SendEndpoint(USB_LastReport, 0)');
    expect(source).toContain('USB_InComplete();');
    expect(source).toContain('USB_ReadPacket(');
    expect(source).toContain('Runs in USB IRQ context');
    expect(get('stl_usb.h')).toContain('Copy before returning');
    expect(get('stl_usb.h')).toContain('USB_CDC_LINE_CODING 128, 37, 0, 0');
    expect(get(id==='USB'?'usb_prop.c':'usbd_usr.c')).toContain('USB_ResetTransfers();');
    if (id==='USB_OTG_HS') {
      expect(get('usb_conf.h')).toContain('USB_OTG_EMBEDDED_PHY_ENABLED');
      expect(get('usb_bsp.c')).toContain('GPIO_AF_OTG2_FS');
      expect(get('usb_bsp.c')).not.toContain('OTG_HS_ULPI');
    }
  });

  it('routes host VBUS sensing separately from power switching', async () => {
    const project = await usbProject('USB_OTG_FS', { usbRole:'host', vbusSensing:true });
    project.pins!.PA9 = {signal:'USB_OTG_FS_VBUS'};
    const files = renderProject(await resolveProject(project));
    const bsp = files.find(x=>x.path.endsWith('/usb_bsp.c'))!.content;
    expect(bsp).toContain('GPIO_Mode_IN');
    expect(bsp).not.toContain('GPIO_Mode_OUT');
    expect(bsp).not.toContain('GPIO_SetBits(GPIOA, GPIO_Pin_9)');
    const host = files.find(x=>x.path.endsWith('/usbh_usr.c'))!.content;
    expect(host).toContain('USR_KEYBRD_ProcessData');
    expect(host).toContain('HiCode host poll loop');
    expect(host).toContain('keyboard decoder hook');
    expect(host).toContain('USR_MOUSE_ProcessData');
  });

  it('rejects an incomplete ULPI bus and two simultaneous stacks', async () => {
    expect(f4Signals('USB_OTG_HS',{phy:'ulpi'})).toHaveLength(12);
    const project = await usbProject('USB_OTG_HS', {phy:'ulpi'});
    project.peripherals!.USB_OTG_FS = { mode:'Enabled' };
    const codes = (await resolveProject(project)).diagnostics.map(x=>x.code);
    expect(codes).toContain('USB_MULTIPLE');
    expect(codes).toContain('USB_PINS');
  });

  it('does not start USB when middleware is off', async () => {
    const project = await usbProject('USB_OTG_FS', {stackEnabled:false,usbRole:'host'});
    const files = renderProject(await resolveProject(project));
    expect(files.find(x=>x.path.endsWith('/main.c'))!.content).not.toMatch(/STL_USB_(Init|Process)\(/);
  });
});
