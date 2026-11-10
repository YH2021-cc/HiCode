import { describe, expect, it } from 'vitest';
import { renderGd32Project } from '../src/codegen/gd32.js';
import { getCodegenBackend } from '../src/codegen/backends.js';
import type { ResolvedProject } from '../src/core/types.js';

describe('GD32 vendor backend', () => {
  const project = {
    file: {
      name: 'gd32-demo',
      device: { id: 'gd.gd32f10x/GD32F103C8', package: 'LQFP48', pack: 'gd.gd32f10x@0.1.0' },
      sdk: { adapter: 'gd32-spl', path: '', mode: 'copy' },
      toolchain: { id: 'cmake-gcc', compiler: 'gcc' },
      pins: {},
      peripherals: {},
    },
    pins: [
      { name: 'PA0', port: 'A', index: 0, signal: 'GPIO_Output', label: 'LED', mode: 'gpio-out' },
      { name: 'PA1', port: 'A', index: 1, signal: 'GPIO_Input', label: 'KEY', mode: 'gpio-in' },
    ],
  } as unknown as ResolvedProject;

  it('注册 GD32 CodegenBackend', () => {
    expect(getCodegenBackend('gd32-spl')?.render).toBe(renderGd32Project);
  });

  it('生成 GD32 main.h 引脚宏和 main.c', () => {
    const files = renderGd32Project(project);
    const mainH = files.find((file) => file.path === 'Core/Inc/main.h')?.content ?? '';
    const mainC = files.find((file) => file.path === 'Core/Src/main.c')?.content ?? '';
    expect(mainH).toContain('#define LED_Pin GPIO_PIN_0');
    expect(mainH).toContain('#define KEY_Pin GPIO_PIN_1');
    expect(mainC).toContain('MG_GPIO_Init()');
    const gpioC = files.find((file) => file.path === 'Core/Src/mg_gpio.c')?.content ?? '';
    expect(gpioC).toContain('rcu_periph_clock_enable(RCU_GPIOA)');
    expect(gpioC).toContain('gpio_init(GPIOA, GPIO_MODE_OUT_PP');
    expect(files.some((file) => file.path === 'Core/Src/startup_gd32f10x_md.s')).toBe(true);
    expect(files.some((file) => file.path === 'CMakeLists.txt')).toBe(true);
  });

  it('生成 GD32 USART 代码', () => {
    const uartProject = {
      ...project,
      pins: [
        ...project.pins,
        { name: 'PA9', port: 'A', index: 9, signal: 'USART1_TX', mode: 'af' },
        { name: 'PA10', port: 'A', index: 10, signal: 'USART1_RX', mode: 'af' },
      ],
      uarts: [{ instance: 'USART1', baudRate: 115200, wordLength: '8b', parity: 'none', stopBits: '1', clockHz: 108000000, mode: 'Asynchronous', base: '0x40013800', bus: 'APB2', irq: [] }],
    } as unknown as ResolvedProject;
    const files = renderGd32Project(uartProject);
    const uart = files.find((file) => file.path === 'Core/Src/mg_uart.c')?.content ?? '';
    const main = files.find((file) => file.path === 'Core/Src/main.c')?.content ?? '';
    expect(uart).toContain('usart_baudrate_set(USART1, 115200U)');
    expect(uart).toContain('USART_WL_8BIT');
    expect(uart).toContain('gpio_init(GPIOA, GPIO_MODE_AF_PP');
    expect(main).toContain('MG_UART1_Init()');
  });

  it('生成 GD32 USART0 重映射代码', () => {
    const remapProject = {
      ...project,
      pins: [...project.pins, { name: 'PB6', port: 'B', index: 6, signal: 'USART0_TX', mode: 'af' }, { name: 'PB7', port: 'B', index: 7, signal: 'USART0_RX', mode: 'af' }],
      uarts: [{ instance: 'USART0', baudRate: 115200, wordLength: '8b', parity: 'none', stopBits: '1', clockHz: 108000000, mode: 'Asynchronous', base: '0x40013800', bus: 'APB2', irq: [] }],
    } as unknown as ResolvedProject;
    const uart = renderGd32Project(remapProject).find((file) => file.path === 'Core/Src/mg_uart.c')?.content ?? '';
    expect(uart).toContain('gpio_pin_remap_config(GPIO_USART0_REMAP, ENABLE)');
    expect(uart).toContain('usart_baudrate_set(USART0');
  });

  it('生成 GD32 TIM 代码', () => {
    const timerProject = {
      ...project,
      file: { ...project.file, peripherals: { TIM2: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999 } } } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(timerProject);
    const timer = files.find((file) => file.path === 'Core/Src/mg_timer.c')?.content ?? '';
    const main = files.find((file) => file.path === 'Core/Src/main.c')?.content ?? '';
    expect(timer).toContain('timer_init(TIMER1, &initpara)');
    expect(timer).toContain('initpara.prescaler = 71U');
    expect(timer).toContain('initpara.period = 999U');
    expect(timer).toContain('TIMER_OC_MODE_PWM0');
    expect(main).toContain('MG_TIMER1_Init()');
  });

  it('生成 GD32 TIMER3 重映射与 PWM 引脚', () => {
    const timerProject = {
      ...project,
      pins: [...project.pins, { name: 'PD12', port: 'D', index: 12, signal: 'TIMER3_CH0', mode: 'af' }],
      file: { ...project.file, peripherals: { TIMER3: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999 } } } },
    } as unknown as ResolvedProject;
    const timer = renderGd32Project(timerProject).find((file) => file.path === 'Core/Src/mg_timer.c')?.content ?? '';
    expect(timer).toContain('gpio_pin_remap_config(GPIO_TIMER3_REMAP, ENABLE)');
    expect(timer).toContain('gpio_init(GPIOD, GPIO_MODE_AF_PP');
  });

  it('生成 GD32 NVIC 代码', () => {
    const nvicProject = {
      ...project,
      file: { ...project.file, nvic: { core: [{ name: 'USART1', irq: 'USART1_IRQn', enabled: true, preempt: 1, sub: 0 }] } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(nvicProject);
    const nvic = files.find((file) => file.path === 'Core/Src/mg_nvic.c')?.content ?? '';
    expect(nvic).toContain('nvic_irq_enable(USART1_IRQn, 1U, 0U)');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_NVIC_Init()');
  });

  it('生成 GD32 ADC 代码', () => {
    const adcProject = {
      ...project,
      pins: [...project.pins, { name: 'PA0', port: 'A', index: 0, signal: 'ADC0_IN0', mode: 'analog' }],
      file: { ...project.file, peripherals: { ADC0: { mode: 'Enabled', params: {} } } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(adcProject);
    const adc = files.find((file) => file.path === 'Core/Src/mg_adc.c')?.content ?? '';
    expect(adc).toContain('adc_deinit(ADC0)');
    expect(adc).toContain('ADC_CHANNEL_0');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_ADC0_Init()');
  });

  it('生成 GD32 DMA 代码', () => {
    const dmaProject = {
      ...project,
      file: { ...project.file, peripherals: { USART1: { mode: 'Asynchronous', dma: [{ request: 'USART1_RX', stream: 'DMA1 Channel5' }] } } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(dmaProject);
    const dma = files.find((file) => file.path === 'Core/Src/mg_dma.c')?.content ?? '';
    expect(dma).toContain('dma_init(DMA0, DMA_CH5');
    expect(dma).toContain('USART_DATA(USART1)');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_DMA_Init()');
  });

  it('生成 GD32 DAC 代码', () => {
    const dacProject = {
      ...project,
      pins: [...project.pins, { name: 'PA4', port: 'A', index: 4, signal: 'DAC_OUT1', mode: 'analog' }],
      file: { ...project.file, peripherals: { DAC: { mode: 'Enabled', params: {} } } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(dacProject);
    const dac = files.find((file) => file.path === 'Core/Src/mg_dac.c')?.content ?? '';
    expect(dac).toContain('dac_enable(DAC0)');
    expect(dac).toContain('dac_data_set(DAC0, DAC_ALIGN_12B_R');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_DAC_Init()');
  });

  it('生成 GD32 SPI 代码', () => {
    const spiProject = {
      ...project,
      pins: [...project.pins, { name: 'PA5', port: 'A', index: 5, signal: 'SPI0_SCK', mode: 'af' }, { name: 'PA6', port: 'A', index: 6, signal: 'SPI0_MISO', mode: 'af' }, { name: 'PA7', port: 'A', index: 7, signal: 'SPI0_MOSI', mode: 'af' }],
      file: { ...project.file, peripherals: { SPI0: { mode: 'Enabled', params: {} } } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(spiProject);
    const spi = files.find((file) => file.path === 'Core/Src/mg_spi.c')?.content ?? '';
    expect(spi).toContain('spi_init(SPI0, &initpara)');
    expect(spi).toContain('SPI_PSC_8');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_SPI0_Init()');
  });

  it('生成 GD32 SPI0 重映射代码', () => {
    const spiProject = {
      ...project,
      pins: [...project.pins, { name: 'PB3', port: 'B', index: 3, signal: 'SPI0_SCK', mode: 'af' }, { name: 'PB4', port: 'B', index: 4, signal: 'SPI0_MISO', mode: 'af' }, { name: 'PB5', port: 'B', index: 5, signal: 'SPI0_MOSI', mode: 'af' }],
      file: { ...project.file, peripherals: { SPI0: { mode: 'Enabled', params: {} } } },
    } as unknown as ResolvedProject;
    const spi = renderGd32Project(spiProject).find((file) => file.path === 'Core/Src/mg_spi.c')?.content ?? '';
    expect(spi).toContain('gpio_pin_remap_config(GPIO_SPI0_REMAP, ENABLE)');
  });

  it('生成 GD32 看门狗代码', () => {
    const wdgProject = {
      ...project,
      file: { ...project.file, peripherals: { IWDG: { mode: 'Enabled', params: { reload: 625 } } } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(wdgProject);
    const wdg = files.find((file) => file.path === 'Core/Src/mg_wdg.c')?.content ?? '';
    expect(wdg).toContain('fwdgt_config(625U, FWDGT_PSC_DIV64)');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_WDG_Init()');
  });

  it('生成 GD32 I2C 代码', () => {
    const i2cProject = {
      ...project,
      pins: [...project.pins, { name: 'PB6', port: 'B', index: 6, signal: 'I2C0_SCL', mode: 'af' }, { name: 'PB7', port: 'B', index: 7, signal: 'I2C0_SDA', mode: 'af' }],
      file: { ...project.file, peripherals: { I2C0: { mode: 'Enabled', params: {} } } },
    } as unknown as ResolvedProject;
    const files = renderGd32Project(i2cProject);
    const i2c = files.find((file) => file.path === 'Core/Src/mg_i2c.c')?.content ?? '';
    expect(i2c).toContain('i2c_clock_config(I2C0, 100000U');
    expect(i2c).toContain('GPIO_MODE_AF_OD');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_I2C0_Init()');
  });

  it('生成 GD32 RTC 代码', () => {
    const rtcProject = { ...project, file: { ...project.file, peripherals: { RTC: { mode: 'Enabled', params: {} } } } } as unknown as ResolvedProject;
    const files = renderGd32Project(rtcProject);
    const rtc = files.find((file) => file.path === 'Core/Src/mg_rtc.c')?.content ?? '';
    expect(rtc).toContain('rtc_prescaler_set(32767U)');
    expect(rtc).toContain('RCU_LXTAL');
    expect(files.find((file) => file.path === 'Core/Src/main.c')?.content).toContain('MG_RTC_Init()');
  });

  it('生成 GD32 时钟文件', () => {
    const files = renderGd32Project(project);
    expect(files.find((file) => file.path === 'Core/Src/mg_clock.c')?.content).toContain('RCU_PLL_MUL27');
  });

  it('生成 GD32 MDK 工程', () => {
    const mdk = { ...project, file: { ...project.file, toolchain: { id: 'mdk', compiler: 'armcc' } } } as unknown as ResolvedProject;
    const files = renderGd32Project(mdk);
    const projectFile = files.find((file) => file.path === 'Project.uvprojx')?.content ?? '';
    expect(projectFile).toContain('<Device>GD32F103C8</Device>');
    expect(projectFile).toContain('USE_STDPERIPH_DRIVER,GD32F10X_MD');
    expect(projectFile).toContain('startup_gd32f10x_md.s');
    expect(files.some((file) => file.path === 'CMakeLists.txt')).toBe(false);
  });

  it('生成 GD32 启动向量和链接脚本', () => {
    const files = renderGd32Project(project);
    const startup = files.find((file) => file.path.endsWith('.s'))?.content ?? '';
    const linker = files.find((file) => file.path.endsWith('.ld'))?.content ?? '';
    expect(startup).toContain('g_pfnVectors');
    expect(startup).toContain('SystemInit');
    expect(linker).toContain('FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 64K');
    expect(linker).toContain('RAM (xrw)  : ORIGIN = 0x20000000, LENGTH = 20K');
  });
});
