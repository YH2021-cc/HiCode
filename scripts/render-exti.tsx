import { readFile, writeFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ExtiConfig from '../app/renderer/src/components/ExtiConfig';
const state={pins:[{name:'PA0',index:0,signal:'GPIO_Input',extiLine:0,extiMode:'interrupt',extiEdge:'rising'},{name:'PB5',index:5,signal:'GPIO_Input'},{name:'PC13',index:13,signal:'GPIO_Input',extiLine:13,extiMode:'event',extiEdge:'falling'}],peripherals:[]} as any;
const body=renderToStaticMarkup(React.createElement(ExtiConfig,{state,busy:false,onPinConfig:()=>{}}));
const css=await readFile('app/renderer/src/styles.css','utf8');
await writeFile('app/shots/exti-preview.html','<!doctype html><html><head><meta charset="utf-8"><style>'+css+'</style></head><body>'+body+'</body></html>');
