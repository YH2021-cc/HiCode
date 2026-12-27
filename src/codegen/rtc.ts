import { RTC_DEFAULTS, rtcCapabilities, rtcClock, rtcEvents, rtcInterrupts } from '../core/rtc.js';
import type { PeripheralConfig } from '../core/types.js';

export function rtcCode(cfg: PeripheralConfig, device: string, hse?: number, div?: number) {
  const {f0,f1,dual,wakeup} = rtcCapabilities(device);
  const clock = rtcClock(device,String(cfg.params?.clockSource??'lse'),hse,div);
  const p:Record<string,unknown> = {...RTC_DEFAULTS,...clock.params,...cfg.params};
  const {enabled} = rtcInterrupts(cfg,device);
  const lines:string[] = [];
  const emit = (line:string) => lines.push('    '+line);
  const n = (key:string, max:number, min=0) =>
    Math.min(max,Math.max(min,Math.trunc(Number(p[key]))||0));
  const sources = rtcEvents(device).map(e=>e.source);
  if(f1) {
    emit('RTC_WaitForSynchro();');
    emit('RTC_WaitForLastTask();');
    emit('RTC_ITConfig('+sources.join(' | ')+', DISABLE);');
    emit('RTC_WaitForLastTask();');
    emit('RTC_SetPrescaler('+n('prescaler',1048575)+'U);');
    emit('RTC_WaitForLastTask();');
    emit('if (BKP_ReadBackupRegister(BKP_DR1) != STL_RTC_INIT_MAGIC) {');
    emit('    RTC_SetCounter(0U);');
    emit('    RTC_WaitForLastTask();');
    emit('    BKP_WriteBackupRegister(BKP_DR1, STL_RTC_INIT_MAGIC);');
    emit('}');
    const output = p.calibrationOutput?'CalibClock':p.output==='alarmA'?'Alarm':p.output==='second'?'Second':'None';
    emit('BKP_RTCOutputConfig(BKP_RTCOutputSource_'+output+');');
    emit('BKP_SetRTCCalibrationValue('+n('calibrationValue',127)+'U);');
    if(p.alarmAEnable){
      emit('RTC_SetAlarm('+n('alarmValue',0xffffffff)+'U);');
      emit('RTC_WaitForLastTask();');
    }
  } else {
    const twelve = String(p.hourFormat)==='12';
    const bcd = p.dataFormat==='bcd';
    const format = bcd?'RTC_Format_BCD':'RTC_Format_BIN';
    const encode = (v:number) => bcd?'0x'+String(v).padStart(2,'0')+'U':v+'U';
    const time = (dest:string,key:string) => {
      emit(dest+'.RTC_Hours = '+encode(n(key+'Hour',twelve?12:23,twelve?1:0))+';');
      emit(dest+'.RTC_Minutes = '+encode(n(key+'Minute',59))+';');
      emit(dest+'.RTC_Seconds = '+encode(n(key+'Second',59))+';');
      emit(dest+'.RTC_H12 = RTC_H12_'+(twelve&&p[key+'AmPm']==='pm'?'PM':'AM')+';');
    };
    emit('RTC_InitTypeDef init;');
    emit('RTC_TimeTypeDef time;');
    emit('RTC_DateTypeDef date;');
    emit('RTC_ITConfig('+sources.join(' | ')+', DISABLE);');
    emit('RTC_StructInit(&init);');
    emit('init.RTC_HourFormat = RTC_HourFormat_'+(twelve?'12':'24')+';');
    emit('init.RTC_AsynchPrediv = '+n('asyncPrescaler',127)+'U;');
    emit('init.RTC_SynchPrediv = '+n('syncPrescaler',32767)+'U;');
    emit('if (RTC_Init(&init) == ERROR) return;');
    time('time','time');
    emit('if (RTC_SetTime('+format+', &time) == ERROR) return;');
    const year=n('dateYear',99), month=n('dateMonth',12,1);
    const days = new Date(Date.UTC(2000+year,month,0)).getUTCDate();
    emit('date.RTC_Year = '+encode(year)+';');
    emit('date.RTC_Month = '+encode(month)+';');
    emit('date.RTC_Date = '+encode(n('dateDay',days,1))+';');
    emit('date.RTC_WeekDay = '+n('dateWeekDay',7,1)+'U;');
    emit('if (RTC_SetDate('+format+', &date) == ERROR) return;');
    for(const letter of dual?['A','B']:['A']){
      const key='alarm'+letter, id='RTC_Alarm_'+letter;
      emit('if (RTC_AlarmCmd('+id+', DISABLE) == ERROR) return;');
      if(!p[key+'Enable'])continue;
      const weekly=p[key+'DateWeekDaySel']==='weekday';
      const mask=['DateWeekDay','Hours','Minutes','Seconds'].filter(x=>p[key+'Mask'+x]).map(x=>'RTC_AlarmMask_'+x);
      emit('RTC_AlarmTypeDef '+key+';');
      emit('RTC_AlarmStructInit(&'+key+');');
      time(key+'.RTC_AlarmTime',key);
      emit(key+'.RTC_AlarmMask = '+(mask.join(' | ')||'RTC_AlarmMask_None')+';');
      emit(key+'.RTC_AlarmDateWeekDaySel = RTC_AlarmDateWeekDaySel_'+(weekly?'WeekDay':'Date')+';');
      emit(key+'.RTC_AlarmDateWeekDay = '+encode(n(key+'Date',weekly?7:31,1))+';');
      emit('RTC_SetAlarm('+format+', '+id+', &'+key+');');
      const sub=String(p[key+'SubSecondMask']);
      const bits=/^ss14(?:_(?:[1-9]|1[0-3]))?$/.test(sub)?sub.toUpperCase():sub==='none'?'None':'All';
      emit('RTC_AlarmSubSecondConfig('+id+', '+n(key+'SubSeconds',32767)+'U, RTC_AlarmSubSecondMask_'+bits+');');
      emit('RTC_AlarmCmd('+id+', ENABLE);');
    }
    if(wakeup){
      emit('if (RTC_WakeUpCmd(DISABLE) == ERROR) return;');
      if(p.wakeupEnable){
        const src=String(p.wakeupClock);
        const divisor=/^ck_rtc_div(2|4|8|16)$/.exec(src)?.[1];
        const mux=divisor?'RTCCLK_Div'+divisor:src==='ck_spre_17bits'?'CK_SPRE_17bits':'CK_SPRE_16bits';
        emit('RTC_WakeUpClockConfig(RTC_WakeUpClock_'+mux+');');
        emit('RTC_SetWakeUpCounter('+n('wakeupCounter',65535,divisor==='2'?1:0)+'U);');
        emit('RTC_WakeUpCmd(ENABLE);');
      }
    }
    const ts=p.timestampEnable;
    emit('RTC_TimeStampCmd(RTC_TimeStampEdge_'+(p.timestampEdge==='falling'?'Falling':'Rising')+', '+(ts?'ENABLE':'DISABLE')+');');
    const output = ts||p.calibrationOutput?'Disable':p.output==='alarmA'?'AlarmA':dual&&p.output==='alarmB'?'AlarmB':wakeup&&p.output==='wakeup'?'WakeUp':'Disable';
    emit('RTC_CalibOutputCmd(DISABLE);');
    emit('RTC_OutputConfig(RTC_Output_'+output+', RTC_OutputPolarity_'+(p.outputPolarity==='low'?'Low':'High')+');');
    const value=n('calibrationValue',511), plus=p.calibrationSign==='positive'&&value>0;
    emit('RTC_SmoothCalibConfig(RTC_SmoothCalibPeriod_32sec, RTC_SmoothCalibPlusPulses_'+(plus?'Set':'Reset')+', '+(plus?512-value:value)+'U);');
    if(!ts&&p.calibrationOutput)emit('RTC_CalibOutputCmd(ENABLE);');
  }
  const exti = [...new Set(enabled.map(e=>e.line).filter(Boolean))];
  if(exti.length){
    emit('EXTI_InitTypeDef exti;');
    emit('exti.EXTI_Mode = EXTI_Mode_Interrupt;');
    emit('exti.EXTI_Trigger = EXTI_Trigger_Rising;');
    emit('exti.EXTI_LineCmd = ENABLE;');
    for(const line of exti){
      emit('exti.EXTI_Line = EXTI_Line'+line+';');
      emit('EXTI_ClearITPendingBit(EXTI_Line'+line+');');
      emit('EXTI_Init(&exti);');
    }
  }
  for(const e of enabled){
    emit('RTC_ClearITPendingBit('+e.source+');');
    if(f1)emit('RTC_WaitForLastTask();');
    emit('RTC_ITConfig('+e.source+', ENABLE);');
    if(f1)emit('RTC_WaitForLastTask();');
  }
  const body = (irq:string) => {
    const events=enabled.filter(e=>e.irq===irq);
    return events.map(e=>'    if (RTC_GetITStatus('+e.source+') != RESET) {\n'+
      '        RTC_ClearITPendingBit('+e.source+');\n'+(f1?'        RTC_WaitForLastTask();\n':'')+'    }\n').join('')+
      [...new Set(events.map(e=>e.line).filter(Boolean))].map(l=>'    EXTI_ClearITPendingBit(EXTI_Line'+l+');\n').join('');
  };
  const handlers=[...new Set(enabled.map(e=>e.irq))].map(irq=>
    'void '+irq.replace(/_IRQn$/,'_IRQHandler')+'(void)\n{\n'+body(irq)+'}\n').join('\n');
  return {params:p,init:lines.join('\n'),handlers,sharedHandler:f0?body('RTC_IRQn'):'',exti:exti.length>0};
}
