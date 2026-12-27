import { limits } from './routes.js';
import type { PeripheralConfig, NvicEntry } from './types.js';

export const RTC_DEFAULTS: Record<string, unknown> = {
  clockSource: 'lse',
  hourFormat: '24',
  dataFormat: 'bcd',
  asyncPrescaler: 127,
  syncPrescaler: 255,
  timeHour: 0,
  timeMinute: 0,
  timeSecond: 0,
  timeAmPm: 'am',
  dateYear: 0,
  dateMonth: 1,
  dateDay: 1,
  dateWeekDay: 1,
  alarmAEnable: false,
  alarmPreempt: 0,
  alarmSub: 0,
  alarmValue: 0,
  alarmAHour: 0,
  alarmAMinute: 0,
  alarmASecond: 0,
  alarmASubSeconds: 0,
  alarmAMask: 'none',
  alarmAMaskDateWeekDay: false,
  alarmAMaskHours: false,
  alarmAMaskMinutes: false,
  alarmAMaskSeconds: false,
  alarmASubSecondMask: 'all',
  alarmADateWeekDaySel: 'date',
  alarmADate: 1,
  alarmAInterrupt: false,
  alarmAEnabled: false,
  alarmBEnable: false,
  alarmBHour: 0,
  alarmBMinute: 0,
  alarmBSecond: 0,
  alarmBSubSeconds: 0,
  alarmBMask: 'none',
  alarmBMaskDateWeekDay: false,
  alarmBMaskHours: false,
  alarmBMaskMinutes: false,
  alarmBMaskSeconds: false,
  alarmBSubSecondMask: 'all',
  alarmBDateWeekDaySel: 'date',
  alarmBDate: 1,
  alarmBInterrupt: false,
  wakeupEnable: false,
  wakeupClock: 'ck_spre_16bits',
  wakeupCounter: 0,
  wakeupInterrupt: false,
  timestampEnable: false,
  timestampInterrupt: false,
  output: 'disable',
  outputPolarity: 'high',
  calibrationSign: 'positive',
  calibrationValue: 0,
  calibrationOutput: false,
};

// CubeMX rtc2_v2_4_Cube excludes wakeup on DIE440, DIE444 and DIE445.
export function rtcCapabilities(device: string) {
  const f0 = device.includes('STM32F0');
  const f1 = device.includes('STM32F1');
  const dual = device.includes('STM32F4');
  return { f0, f1, dual, wakeup: dual || /STM32F0(30.C|70.B|71|72|78|91|98)/.test(device) };
}

export function rtcClock(device: string, source: string, hse = 8000000, div = 8) {
  const { f0, f1, dual } = rtcCapabilities(device);
  const divider = f1 ? 128 : f0 ? 32 : div;
  const hz = source === 'hse' ? hse / divider : source === 'lsi' ? (dual ? 32000 : 40000) : 32768;
  // Prefer the largest asynchronous divider for an exact 1 Hz calendar tick.
  let error = Infinity, asyncPrescaler = 127, syncPrescaler = 255;
  for (let a = 128; a >= 1; a--) {
    const b = Math.max(1, Math.min(32768, Math.round(hz / a)));
    const delta = Math.abs(hz / (a * b) - 1);
    if (delta < error) {
      error = delta;
      asyncPrescaler = a - 1;
      syncPrescaler = b - 1;
    }
  }
  return { hz, divider, params: f1 ? {prescaler:Math.round(hz)-1} : {asyncPrescaler,syncPrescaler} };
}

export function rtcEvents(device: string) {
  const { f0, f1, dual, wakeup } = rtcCapabilities(device);
  const event = (key:string, source:string, irq:string, line:number, group:string) =>
    ({key,source:'RTC_IT_'+source,irq:f0?'RTC_IRQn':irq,line,group:f0?'alarm':group});
  return [
    event('alarmA', f1?'ALR':'ALRA', f1?'RTCAlarm_IRQn':'RTC_Alarm_IRQn',17,'alarm'),
    ...(dual ? [event('alarmB','ALRB','RTC_Alarm_IRQn',17,'alarm')] : []),
    ...(wakeup ? [event('wakeup','WUT','RTC_WKUP_IRQn',f0?20:22,'wakeup')] : []),
    ...(!f1 ? [event('timestamp','TS','TAMP_STAMP_IRQn',f0?19:21,'timestamp')] : [
      event('second','SEC','RTC_IRQn',0,'global'),
      event('overflow','OW','RTC_IRQn',0,'global'),
    ]),
  ];
}

// Store one NVIC priority per vector even when multiple RTC events share it.
export function rtcInterrupts(cfg:PeripheralConfig, device:string, priorityGroup=4) {
  const p = cfg.params ?? {};
  const max = limits(device,priorityGroup);
  const rows = new Map<string,NvicEntry>();
  const enabled = [];
  const events = rtcEvents(device);
  const clamp = (n:unknown, high:number) => Math.min(high, Math.max(0, Math.trunc(Number(n)) || 0));
  for (const e of events) {
    const savedSource = cfg.irqs?.find(q=>q.source===e.source);
    const old = savedSource ?? cfg.irqs?.find(q=>q.irq===e.irq&&!q.source);
    const priority = {
      preempt:clamp(p[e.group+'Preempt']??old?.preempt,max.preempt),
      sub:clamp(p[e.group+'Sub']??old?.sub,max.sub),
    };
    const row = rows.get(e.irq) ?? {irq:e.irq,name:e.irq,enabled:false,...priority};
    const active = p[e.key+'Enable'] ?? (e.group==='global' || !!savedSource);
    // A shared vector alone does not enable every event on the same line.
    const explicit = events.some(other=>other.irq===e.irq && p[other.key+'Interrupt']!=null);
    const fallback = !explicit && old?.enabled && !row.enabled;
    if (active && (p[e.key+'Interrupt'] ?? savedSource?.enabled ?? fallback)) {
      // A disabled event may have created this row before its active sibling.
      if (!row.enabled) Object.assign(row,priority);
      row.enabled = true;
      enabled.push(e);
    }
    rows.set(e.irq,row);
  }
  return { rows:[...rows.values()], enabled };
}

// Old projects can store the selected event only in a source-specific NVIC row.
// Persist it before replacing those rows with one row per hardware vector.
export function normalizeRtc(cfg:PeripheralConfig, device:string, group=4) {
  const {rows,enabled} = rtcInterrupts(cfg,device,group);
  const params = cfg.params ??= {};
  for (const event of enabled) {
    params[event.key+'Interrupt'] = true;
    if (event.group!=='global') params[event.key+'Enable'] = true;
  }
  cfg.irqs = rows;
  delete cfg.nvic;
}

export function applyRtcVector(p:Record<string,unknown>,device:string,row:NvicEntry) {
  const events = rtcEvents(device).filter(e=>e.irq===row.irq);
  const selected = events.filter(e=>p[e.key+'Enable'] || e.group==='global');
  const hasSource = selected.some(e=>p[e.key+'Interrupt']);
  for (const e of events) {
    p[e.group+'Preempt'] = row.preempt;
    p[e.group+'Sub'] = row.sub;
    if (!row.enabled) p[e.key+'Interrupt'] = false;
    else if (!hasSource && (selected[0]??events[0])===e) {
      if (e.group!=='global') p[e.key+'Enable'] = true;
      p[e.key+'Interrupt'] = true;
    }
  }
}
