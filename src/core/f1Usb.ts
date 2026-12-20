export type UsbParams = Record<string, unknown>;
export function fsLayout(p: UsbParams) {
  const type = String(p.usbClass ?? 'hid');
  const cdc = type === 'cdc', custom = type === 'custom', keyboard = type === 'keyboard';
  const size = (v: unknown) => Math.min(64, Math.max(1, Math.floor(Number(v) || 64)));
  const tx = cdc ? 64 : custom ? size(p.reportIn) : keyboard ? 8 : 4;
  const rx = cdc ? 64 : custom ? size(p.reportOut) : 0;
  const ep0 = [8,16,32,64].includes(Number(p.ep0)) ? Number(p.ep0) : 64;
  const count = cdc ? 4 : 2;
  let used = count * 8;
  function allocate(address: string, kind: string, bytes: number) {
    const offset = used;
    const unit = bytes > 62 && address.endsWith('OUT') ? 32 : 2;
    used += Math.ceil(bytes / unit) * unit;
    return {address, kind, bytes, offset};
  }
  const rows = [allocate('EP0 OUT','Control',ep0), allocate('EP0 IN','Control',ep0),
    allocate('EP1 IN',cdc ? 'Bulk' : 'Interrupt',tx)];
  if (cdc) rows.push(allocate('EP2 IN','Interrupt',8));
  if (rx) rows.push(allocate(cdc ? 'EP3 OUT' : 'EP1 OUT',cdc ? 'Bulk' : 'Interrupt',rx));
  return {type, cdc, custom, keyboard, tx, rx, count, ep0, rows, used};
}
export function otgSignals(p: UsbParams) {
  return ['DM','DP', ...(p.vbusSensing !== false ? ['VBUS'] : []),
    ...(p.usbRole === 'otg' ? ['ID'] : []), ...(p.sofOutput ? ['SOF'] : [])].map(x => 'USB_OTG_FS_' + x);
}
export function usbConflict(id: string, enabled: (key:string)=>boolean) {
  return /STM32F103/.test(id) && enabled('USB') && (enabled('CAN') || enabled('CAN1'));
}

export function f4Signals(id: string, p: UsbParams) {
  const ulpi = id === 'USB_OTG_HS' && p.phy === 'ulpi';
  const signals = ulpi ? ['CK', 'STP', 'DIR', 'NXT', ...Array.from({length:8}, (_,i) => 'D'+i)].map(x=>'ULPI_'+x)
    : ['DM','DP', ...(p.vbusSensing ? ['VBUS'] : []), ...(p.sofOutput ? ['SOF'] : [])];
  return signals.map(x=>id+'_'+x);
}
