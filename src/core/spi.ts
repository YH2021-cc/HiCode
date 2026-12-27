export const SPI_DEFAULTS = {
  spiMode: 'full-master',
  dataSize: '8',
  cpol: 'low',
  cpha: '1edge',
  nss: 'soft',
  baudRatePrescaler: '2',
  firstBit: 'msb',
  crc: false,
  crcPolynomial: 7,
  tiMode: false,
  ssOutput: false,
  i2sStandard: 'philips',
  i2sDataFormat: '16',
  i2sMclk: false,
  i2sAudioFreq: 8000,
  i2sCpol: 'low',
};

export const SPI_MODES = [
  { value: 'full-master', label: 'Full-Duplex Master' },
  { value: 'full-slave', label: 'Full-Duplex Slave' },
  { value: 'half-master', label: 'Half-Duplex Master' },
  { value: 'half-slave', label: 'Half-Duplex Slave' },
  { value: 'rx-master', label: 'Receive Only Master' },
  { value: 'rx-slave', label: 'Receive Only Slave' },
  { value: 'tx-master', label: 'Transmit Only Master' },
  { value: 'tx-slave', label: 'Transmit Only Slave' },
];

export const I2S_DEFAULTS = {
  i2sMode: 'half-tx-master',
  standard: 'philips',
  dataFormat: '16-16',
  mclk: false,
  audioFreq: 8000,
  audioCustom: false,
  cpol: 'low',
};

export const AUDIO_FREQS = [192000, 96000, 48000, 44100, 32000, 22050, 16000, 11025, 8000];

export const DATA_FORMATS: Record<string, { label: string; macro: string; frameBits: number }> = {
  '16-16': { label: '16 Bits Data on 16 Bits Frame', macro: 'I2S_DataFormat_16b', frameBits: 16 },
  '16-32': { label: '16 Bits Data on 32 Bits Frame', macro: 'I2S_DataFormat_16bextended', frameBits: 32 },
  '24-32': { label: '24 Bits Data on 32 Bits Frame', macro: 'I2S_DataFormat_24b', frameBits: 32 },
  '32-32': { label: '32 Bits Data on 32 Bits Frame', macro: 'I2S_DataFormat_32b', frameBits: 32 },
};

export const STANDARD_LABELS: Record<string, string> = {
  philips: 'I2S Philips',
  msb: 'MSB First (Left Justified)',
  lsb: 'LSB First (Right Justified)',
  'pcm-short': 'PCM with Short Synchro Frame',
  'pcm-long': 'PCM with Long Synchro Frame',
};

export const MODE_LABELS: Record<string, string> = {
  'half-tx-master': 'Half-Duplex Transmit Only Master',
  'half-rx-master': 'Half-Duplex Receive Only Master',
  'half-tx-slave': 'Half-Duplex Transmit Only Slave',
  'half-rx-slave': 'Half-Duplex Receive Only Slave',
};

export const realAudioFreq = (sysclk: number, params: Record<string, unknown>) => {
  const target = Math.max(1, Number(params.audioFreq) || 8000);
  const frame = DATA_FORMATS[String(params.dataFormat)]?.frameBits ?? 16;
  const packetlength = frame === 16 ? 1 : 2;
  const mclk = Boolean(params.mclk);
  const source = sysclk || 72000000;
  const scaled = Math.floor(source / (mclk ? 256 : 32 * packetlength));
  const tmp = Math.floor((Math.floor(scaled * 10 / target) + 5) / 10);
  let i2sdiv = Math.floor(tmp / 2);
  let i2sodd = tmp & 1;
  if (i2sdiv < 2 || i2sdiv > 0xff) { i2sdiv = 2; i2sodd = 0; }
  const mclkDiv = mclk ? (frame === 16 ? 8 : 4) : 1;
  return source / (frame * 2 * (2 * i2sdiv + i2sodd) * mclkDiv);
};

export const SPI_DIVISORS = ['2', '4', '8', '16', '32', '64', '128', '256'];

type Params = Record<string, unknown>;

// Older projects used separate mode and direction fields. Keep their one-wire RX
// distinct from the UI's receive-only mode, which uses the second data line.
export function spiParams(raw: Params = {}) {
  const legacy = raw.spiMode == null;
  const role = raw.mode === 'slave' ? 'slave' : 'master';
  const kind = raw.direction === 'rx' ? 'half' : raw.direction === 'tx' ? 'tx' : 'full';
  const spiMode = String(raw.spiMode ?? (kind + '-' + role));
  const slave = spiMode.endsWith('-slave');
  const prescaler = String(raw.baudRatePrescaler ?? raw.prescaler ?? '2');
  const nss = raw.nss === 'hard' || raw.nss === 'hardware' ? 'hard' : 'soft';
  const oneWireRx = spiMode.startsWith('half-') && Boolean(raw.oneWireRx ?? (legacy && raw.direction === 'rx'));
  const direction = oneWireRx ? '1Line_Rx' : spiMode.startsWith('rx-') ? '2Lines_RxOnly'
    : /^(half|tx)-/.test(spiMode) ? '1Line_Tx' : '2Lines_FullDuplex';
  return {
    ...SPI_DEFAULTS, ...raw, spiMode, slave, direction, oneWireRx, nss,
    dataSize: String(raw.dataSize ?? 8),
    baudRatePrescaler: SPI_DIVISORS.includes(prescaler) ? prescaler : '2',
    ssOutput: !slave && nss === 'hard' && !!raw.ssOutput,
  };
}

export function i2sParams(raw: Params = {}) {
  const i2sMode = String(raw.i2sMode ?? I2S_DEFAULTS.i2sMode).replace(/^(master|slave)-(rx|tx)$/, 'half-$2-$1');
  const slave = i2sMode.endsWith('-slave');
  return { ...I2S_DEFAULTS, ...raw, i2sMode, slave, mclk: !slave && !!raw.mclk };
}

export function busSignals(instance: string, raw: Params = {}) {
  if (instance.startsWith('I2S') || String(raw.spiMode).startsWith('i2s')) {
    const mclk = instance.startsWith('I2S') ? i2sParams(raw).mclk : raw.i2sMclk;
    return ['CK', 'WS', 'SD', ...(mclk ? ['MCK'] : [])];
  }
  const p = spiParams(raw);
  const data = p.direction === '2Lines_FullDuplex' ? ['MISO', 'MOSI']
    : [(p.direction === '2Lines_RxOnly') !== p.slave ? 'MISO' : 'MOSI'];
  return ['SCK', ...data, ...(p.nss === 'hard' ? ['NSS'] : [])];
}

export function busDma(instance: string, raw: Params = {}) {
  if (instance.startsWith('I2S')) {
    return { suffix: i2sParams(raw).i2sMode.includes('-rx-') ? '_RX' : '_TX', width: 'halfword' };
  }
  const p = spiParams(raw);
  const suffix = p.direction === '2Lines_FullDuplex' ? '' : p.direction.endsWith('Tx') ? '_TX' : '_RX';
  return { suffix, width: Number(p.dataSize) > 8 ? 'halfword' : 'byte' };
}
