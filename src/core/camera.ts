type DcmiMode = 'embedded8' | 'external8' | 'external10' | 'external12' | 'external14';

export const MODES: { value: DcmiMode; label: string; width: string; sync: 'embedded' | 'external' }[] = [
  { value: 'embedded8', label: 'Slave 8 bits Embedded Synchro', width: '8', sync: 'embedded' },
  { value: 'external8', label: 'Slave 8 bits External Synchro', width: '8', sync: 'external' },
  { value: 'external10', label: 'Slave 10 bits External Synchro', width: '10', sync: 'external' },
  { value: 'external12', label: 'Slave 12 bits External Synchro', width: '12', sync: 'external' },
  { value: 'external14', label: 'Slave 14 bits External Synchro', width: '14', sync: 'external' },
];

export const cameraPins: Record<string, string> = {
    DCMI_PIXCLK: 'PA6', DCMI_HSYNC: 'PA4', DCMI_VSYNC: 'PB7',
    DCMI_D0: 'PC6', DCMI_D1: 'PC7', DCMI_D2: 'PC8', DCMI_D3: 'PC9',
    DCMI_D4: 'PE4', DCMI_D5: 'PB6', DCMI_D6: 'PE5', DCMI_D7: 'PE6',
    DCMI_D8: 'PC10', DCMI_D9: 'PC12', DCMI_D10: 'PB5', DCMI_D11: 'PD2',
    DCMI_D12: 'PF11', DCMI_D13: 'PG15',
  };
export function cameraMode(params: Record<string, unknown>) {
  const id = params.dcmiMode ?? (params.syncMode==='external' ? 'external'+String(params.dataWidth??8) : 'embedded8');
  const mode = MODES.find(m=>m.value===id);
  if (!mode) throw new Error('不支持的 DCMI 模式');
  return mode;
}
export function cameraSignals(params: Record<string, unknown>) {
  const mode = cameraMode(params);
  return ['DCMI_PIXCLK', ...(mode.sync==='external'?['DCMI_HSYNC','DCMI_VSYNC']:[]),
    ...Array.from({length:Number(mode.width)},(_,i)=>'DCMI_D'+i)];
}
