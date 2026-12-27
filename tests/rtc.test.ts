import { describe, expect, it } from 'vitest';
import { applyRtcVector, normalizeRtc, rtcCapabilities, rtcClock, rtcInterrupts } from '../src/core/rtc.js';
import type { PeripheralConfig } from '../src/core/types.js';
import { rtcCode } from '../src/codegen/rtc.js';

const f0 = 'STM32F072CBTx', f1 = 'STM32F103C8Tx', f4 = 'STM32F407ZGTx';
const config = (params:Record<string,unknown>):PeripheralConfig => ({ mode:'Enabled', params });

describe('RTC clock and device capabilities', () => {
  it('uses the die instead of just the F0 product line for wakeup', () => {
    for (const id of ['STM32F030CCTx','STM32F070CBTx',f0,f4]) expect(rtcCapabilities(id).wakeup).toBe(true);
    for (const id of ['STM32F030C6Tx','STM32F070F6Px','STM32F051R8Tx',f1]) expect(rtcCapabilities(id).wakeup).toBe(false);
  });

  it('derives the prescalers from nominal LSI and the selected HSE divider', () => {
    expect(rtcClock(f1,'lsi').params.prescaler).toBe(39999);
    expect(rtcClock(f1,'hse').params.prescaler).toBe(62499);
    for (const clock of [rtcClock(f4,'hse',25e6,25),rtcClock(f0,'hse'),rtcClock(f4,'lsi'),rtcClock(f0,'lsi')]) {
      expect((clock.params.asyncPrescaler! + 1)*(clock.params.syncPrescaler! + 1)).toBe(clock.hz);
    }
  });
});

describe('RTC event routing and SPL code', () => {
  it('preserves legacy event selection after edits without enabling unrelated events', () => {
    const cfg = config({});
    cfg.irqs = [{irq:'RTC_IRQn',source:'RTC_IT_OW',name:'Overflow',enabled:true,preempt:5,sub:2}];
    normalizeRtc(cfg,f1,2);
    normalizeRtc(cfg,f1,2);
    expect(rtcInterrupts(cfg,f1,2).enabled.map(e=>e.key)).toEqual(['overflow']);
    expect(cfg.irqs.find(q=>q.irq==='RTC_IRQn')).toMatchObject({enabled:true,preempt:3,sub:2});
    const result=rtcCode(cfg,f1);
    expect(result.init).toContain('RTC_ITConfig(RTC_IT_OW, ENABLE)');
    expect(result.handlers).not.toContain('RTC_IT_SEC');
    expect(result.handlers).not.toContain('EXTI_Line17');
  });

  it('keeps F0 events independent on one vector, with one EXTI acknowledgement per line', () => {
    const cfg=config({alarmAEnable:true,alarmAInterrupt:false,wakeupEnable:true,wakeupInterrupt:true,
      timestampEnable:true,timestampInterrupt:true,wakeupClock:'ck_rtc_div2',wakeupCounter:0});
    normalizeRtc(cfg,f0);
    expect(cfg.irqs).toHaveLength(1);
    const r=rtcCode(cfg,f0);
    expect(r.init).toContain('RTC_SetWakeUpCounter(1U)');
    expect(r.sharedHandler).not.toContain('RTC_IT_ALRA');
    expect(r.sharedHandler).toContain('EXTI_Line19');
    expect(r.sharedHandler).toContain('EXTI_Line20');
    applyRtcVector(cfg.params!,f0,{...cfg.irqs![0]!,enabled:false});
    expect(rtcCode(cfg,f0).sharedHandler).toBe('');
    expect(rtcCode(cfg,'STM32F030F4Px').init).not.toContain('RTC_WakeUpCmd');
  });

  it('encodes BCD and both F4 alarms, then clears their shared EXTI only once', () => {
    const cfg=config({hourFormat:'12',timeHour:11,timeAmPm:'pm',timeMinute:53,dateYear:24,dateMonth:2,dateDay:31,
      alarmAEnable:true,alarmAInterrupt:true,alarmBEnable:true,alarmBInterrupt:true,
      alarmBHour:12,alarmBAmPm:'pm',alarmBMaskSeconds:true,alarmBSubSecondMask:'ss14_3',alarmBSubSeconds:22});
    const r=rtcCode(cfg,f4);
    expect(r.init).toContain('time.RTC_Minutes = 0x53U');
    expect(r.init).toContain('date.RTC_Date = 0x29U');
    expect(r.init).toContain('alarmB.RTC_AlarmTime.RTC_H12 = RTC_H12_PM');
    expect(r.init).toContain('alarmB.RTC_AlarmMask = RTC_AlarmMask_Seconds');
    expect(r.init).toContain('RTC_AlarmSubSecondConfig(RTC_Alarm_B, 22U, RTC_AlarmSubSecondMask_SS14_3)');
    expect(r.handlers.match(/RTC_ClearITPendingBit/g)).toHaveLength(2);
    expect(r.handlers.match(/EXTI_ClearITPendingBit/g)).toHaveLength(1);
    expect(rtcCode(config({dataFormat:'bin',timeMinute:53}),f4).init).toContain('time.RTC_Minutes = 53U');
  });
});
