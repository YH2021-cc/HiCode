import type { GuiState } from './types';

export const specialPort = /^(DMA2D|SAI1|LTDC|HASH|CRYP|RNG)$/;

export interface GenericField {
  key: string;
  label: string;
  type: 'enum' | 'number' | 'bool';
  values?: { value: string; label: string }[];
  default: string | number | boolean;
  min?: number;
  max?: number;
}

export function specialFields(id: string, state: GuiState, params: Record<string, unknown>): GenericField[] {
  const num = (key: string, label: string, value: number, min = 0, max = 65535): GenericField => ({
    key,
    label,
    type: 'number',
    default: value,
    min,
    max,
  });
  const en = (key: string, label: string, values: [string, string][], value: string): GenericField => ({
    key,
    label,
    type: 'enum',
    values: values.map(([v, l]) => ({ value: v, label: l })),
    default: value,
  });

  const chip = state.project.deviceId;
  const legacyHash = /STM32F41[57]/.test(chip);
  const dataType = en('dataType', 'Data Type', [['32b','32-bit'],['16b','16-bit'],['8b','8-bit'],['1b','1-bit']], '32b');
  if (id === 'DMA2D') {
    return [
      en(
        'mode',
        'Transfer Mode',
        [
          ['m2m', 'Memory to Memory'],
          ['m2m-pfc', 'Memory to Memory + PFC'],
          ['m2m-blend', 'Memory to Memory + Blend'],
        ],
        'm2m',
      ),
      en(
        'colorMode',
        'Output Format',
        [
          ['argb8888', 'ARGB8888'],
          ['rgb888', 'RGB888'],
          ['rgb565', 'RGB565'],
        ],
        'argb8888',
      ),
      num('outputOffset', 'Output Offset', 0, 0, 16383),
      num('outputAddress', 'Output Address', 0x20000000, 0, 0xffffffff),
      num('foregroundAddress', 'Foreground Address', 0x20000000, 0, 0xffffffff),
      num('backgroundAddress', 'Background Address', 0x20000000, 0, 0xffffffff),
      num('pixels', 'Pixels / Line', 1, 1, 16383),
      num('lines', 'Lines', 1, 1, 65535),
      num('alpha', 'Alpha', 255, 0, 255),
      en(
        'fgColorMode',
        'Foreground Format',
        [
          ['argb8888', 'ARGB8888'],
          ['rgb888', 'RGB888'],
          ['rgb565', 'RGB565'],
        ],
        'rgb565',
      ),
      en(
        'bgColorMode',
        'Background Format',
        [
          ['argb8888', 'ARGB8888'],
          ['rgb888', 'RGB888'],
          ['rgb565', 'RGB565'],
        ],
        'rgb565',
      ),
      num('fgAlpha', 'Foreground Alpha', 255, 0, 255),
      num('bgAlpha', 'Background Alpha', 255, 0, 255),
      { key: 'clutEnable', label: 'CLUT', type: 'bool', default: false },
      num('clutAddress', 'CLUT Address', 0x20000000, 0, 0xffffffff),
      num('clutSize', 'CLUT Size', 16, 1, 256),
      { key: 'bgClutEnable', label: 'BG CLUT', type: 'bool', default: false },
      num('bgClutAddress', 'BG CLUT Address', 0x20000000, 0, 0xffffffff),
      num('bgClutSize', 'BG CLUT Size', 16, 1, 256),
    ];
  }
  if (id === 'SAI1') {
    const has=(k:string)=>state.pins.some(pin=>pin.candidates.includes('SAI1_'+k));
    const blocks:[string,string][]=[['A','Block A']];
    if(['SCK_B','FS_B','SD_B'].every(has))blocks.push(['B','Block B']);
    if(has('SD_B')) blocks.push(['AB','Block A + synchronous B']);
    return [
      en('block','Audio Block',blocks,'A'),
      ...(params.block==='AB'?[en('directionB','Block B Direction',[['tx','Transmit'],['rx','Receive']],'rx')]:[]),
      en(
        'protocol',
        'Protocol',
        [
          ['free', 'Free'],
          ['i2s', 'I2S'],
          ['ac97', 'AC97'],
          ['spdif', 'SPDIF'],
        ],
        'i2s',
      ),
      en(
        'direction',
        'Direction',
        [
          ['tx', 'Transmit'],
          ['rx', 'Receive'],
        ],
        'tx',
      ),
      { key: 'master', label: 'Master', type: 'bool', default: true },
      en(
        'dataSize',
        'Data Size',
        [
          ['8', '8-bit'],
          ['16', '16-bit'],
          ['24', '24-bit'],
          ['32', '32-bit'],
        ],
        '16',
      ),
      num('audioFreq', 'Audio Frequency', 48000, 8000, 192000),
      num('frameLength', 'Frame Length', 64, 8, 256),
      num('activeFrameLength', 'Active Frame Length', 32, 1, 128),
      en(
        'slotSize',
        'Slot Size',
        [
          ['datasize', 'Data Size'],
          ['16', '16-bit'],
          ['32', '32-bit'],
        ],
        '32',
      ),
      num('slotCount', 'Slot Count', 2, 1, 16),
      num('slotActive', 'Slot Active', 3, 0, 65535),
      num('firstBitOffset', 'First Bit Offset', 0, 0, 24),
      en(
        'fsPolarity',
        'FS Polarity',
        [
          ['low', 'Low'],
          ['high', 'High'],
        ],
        'low',
      ),
      en(
        'fsOffset',
        'FS Offset',
        [
          ['before', 'Before First Bit'],
          ['on', 'On First Bit'],
        ],
        'before',
      ),
      num('pllN', 'PLLI2S N', 192, 50, 432),
      num('pllQ', 'PLLI2S Q', 4, 2, 15),
      num('pllR', 'PLLI2S R', 2, 2, 7),
      num('mclkDiv', 'MCLK Divider', 1, 0, 15),
      num('saiDiv', 'SAI Clock Divider', 1, 1, 32),
      { key: 'autoPll', label: 'Auto PLLI2S', type: 'bool', default: true },
      num('dmaBuffer', 'DMA Buffer', 0x20000000, 0, 0xffffffff),
    ];
  }
  if (id === 'LTDC') {
    return [
      num('width', 'Width', 800, 16, 4096),
      num('height', 'Height', 480, 16, 4096),
      num('hsync', 'HSYNC', 48, 1, 1024),
      num('hbp', 'HBP', 88, 0, 1024),
      num('hfp', 'HFP', 40, 1, 1024),
      num('vsync', 'VSYNC', 3, 1, 1024),
      num('vbp', 'VBP', 32, 0, 1024),
      num('vfp', 'VFP', 13, 1, 1024),
      num('pixelClockHz', 'Target Pixel Clock (Hz)', 33000000, 1000000, 100000000),
      num('layer1Address', 'Layer 1 Address', 0x20000000, 0, 0xffffffff),
      en(
        'layer1Format',
        'Layer 1 Format',
        [
          ['rgb565', 'RGB565'],
          ['rgb888', 'RGB888'],
          ['argb8888', 'ARGB8888'],
        ],
        'rgb565',
      ),
      num('layer1Alpha', 'Layer 1 Alpha', 255, 0, 255),
      { key: 'layer2Enable', label: 'Layer 2', type: 'bool', default: false },
      num('layer2Address', 'Layer 2 Address', 0x20000000, 0, 0xffffffff),
      en(
        'layer2Format',
        'Layer 2 Format',
        [
          ['rgb565', 'RGB565'],
          ['rgb888', 'RGB888'],
          ['argb8888', 'ARGB8888'],
        ],
        'rgb565',
      ),
      num('layer2Alpha', 'Layer 2 Alpha', 255, 0, 255),
      { key: 'colorKeyEnable', label: 'Color Keying', type: 'bool', default: false },
      num('colorKeyRed', 'Color Key R', 0, 0, 255),
      num('colorKeyGreen', 'Color Key G', 0, 0, 255),
      num('colorKeyBlue', 'Color Key B', 0, 0, 255),
      en(
        'blendFactor1',
        'Blend Factor 1',
        [
          ['ca', 'Constant Alpha'],
          ['paxca', 'Pixel Alpha x CA'],
        ],
        'ca',
      ),
      en(
        'blendFactor2',
        'Blend Factor 2',
        [
          ['ca', 'Constant Alpha'],
          ['paxca', 'Pixel Alpha x CA'],
        ],
        'ca',
      ),
      { key: 'clutEnable', label: 'CLUT', type: 'bool', default: false },
      num('clutAddress', 'CLUT Index', 0, 0, 255),
      num('clutRed', 'CLUT R', 0, 0, 255),
      num('clutGreen', 'CLUT G', 0, 0, 255),
      num('clutBlue', 'CLUT B', 0, 0, 255),
    ];
  }
  if (id === 'HASH') {
    const algorithms: [string,string][] = [['md5','MD5'],['sha1','SHA-1']];
    if (!legacyHash) algorithms.push(['sha224','SHA-224'],['sha256','SHA-256']);
    return [
      en('algorithm','Algorithm', algorithms, legacyHash ? 'sha1' : 'sha256'),
      en('hashMode','Mode',[['hash','HASH'],['hmac','HMAC']], 'hash'),
      dataType,
    ];
  }
  if (/^CRYP/.test(id)) {
    return [
      dataType,
      en(
        'algorithm',
        'Algorithm',
        [
          ['aes', 'AES'],
          ['des', 'DES'],
          ['tdes', 'Triple DES'],
        ],
        'aes',
      ),
      en(
        'mode',
        'Mode',
        [
          ['ecb', 'ECB'],
          ['cbc', 'CBC'],
          ...(!params.algorithm || params.algorithm === 'aes'
            ? [['ctr', 'CTR'] as [string,string]] : []),
        ],
        'cbc',
      ),
      en(
        'keySize',
        'Key Size',
        [
          ['128', '128-bit'],
          ['192', '192-bit'],
          ['256', '256-bit'],
        ],
        '128',
      ),
      en(
        'direction',
        'Direction',
        [
          ['encrypt', 'Encrypt'],
          ['decrypt', 'Decrypt'],
        ],
        'encrypt',
      ),
    ];
  }
  return [];
}
