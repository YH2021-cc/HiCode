# F1 外设字段与 RM0008/SPL 对照

状态说明：

- 已实现：面板可配置，生成对应 SPL 调用或寄存器字段
- 已验证：125 型号编译通过
- 未实现：当前没有面板字段

## ADC

| 字段 | SPL / 寄存器 | 状态 |
|---|---|---|
| Mode Independent | `ADC_Mode_Independent` | 已实现 |
| ScanConvMode | `ADC_ScanConvMode` | 已实现 |
| ContinuousConvMode | `ADC_ContinuousConvMode` | 已实现 |
| ExternalTrigConv | `ADC_ExternalTrigConv_*` | 已实现，按 ADC1/2、ADC3 过滤 |
| DataAlign | `ADC_DataAlign_Left/Right` | 已实现 |
| NbrOfChannel | `ADC_NbrOfChannel` | 已实现 |
| Regular channel | `ADC_RegularChannelConfig` | 已实现 |
| Regular sample time | `ADC_SampleTime_*` | 已实现，按 1–8 映射 |
| Injected channels | `ADC_InjectedChannelConfig` | 已实现 |
| Injected sample time | `ADC_SampleTime_*` | 已实现 |
| Injected sequencer | `ADC_InjectedSequencerLengthConfig` | 已实现 |
| Discontinuous | `ADC_DiscModeChannelCountConfig` / `ADC_DiscModeCmd` | 已实现 |
| Analog watchdog | `ADC_AnalogWatchdog*` | 已实现 |
| Watchdog channel | `ADC_AnalogWatchdogSingleChannelConfig` | 已实现 |
| EOC interrupt | `ADC_IT_EOC` / `ADC1_2_IRQHandler` / `ADC3_IRQHandler` / F100 `ADC1_IRQHandler` | 已验证 |
| DMA | `ADC_DMACmd` + DMA 通道 | 已实现 |

## DAC

| 字段 | SPL / 寄存器 | 状态 |
|---|---|---|
| Channel 1/2 | `DAC_Channel_1/2` | 已实现 |
| Trigger | `DAC_Trigger_*` | 已实现，双通道独立 |
| Wave generation | `DAC_WaveGeneration_*` | 已实现 |
| LFSR/triangle amplitude | `DAC_LFSRUnmask_*` / `DAC_TriangleAmplitude_*` | 已实现 |
| Output buffer | `DAC_OutputBuffer_*` | 已实现 |
| DMA | `DAC_DMACmd` + `DHR12R1/2` | 已实现，双缓冲分离 |
| DMA underrun | `DAC_IT_DMAUDR` | F100 已实现 |
| DAC IRQ | F100 `TIM6_DAC_IRQHandler` | 已验证 |

## TIM

| 字段 | SPL / 寄存器 | 状态 |
|---|---|---|
| Prescaler | `TIM_Prescaler` | 已实现 |
| Period | `TIM_Period` | 已实现 |
| Counter mode | `TIM_CounterMode_*` | 已实现 |
| Clock division | `TIM_CKD_DIV1/2/4` | 已实现 |
| ARR preload | `TIM_ARRPreloadConfig` | 已实现 |
| One pulse | `TIM_OnePulse` | 已实现 |
| Trigger output | `TIM_SelectOutputTrigger` | 已实现 |
| Slave mode | `TIM_SelectSlaveMode` | 已实现 |
| Trigger source | `TIM_SelectInputTrigger` | 已实现，默认 Disable |
| ETR polarity/prescaler/filter | `TIM_ETR*` | 已实现 |
| RCR | `TIM_RepetitionCounter` | 高级定时器 |
| Break polarity/filter/deadtime | `TIM_BDTRConfig` | 高级定时器 |
| Output compare mode | `TIM_OCMode_*` | 已实现 |
| Pulse | `TIM_Pulse` | 已实现 |
| OC polarity | `TIM_OCPolarity_*` | 已实现 |
| OC preload | `TIM_OCxPreloadConfig` | 已实现 |
| Fast mode | `TIM_OCxFastConfig` | 已实现 |
| CH idle state | `TIM_OCIdleState_*` | 高级定时器 |
| Input capture selection | `TIM_ICSelection_DirectTI/IndirectTI/TRC` | 已实现 |
| Input prescaler | `TIM_ICPSC_DIV1/2/4/8` | 已实现 |
| Input filter | `TIM_ICFilter` | 已实现 |
| Input polarity | `TIM_ICPolarity_Rising/Falling` | 已实现 |
| DMA CC/Update/Trigger/COM | `TIM_DMACmd` | 已实现，按通道启用过滤 |

## USART / UART

| 字段 | SPL | 状态 |
|---|---|---|
| Baud rate | `USART_BaudRate` | 已实现 |
| Word length | `USART_WordLength_8b/9b` | 已实现 |
| Stop bits | `USART_StopBits_*` | 已实现 |
| Parity | `USART_Parity_*` | 已实现 |
| Hardware flow control | `USART_HardwareFlowControl_*` | 已实现 |
| Mode | `USART_Mode_Rx/Tx` | 已实现 |
| DMA | `USART_DMACmd` | 已实现 |
| RXNE interrupt | `USART_IT_RXNE` | 已实现 |

## SPI

| 字段 | SPL | 状态 |
|---|---|---|
| Direction | `SPI_Direction_*` | 已实现 |
| Mode | `SPI_Mode_Master/Slave` | 已实现 |
| Data size | `SPI_DataSize_8b/16b` | 已实现 |
| CPOL/CPHA | `SPI_CPOL_*` / `SPI_CPHA_*` | 已实现 |
| NSS | `SPI_NSS_*` | 已实现 |
| Baud rate prescaler | `SPI_BaudRatePrescaler_*` | 已实现 |
| First bit | `SPI_FirstBit_*` | 已实现 |
| CRC | `SPI_CRC_*` | 已实现 |
| DMA | `SPI_I2S_DMACmd` | 已实现 |

## I2C

| 字段 | SPL | 状态 |
|---|---|---|
| Clock speed | `I2C_ClockSpeed` | 已实现 |
| Duty cycle | `I2C_DutyCycle_*` | 已实现 |
| Own address | `I2C_OwnAddress1` | 已实现 |
| Ack | `I2C_Ack_*` | 已实现 |
| Addressing mode | `I2C_AcknowledgedAddress_*` | 已实现 |
| DMA | `I2C_DMACmd` | 已实现 |
| Event/error interrupt | `I2C_IT_EVT/ERR` | 已实现 |

## CAN

| 字段 | SPL | 状态 |
|---|---|---|
| Prescaler | `CAN_Prescaler` | 已实现 |
| Mode | `CAN_Mode_*` | 已实现 |
| Sync jump width | `CAN_SJW_*` | 已实现 |
| BS1/BS2 | `CAN_BS1_*` / `CAN_BS2_*` | 已实现 |
| Auto bus off | `CAN_ABOM` | 已实现 |
| Auto wake up | `CAN_AWUM` | 已实现 |
| Auto retransmission | `CAN_NART` | 已实现 |
| Receive FIFO locked | `CAN_RFLM` | 已实现 |
| Transmit FIFO priority | `CAN_TXFP` | 已实现 |
| Filter bank/mode/scale/FIFO | `CAN_FilterInit` | 已实现 |
| RX0/RX1 interrupt | `CAN_IT_FMP0/FMP1` | 已实现 |

## SDIO

| 字段 | SPL | 状态 |
|---|---|---|
| Clock edge | `SDIO_ClockEdge_*` | 已实现 |
| Clock bypass | `SDIO_ClockBypass_*` | 已实现 |
| Clock power save | `SDIO_ClockPowerSave_*` | 已实现 |
| Bus wide | `SDIO_BusWide_*` | 已实现 |
| Hardware flow control | `SDIO_HardwareFlowControl_*` | 已实现 |
| DMA | `SDIO_DMACmd` | 已实现 |

## FSMC NOR

| 字段 | SPL | 状态 |
|---|---|---|
| Bank | `FSMC_Bank1_NORSRAM*` | 已实现 |
| Data/address mux | `FSMC_DataAddressMux_*` | 已实现 |
| Memory type | `FSMC_MemoryType_*` | 已实现 |
| Data width | `FSMC_MemoryDataWidth_*` | 已实现 |
| Burst access | `FSMC_BurstAccessMode_*` | 已实现 |
| Wait signal | `FSMC_WaitSignal_*` | 已实现 |
| Extended mode | `FSMC_ExtendedMode_*` | 已实现 |
| Read timing | `FSMC_ReadWriteTimingStruct` | 已实现 |
| Write timing | `FSMC_WriteTimingStruct` | 已实现，读写独立 |

## FSMC NAND / PC Card

| 字段 | SPL | 状态 |
|---|---|---|
| Wait feature | `FSMC_Waitfeature_*` | 已实现 |
| Data width | `FSMC_MemoryDataWidth_*` | 已实现 |
| ECC / page size | `FSMC_ECC_*` / `FSMC_ECCPageSize_*` | 已实现 |
| TCLR/TAR | `FSMC_TCLRSetupTime` / `FSMC_TARSetupTime` | 已实现 |
| Common timing | `FSMC_CommonSpaceTimingStruct` | 已实现 |
| Attribute timing | `FSMC_AttributeSpaceTimingStruct` | 已实现 |
| IO timing | `FSMC_IOSpaceTimingStruct` | 已实现 |
| HiZ setup | `FSMC_HiZSetupTime` | 已实现 |

## RTC

| 字段 | SPL | 状态 |
|---|---|---|
| Clock source LSE/LSI/HSE128 | `RCC_RTCCLKSource_*` | 已实现 |
| Prescaler | `RTC_SetPrescaler` | 已实现 |
| Alarm | `RTC_SetAlarm` | 已实现 |
| Alarm interrupt | `RTC_IT_ALR` + `RTCAlarm_IRQn` | 已实现 |

## IWDG / WWDG / CRC / DMA

| 外设 | 字段 | 状态 |
|---|---|---|
| IWDG | Prescaler / Reload | 已实现 |
| WWDG | Prescaler / Window / Counter | 已实现 |
| CRC | Polynomial / Init | 已实现 |
| DMA | Direction / Buffer / Priority / Mode | 已实现 |

## 自动审计

- 中断向量：2462 项，0 缺失
- NVIC IRQ 名称：2462 项，0 缺失
- 外设引脚：2101 项，0 缺失
- 外设总线：2630 项，0 错误
- DMA 能力：5466 项，0 失败
- 最大主频：125 项，0 错误
- 全外设编译：125/125
