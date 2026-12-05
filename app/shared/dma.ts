import { F0_REQUESTS } from './dma-f0.generated.js';

export type DmaDirection = 'p2m' | 'm2p';

export interface DmaRequestSpec {
  request: string;
  instance: string;
  direction: DmaDirection;
  channel: number;
  streams: string[];
}

export const DMA_DEFAULTS = {
  mode: 'normal',
  periphInc: false,
  memInc: true,
  useFifo: false,
  fifoThreshold: 'full',
  periphDataWidth: 'byte',
  memDataWidth: 'byte',
  periphBurst: 'single',
  memBurst: 'single',
  channel: 0,
  irqTc: false,
  irqHt: false,
  irqTe: false,
};

export const DMA_PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'veryhigh', label: 'Very High' },
];

export const DMA_CONTROLLERS = [
  { id: 'DMA1', streams: 8, mem2mem: false },
  { id: 'DMA2', streams: 8, mem2mem: true },
];

const REQUESTS: DmaRequestSpec[] = [
  { request: 'TIM1_CH1', instance: 'TIM1', direction: 'm2p', channel: 6, streams: ['DMA2 Stream1', 'DMA2 Stream3'] },
  { request: 'TIM1_CH2', instance: 'TIM1', direction: 'm2p', channel: 6, streams: ['DMA2 Stream2'] },
  { request: 'TIM1_CH3', instance: 'TIM1', direction: 'm2p', channel: 6, streams: ['DMA2 Stream6'] },
  { request: 'TIM1_CH4', instance: 'TIM1', direction: 'm2p', channel: 6, streams: ['DMA2 Stream7'] },
  { request: 'TIM2_CH1', instance: 'TIM2', direction: 'm2p', channel: 3, streams: ['DMA1 Stream5'] },
  { request: 'TIM2_CH2', instance: 'TIM2', direction: 'm2p', channel: 3, streams: ['DMA1 Stream6'] },
  { request: 'TIM2_CH3', instance: 'TIM2', direction: 'm2p', channel: 3, streams: ['DMA1 Stream1'] },
  { request: 'TIM2_CH4', instance: 'TIM2', direction: 'm2p', channel: 3, streams: ['DMA1 Stream7'] },
  { request: 'TIM3_CH1', instance: 'TIM3', direction: 'm2p', channel: 5, streams: ['DMA1 Stream4'] },
  { request: 'TIM3_CH2', instance: 'TIM3', direction: 'm2p', channel: 5, streams: ['DMA1 Stream6'] },
  { request: 'TIM3_CH3', instance: 'TIM3', direction: 'm2p', channel: 5, streams: ['DMA1 Stream7'] },
  { request: 'TIM3_CH4', instance: 'TIM3', direction: 'm2p', channel: 5, streams: ['DMA1 Stream2'] },
  { request: 'TIM4_CH1', instance: 'TIM4', direction: 'm2p', channel: 2, streams: ['DMA1 Stream0'] },
  { request: 'TIM4_CH2', instance: 'TIM4', direction: 'm2p', channel: 2, streams: ['DMA1 Stream2'] },
  { request: 'TIM4_CH3', instance: 'TIM4', direction: 'm2p', channel: 2, streams: ['DMA1 Stream6'] },
  { request: 'TIM5_CH1', instance: 'TIM5', direction: 'm2p', channel: 6, streams: ['DMA1 Stream4'] },
  { request: 'TIM5_CH2', instance: 'TIM5', direction: 'm2p', channel: 6, streams: ['DMA1 Stream5'] },
  { request: 'TIM5_CH3', instance: 'TIM5', direction: 'm2p', channel: 6, streams: ['DMA1 Stream0'] },
  { request: 'TIM5_CH4', instance: 'TIM5', direction: 'm2p', channel: 6, streams: ['DMA1 Stream2'] },
  { request: 'TIM8_CH1', instance: 'TIM8', direction: 'm2p', channel: 7, streams: ['DMA2 Stream2'] },
  { request: 'TIM8_CH2', instance: 'TIM8', direction: 'm2p', channel: 7, streams: ['DMA2 Stream3'] },
  { request: 'TIM8_CH3', instance: 'TIM8', direction: 'm2p', channel: 7, streams: ['DMA2 Stream4'] },
  { request: 'TIM8_CH4', instance: 'TIM8', direction: 'm2p', channel: 7, streams: ['DMA2 Stream7'] },
  { request: 'TIM1_UP', instance: 'TIM1', direction: 'm2p', channel: 6, streams: ['DMA2 Stream5'] },
  { request: 'TIM2_UP', instance: 'TIM2', direction: 'm2p', channel: 3, streams: ['DMA1 Stream1'] },
  { request: 'TIM3_UP', instance: 'TIM3', direction: 'm2p', channel: 5, streams: ['DMA1 Stream2'] },
  { request: 'TIM4_UP', instance: 'TIM4', direction: 'm2p', channel: 2, streams: ['DMA1 Stream5'] },
  { request: 'TIM5_UP', instance: 'TIM5', direction: 'm2p', channel: 6, streams: ['DMA1 Stream6'] },
  { request: 'TIM8_UP', instance: 'TIM8', direction: 'm2p', channel: 7, streams: ['DMA2 Stream1'] },
  { request: 'TIM6_UP', instance: 'TIM6', direction: 'm2p', channel: 7, streams: ['DMA1 Stream1'] },
  { request: 'TIM7_UP', instance: 'TIM7', direction: 'm2p', channel: 1, streams: ['DMA1 Stream2', 'DMA1 Stream4'] },
  {
    request: 'USART1_RX',
    instance: 'USART1',
    direction: 'p2m',
    channel: 4,
    streams: ['DMA2 Stream2', 'DMA2 Stream5'],
  },
  {
    request: 'USART1_TX',
    instance: 'USART1',
    direction: 'm2p',
    channel: 4,
    streams: ['DMA2 Stream7'],
  },
  {
    request: 'USART2_RX',
    instance: 'USART2',
    direction: 'p2m',
    channel: 4,
    streams: ['DMA1 Stream5'],
  },
  {
    request: 'USART2_TX',
    instance: 'USART2',
    direction: 'm2p',
    channel: 4,
    streams: ['DMA1 Stream6'],
  },
  {
    request: 'USART3_RX',
    instance: 'USART3',
    direction: 'p2m',
    channel: 4,
    streams: ['DMA1 Stream1'],
  },
  {
    request: 'USART3_TX',
    instance: 'USART3',
    direction: 'm2p',
    channel: 4,
    streams: ['DMA1 Stream3', 'DMA1 Stream4'],
  },
  {
    request: 'USART6_RX',
    instance: 'USART6',
    direction: 'p2m',
    channel: 5,
    streams: ['DMA2 Stream1', 'DMA2 Stream2'],
  },
  {
    request: 'USART6_TX',
    instance: 'USART6',
    direction: 'm2p',
    channel: 5,
    streams: ['DMA2 Stream6', 'DMA2 Stream7'],
  },
  {
    request: 'UART4_RX',
    instance: 'UART4',
    direction: 'p2m',
    channel: 4,
    streams: ['DMA1 Stream2'],
  },
  {
    request: 'UART4_TX',
    instance: 'UART4',
    direction: 'm2p',
    channel: 4,
    streams: ['DMA1 Stream4'],
  },
  {
    request: 'UART5_RX',
    instance: 'UART5',
    direction: 'p2m',
    channel: 4,
    streams: ['DMA1 Stream0'],
  },
  {
    request: 'UART5_TX',
    instance: 'UART5',
    direction: 'm2p',
    channel: 4,
    streams: ['DMA1 Stream7'],
  },
  {
    request: 'ADC1',
    instance: 'ADC1',
    direction: 'p2m',
    channel: 0,
    streams: ['DMA2 Stream0', 'DMA2 Stream4'],
  },
  {
    request: 'ADC2',
    instance: 'ADC2',
    direction: 'p2m',
    channel: 1,
    streams: ['DMA2 Stream2', 'DMA2 Stream3'],
  },
  {
    request: 'ADC3',
    instance: 'ADC3',
    direction: 'p2m',
    channel: 2,
    streams: ['DMA2 Stream1', 'DMA2 Stream0'],
  },
  {
    request: 'DAC1',
    instance: 'DAC',
    direction: 'm2p',
    channel: 7,
    streams: ['DMA1 Stream5'],
  },
  {
    request: 'DAC2',
    instance: 'DAC',
    direction: 'm2p',
    channel: 7,
    streams: ['DMA1 Stream6'],
  },
  {
    request: 'SPI1_RX',
    instance: 'SPI1',
    direction: 'p2m',
    channel: 3,
    streams: ['DMA2 Stream0', 'DMA2 Stream2'],
  },
  {
    request: 'SPI1_TX',
    instance: 'SPI1',
    direction: 'm2p',
    channel: 3,
    streams: ['DMA2 Stream3', 'DMA2 Stream5'],
  },
  {
    request: 'SPI2_RX',
    instance: 'SPI2',
    direction: 'p2m',
    channel: 0,
    streams: ['DMA1 Stream3'],
  },
  {
    request: 'SPI2_TX',
    instance: 'SPI2',
    direction: 'm2p',
    channel: 0,
    streams: ['DMA1 Stream4'],
  },
  {
    request: 'SPI3_RX',
    instance: 'SPI3',
    direction: 'p2m',
    channel: 0,
    streams: ['DMA1 Stream0', 'DMA1 Stream2'],
  },
  {
    request: 'SPI3_TX',
    instance: 'SPI3',
    direction: 'm2p',
    channel: 0,
    streams: ['DMA1 Stream5', 'DMA1 Stream7'],
  },
  {
    request: 'I2C1_RX',
    instance: 'I2C1',
    direction: 'p2m',
    channel: 1,
    streams: ['DMA1 Stream0', 'DMA1 Stream5'],
  },
  {
    request: 'I2C1_TX',
    instance: 'I2C1',
    direction: 'm2p',
    channel: 1,
    streams: ['DMA1 Stream6', 'DMA1 Stream7'],
  },
  {
    request: 'I2C2_RX',
    instance: 'I2C2',
    direction: 'p2m',
    channel: 7,
    streams: ['DMA1 Stream2', 'DMA1 Stream3'],
  },
  {
    request: 'I2C2_TX',
    instance: 'I2C2',
    direction: 'm2p',
    channel: 7,
    streams: ['DMA1 Stream7'],
  },
  {
    request: 'I2C3_RX',
    instance: 'I2C3',
    direction: 'p2m',
    channel: 3,
    streams: ['DMA1 Stream2'],
  },
  {
    request: 'I2C3_TX',
    instance: 'I2C3',
    direction: 'm2p',
    channel: 3,
    streams: ['DMA1 Stream4'],
  },
  {
    request: 'SDIO_RX',
    instance: 'SDIO',
    direction: 'p2m',
    channel: 4,
    streams: ['DMA2 Stream3', 'DMA2 Stream6'],
  },
  {
    request: 'SDIO_TX',
    instance: 'SDIO',
    direction: 'm2p',
    channel: 4,
    streams: ['DMA2 Stream6', 'DMA2 Stream3'],
  },
  { request: 'DCMI', instance: 'DCMI', direction: 'p2m', channel: 1, streams: ['DMA2 Stream1'] },
  { request: 'SAI1_A_TX', instance: 'SAI1', direction: 'm2p', channel: 0, streams: ['DMA2 Stream1'] },
  { request: 'SAI1_A_RX', instance: 'SAI1', direction: 'p2m', channel: 0, streams: ['DMA2 Stream3'] },
  { request: 'UART7_TX', instance: 'UART7', direction: 'm2p', channel: 5, streams: ['DMA1 Stream1'] },
  { request: 'UART7_RX', instance: 'UART7', direction: 'p2m', channel: 5, streams: ['DMA1 Stream3'] },
  { request: 'UART8_TX', instance: 'UART8', direction: 'm2p', channel: 5, streams: ['DMA1 Stream0'] },
  { request: 'UART8_RX', instance: 'UART8', direction: 'p2m', channel: 5, streams: ['DMA1 Stream6'] },
  { request: 'SPI4_RX', instance: 'SPI4', direction: 'p2m', channel: 4, streams: ['DMA2 Stream0'] },
  { request: 'SPI4_TX', instance: 'SPI4', direction: 'm2p', channel: 4, streams: ['DMA2 Stream1'] },
  { request: 'SPI5_RX', instance: 'SPI5', direction: 'p2m', channel: 2, streams: ['DMA2 Stream3'] },
  { request: 'SPI5_TX', instance: 'SPI5', direction: 'm2p', channel: 2, streams: ['DMA2 Stream4'] },
  { request: 'SPI6_RX', instance: 'SPI6', direction: 'p2m', channel: 1, streams: ['DMA2 Stream6'] },
  { request: 'SPI6_TX', instance: 'SPI6', direction: 'm2p', channel: 1, streams: ['DMA2 Stream5'] },
];

export const DMA_REQUEST_SPECS = REQUESTS;

export const requestSpec = (request: string, family = 'STM32F4') =>
  requestsForFamily(family).find((item) => item.request === request);

/** STM32F1 的 DMA 是通道模型，不是 F4 的 Stream 模型。 */
export const F1_REQUESTS: DmaRequestSpec[] = [
  { request: 'ADC1', instance: 'ADC1', direction: 'p2m', channel: 1, streams: ['DMA1 Channel1'] },
  { request: 'ADC3', instance: 'ADC3', direction: 'p2m', channel: 5, streams: ['DMA2 Channel5'] },
  { request: 'USART1_RX', instance: 'USART1', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'USART1_TX', instance: 'USART1', direction: 'm2p', channel: 4, streams: ['DMA1 Channel4'] },
  { request: 'USART2_RX', instance: 'USART2', direction: 'p2m', channel: 6, streams: ['DMA1 Channel6'] },
  { request: 'USART2_TX', instance: 'USART2', direction: 'm2p', channel: 7, streams: ['DMA1 Channel7'] },
  { request: 'USART3_RX', instance: 'USART3', direction: 'p2m', channel: 3, streams: ['DMA1 Channel3'] },
  { request: 'USART3_TX', instance: 'USART3', direction: 'm2p', channel: 2, streams: ['DMA1 Channel2'] },
  { request: 'SPI1_RX', instance: 'SPI1', direction: 'p2m', channel: 2, streams: ['DMA1 Channel2'] },
  { request: 'SPI1_TX', instance: 'SPI1', direction: 'm2p', channel: 3, streams: ['DMA1 Channel3'] },
  { request: 'SPI2_RX', instance: 'SPI2', direction: 'p2m', channel: 4, streams: ['DMA1 Channel4'] },
  { request: 'SPI2_TX', instance: 'SPI2', direction: 'm2p', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'SPI3_RX', instance: 'SPI3', direction: 'p2m', channel: 1, streams: ['DMA2 Channel1'] },
  { request: 'SPI3_TX', instance: 'SPI3', direction: 'm2p', channel: 2, streams: ['DMA2 Channel2'] },
  { request: 'UART4_RX', instance: 'UART4', direction: 'p2m', channel: 3, streams: ['DMA2 Channel3'] },
  { request: 'UART4_TX', instance: 'UART4', direction: 'm2p', channel: 5, streams: ['DMA2 Channel5'] },
  { request: 'I2C1_RX', instance: 'I2C1', direction: 'p2m', channel: 7, streams: ['DMA1 Channel7'] },
  { request: 'I2C1_TX', instance: 'I2C1', direction: 'm2p', channel: 6, streams: ['DMA1 Channel6'] },
  { request: 'I2C2_RX', instance: 'I2C2', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'I2C2_TX', instance: 'I2C2', direction: 'm2p', channel: 4, streams: ['DMA1 Channel4'] },
  { request: 'DAC1', instance: 'DAC', direction: 'm2p', channel: 3, streams: ['DMA2 Channel3'] },
  { request: 'DAC2', instance: 'DAC', direction: 'm2p', channel: 4, streams: ['DMA2 Channel4'] },
  { request: 'TIM1_CH1', instance: 'TIM1', direction: 'p2m', channel: 2, streams: ['DMA1 Channel2'] },
  { request: 'TIM1_CH2', instance: 'TIM1', direction: 'p2m', channel: 3, streams: ['DMA1 Channel3'] },
  { request: 'TIM1_CH3', instance: 'TIM1', direction: 'p2m', channel: 6, streams: ['DMA1 Channel6'] },
  { request: 'TIM1_CH4', instance: 'TIM1', direction: 'p2m', channel: 4, streams: ['DMA1 Channel4'] },
  { request: 'TIM1_TRIG', instance: 'TIM1', direction: 'p2m', channel: 4, streams: ['DMA1 Channel4'] },
  { request: 'TIM1_COM', instance: 'TIM1', direction: 'p2m', channel: 4, streams: ['DMA1 Channel4'] },
  { request: 'TIM1_UP', instance: 'TIM1', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'TIM2_CH1', instance: 'TIM2', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'TIM2_CH2', instance: 'TIM2', direction: 'p2m', channel: 7, streams: ['DMA1 Channel7'] },
  { request: 'TIM2_CH3', instance: 'TIM2', direction: 'p2m', channel: 1, streams: ['DMA1 Channel1'] },
  { request: 'TIM2_CH4', instance: 'TIM2', direction: 'p2m', channel: 7, streams: ['DMA1 Channel7'] },
  { request: 'TIM2_UP', instance: 'TIM2', direction: 'p2m', channel: 2, streams: ['DMA1 Channel2'] },
  { request: 'TIM3_CH1', instance: 'TIM3', direction: 'p2m', channel: 6, streams: ['DMA1 Channel6'] },
  { request: 'TIM3_CH3', instance: 'TIM3', direction: 'p2m', channel: 2, streams: ['DMA1 Channel2'] },
  { request: 'TIM3_CH4', instance: 'TIM3', direction: 'p2m', channel: 3, streams: ['DMA1 Channel3'] },
  { request: 'TIM3_UP', instance: 'TIM3', direction: 'p2m', channel: 3, streams: ['DMA1 Channel3'] },
  { request: 'TIM3_TRIG', instance: 'TIM3', direction: 'p2m', channel: 6, streams: ['DMA1 Channel6'] },
  { request: 'TIM4_CH1', instance: 'TIM4', direction: 'p2m', channel: 1, streams: ['DMA1 Channel1'] },
  { request: 'TIM4_CH2', instance: 'TIM4', direction: 'p2m', channel: 4, streams: ['DMA1 Channel4'] },
  { request: 'TIM4_CH3', instance: 'TIM4', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'TIM4_UP', instance: 'TIM4', direction: 'p2m', channel: 7, streams: ['DMA1 Channel7'] },
  { request: 'TIM5_CH1', instance: 'TIM5', direction: 'p2m', channel: 5, streams: ['DMA2 Channel5'] },
  { request: 'TIM5_CH2', instance: 'TIM5', direction: 'p2m', channel: 4, streams: ['DMA2 Channel4'] },
  { request: 'TIM5_CH3', instance: 'TIM5', direction: 'p2m', channel: 2, streams: ['DMA2 Channel2'] },
  { request: 'TIM5_CH4', instance: 'TIM5', direction: 'p2m', channel: 1, streams: ['DMA2 Channel1'] },
  { request: 'TIM5_TRIG', instance: 'TIM5', direction: 'p2m', channel: 1, streams: ['DMA2 Channel1'] },
  { request: 'TIM5_UP', instance: 'TIM5', direction: 'p2m', channel: 2, streams: ['DMA2 Channel2'] },
  { request: 'TIM6_UP', instance: 'TIM6', direction: 'p2m', channel: 3, streams: ['DMA2 Channel3'] },
  { request: 'TIM7_UP', instance: 'TIM7', direction: 'p2m', channel: 4, streams: ['DMA2 Channel4'] },
  { request: 'TIM8_CH1', instance: 'TIM8', direction: 'p2m', channel: 3, streams: ['DMA2 Channel3'] },
  { request: 'TIM8_CH2', instance: 'TIM8', direction: 'p2m', channel: 5, streams: ['DMA2 Channel5'] },
  { request: 'TIM8_CH3', instance: 'TIM8', direction: 'p2m', channel: 1, streams: ['DMA2 Channel1'] },
  { request: 'TIM8_CH4', instance: 'TIM8', direction: 'p2m', channel: 2, streams: ['DMA2 Channel2'] },
  { request: 'TIM8_TRIG', instance: 'TIM8', direction: 'p2m', channel: 2, streams: ['DMA2 Channel2'] },
  { request: 'TIM8_COM', instance: 'TIM8', direction: 'p2m', channel: 2, streams: ['DMA2 Channel2'] },
  { request: 'TIM8_UP', instance: 'TIM8', direction: 'p2m', channel: 1, streams: ['DMA2 Channel1'] },
  { request: 'TIM15_UP', instance: 'TIM15', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'TIM15_CH1', instance: 'TIM15', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'TIM15_TRIG', instance: 'TIM15', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'TIM15_COM', instance: 'TIM15', direction: 'p2m', channel: 5, streams: ['DMA1 Channel5'] },
  { request: 'TIM16_UP', instance: 'TIM16', direction: 'p2m', channel: 6, streams: ['DMA1 Channel6'] },
  { request: 'TIM16_CH1', instance: 'TIM16', direction: 'p2m', channel: 6, streams: ['DMA1 Channel6'] },
  { request: 'TIM17_UP', instance: 'TIM17', direction: 'p2m', channel: 7, streams: ['DMA1 Channel7'] },
  { request: 'TIM17_CH1', instance: 'TIM17', direction: 'p2m', channel: 7, streams: ['DMA1 Channel7'] },
  { request: 'SDIO_RX', instance: 'SDIO', direction: 'p2m', channel: 4, streams: ['DMA2 Channel4'] },
  { request: 'SDIO_TX', instance: 'SDIO', direction: 'm2p', channel: 4, streams: ['DMA2 Channel4'] },
];

export const F1_DAC_REMAP_REQUESTS: DmaRequestSpec[] = [
  { request: 'DAC1', instance: 'DAC', direction: 'm2p', channel: 3, streams: ['DMA1 Channel3'] },
  { request: 'DAC2', instance: 'DAC', direction: 'm2p', channel: 4, streams: ['DMA1 Channel4'] },
];

export const F1_TIM67_REMAP_REQUESTS: DmaRequestSpec[] = [
  { request: 'TIM6_UP', instance: 'TIM6', direction: 'p2m', channel: 3, streams: ['DMA1 Channel3'] },
  { request: 'TIM7_UP', instance: 'TIM7', direction: 'p2m', channel: 4, streams: ['DMA1 Channel4'] },
];

const requestsForFamily = (family: string) =>
  family.startsWith('STM32F0') ? F0_REQUESTS : family.startsWith('STM32F1') ? F1_REQUESTS : REQUESTS;

export const requestsForInstance = (
  instance: string,
  family = 'STM32F4',
  controllers?: string[],
) =>
  requestsForFamily(family).filter(
    (item) =>
      item.instance === instance &&
      (!controllers || controllers.some((controller) => item.streams.some((stream) => stream.startsWith(controller)))),
  );

export const directionLabel = (direction: string) =>
  direction === 'p2m' ? 'Peripheral To Memory' : 'Memory To Peripheral';

export const controllerOfStream = (stream: string) => stream.split(' ')[0];

export const streamNumber = (stream: string) => Number(stream.match(/Stream(\d+)/)?.[1] ?? -1);

export const DEFAULT_STREAM_OPTIONS = [
  ...Array.from({ length: 8 }, (_, index) => `DMA1 Stream${index}`),
  ...Array.from({ length: 8 }, (_, index) => `DMA2 Stream${index}`),
];
