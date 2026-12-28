const ENTRIES_F4 = [
  { id: 'FSMC_NOR1', label: 'NOR/PSRAM 1' },
  { id: 'FSMC_NOR2', label: 'NOR/PSRAM 2' },
  { id: 'FSMC_NOR3', label: 'NOR/PSRAM 3' },
  { id: 'FSMC_NOR4', label: 'NOR/PSRAM 4' },
  { id: 'FSMC_NAND2', label: 'NAND 2' },
  { id: 'FSMC_NAND3', label: 'NAND 3' },
  { id: 'FSMC_CF', label: 'Compact Flash' },
  { id: 'FSMC_SDRAM1', label: 'SDRAM 1' },
  { id: 'FSMC_SDRAM2', label: 'SDRAM 2' },
];

const ENTRIES_F1 = [
  { id: 'FSMC_NOR1', label: 'NOR/PSRAM 1' },
  { id: 'FSMC_NOR2', label: 'NOR/PSRAM 2' },
  { id: 'FSMC_NOR3', label: 'NOR/PSRAM 3' },
  { id: 'FSMC_NOR4', label: 'NOR/PSRAM 4' },
  { id: 'FSMC_NAND2', label: 'NAND 2' },
  { id: 'FSMC_NAND3', label: 'NAND 3' },
  { id: 'FSMC_CF', label: 'PC Card' },
];

export function memoryEntries(pins: {candidates: string[]}[],family?:string) {
  const baseEntries = family?.startsWith('STM32F1') ? ENTRIES_F1 : ENTRIES_F4;
  const prefix = family?.startsWith('STM32F1') ? 'FSMC' : pins.some((pin) => pin.candidates.some((signal) => signal.startsWith('FMC_'))) ? 'FMC' : 'FSMC';
  const hasSignal = (signal: string) =>
    pins.some((pin) => pin.candidates.includes(signal.replace(/^FSMC/, prefix)));
  const entries = baseEntries.filter((entry) => {
    const nor = /^FSMC_NOR(\d)$/.exec(entry.id);
    if (nor) return hasSignal(`FSMC_NE${nor[1]}`);
    const nand = /^FSMC_NAND(\d)$/.exec(entry.id);
    if (nand) return hasSignal(`FSMC_NCE${nand[1]}`);
    const sdram = /^FSMC_SDRAM(\d)$/.exec(entry.id);
    if (sdram) return ['SDCLK','SDNRAS','SDNCAS','SDNWE','BA0','BA1',
      ...Array.from({length:12},(_,i)=>'A'+i),'SDCKE'+(Number(sdram[1])-1)]
      .every(name=>hasSignal('FSMC_'+name)) && hasSignal(`FSMC_SDNE${Number(sdram[1]) - 1}`);
    if (entry.id === 'FSMC_CF') {
      return (
        hasSignal('FSMC_NCE4_1') ||
        hasSignal('FSMC_NCE4_2') ||
        hasSignal('FSMC_NIORD') ||
        hasSignal('FSMC_NIOWR')
      );
    }
    return true;
  });
  return entries;
}
