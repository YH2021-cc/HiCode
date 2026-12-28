// Keep the editor, pin solver and SPL renderer on the same physical signal set.
export function singleWire(mode: string) {
  return mode.includes('Single Wire') || mode === 'SmartCard';
}

export function serialRoles(mode: string, params: Record<string, unknown>) {
  const roles = singleWire(mode) || params.dataDirection === 'tx' ? ['TX']
    : params.dataDirection === 'rx' ? ['RX'] : ['TX', 'RX'];
  if (mode === 'Synchronous' || mode === 'SmartCard') roles.push('CK');
  const flow = String(params.flowControl ?? 'none');
  if (['rtscts','rts_cts','cts_rts'].includes(flow)) roles.push('RTS','CTS');
  else if (flow === 'rts' || flow === 'cts') roles.push(flow.toUpperCase());
  return roles;
}

// F1 selects each USART's route as a group. CTS and RTS stay on PB13/14 for partial USART3.
export const serialGroups: Record<string,string[][]> = {
  USART1: [['PA9','PA10','PA8','PA11','PA12'], ['PB6','PB7','PA8','PA11','PA12']],
  USART2: [['PA2','PA3','PA4','PA0','PA1'], ['PD5','PD6','PD7','PD3','PD4']],
  USART3: [['PB10','PB11','PB12','PB13','PB14'], ['PC10','PC11','PC12','PB13','PB14'], ['PD8','PD9','PD10','PD11','PD12']],
};
