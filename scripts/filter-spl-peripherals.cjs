const fs=require('fs');
const allow={
  f1:new Set(['ADC','BKP','CAN','CEC','CRC','DAC','DBGMCU','DMA','EXTI','FLASH','FSMC','GPIO','I2C','IWDG','PWR','RCC','RTC','SDIO','SPI','TIM','USART','WWDG']),
  f4:new Set(['ADC','CAN','CEC','CRC','CRYP','DAC','DBGMCU','DCMI','DMA','DMA2D','DSI','EXTI','FLASH','FMC','FMPI2C','FSMC','GPIO','HASH','I2C','IWDG','LPTIM','LTDC','PWR','QSPI','RCC','RNG','RTC','SAI','SDIO','SPDIFRX','SPI','SYSCFG','TIM','USART','WWDG']),
};
const base=(instance)=>{
  if(/^GPIO/.test(instance))return 'GPIO';
  if(/^UART/.test(instance))return 'USART';
  if(/^I2S/.test(instance))return 'I2S';
  if(/^USB/.test(instance))return 'USB';
  if(/^ETH/.test(instance))return 'ETH';
  if(/^FMC$/.test(instance))return 'FMC';
  const m=instance.match(/^([A-Z]+)\d+$/); if(m)return m[1];
  return instance.replace(/\d+$/,'');
};
for(const [dir,key] of [['packs/st.stm32f4/devices','f4'],['packs/st.stm32f1/devices','f1']]){
  for(const file of fs.readdirSync(dir)){
    if(!file.endsWith('.json'))continue;
    const p=dir+'/'+file; const d=JSON.parse(fs.readFileSync(p,'utf8'));
    d.peripherals=(d.peripherals||[]).filter(x=>allow[key].has(base(x.instance)));
    fs.writeFileSync(p,JSON.stringify(d,null,2));
  }
}
console.log('filtered by SPL allowlist');
