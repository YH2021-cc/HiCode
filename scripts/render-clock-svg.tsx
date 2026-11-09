import { readFile, writeFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ClockSvg from '../app/renderer/src/components/ClockSvg';

const state = {
  clock: {
    source: 'HSE', inputHz: 8_000_000, sysclk: 72_000_000, hclk: 72_000_000,
    pclk1: 36_000_000, pclk2: 72_000_000, usbHz: 48_000_000,
    ahbDiv: 1, apb1Div: 2, apb2Div: 1, pllN: 9,
  },
  clockLimits: { sysclk: 72_000_000, hclk: 72_000_000, pclk1: 36_000_000, pclk2: 72_000_000 },
  clockOverrides: {},
  rcc: { hse: 'on', lse: false, css: false, mco: 'none' },
  peripherals: [],
} as any;

const body = renderToStaticMarkup(
  React.createElement(ClockSvg, { state, onRcc: async () => {}, onClock: async () => {}, onHse: async () => {} }),
);
const css = await readFile('app/renderer/src/styles.css', 'utf8');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}
body{margin:0;background:#f6f8fc} .preview{position:absolute;left:20px;top:20px;transform:scale(.9);transform-origin:0 0}
</style></head><body><div class="preview">${body}</div></body></html>`;
await writeFile('app/shots/clock-svg-preview.html', html, 'utf8');
console.log('written');
