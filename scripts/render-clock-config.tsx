import { readFile, writeFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ClockConfig from '../app/renderer/src/components/ClockConfig';

const state = {
  project: { deviceName: 'STM32F103ZET6', family: 'STM32F1', packageName: 'LQFP144' },
  clock: {
    source: 'HSE', inputHz: 8_000_000, sysclk: 72_000_000, hclk: 72_000_000,
    pclk1: 36_000_000, pclk2: 72_000_000, usbHz: 48_000_000,
    ahbDiv: 1, apb1Div: 2, apb2Div: 1, pllN: 9,
  },
  clockLimits: { sysclk: 72_000_000, hclk: 72_000_000, pclk1: 36_000_000, pclk2: 72_000_000, deviceMax: 72_000_000 },
  clockOverrides: {},
  rcc: { hse: 'on', lse: false, css: false, mco: 'none' },
  peripherals: [
    { instance: 'ADC1', active: true }, { instance: 'USART1', active: true },
    { instance: 'TIM2', active: true }, { instance: 'SDIO', active: true },
  ],
} as any;

const body = renderToStaticMarkup(
  React.createElement(ClockConfig, { state, onRcc: async () => {}, onClock: async () => {}, onHse: async () => {} }),
);
const css = await readFile('app/renderer/src/styles.css', 'utf8');
await writeFile('app/shots/clock-config-preview.html', `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`, 'utf8');
console.log('ok');
