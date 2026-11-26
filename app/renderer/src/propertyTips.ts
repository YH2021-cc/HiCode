const EXPLICIT: Record<string, string> = {
  'Clock transition on which the bit capture is made': '选择 SDIO_CK 的采样边沿：上升沿或下降沿',
  'SDIO Clock divider bypass': '旁路 SDIOCLK 分频器，使 SDIO_CK 直接使用 SDIOCLK',
  'SDIO Clock output enable when the bus is idle': '总线空闲时是否继续输出 SDIO_CK；关闭可降低功耗',
  'SDIO hardware flow control': '启用 SDIO 硬件流控，使用方向/中断信号协调数据传输',
  'SDIOCLK clock divide factor': 'SDIOCLK 分频系数：SDIO_CK = SDIOCLK / (2 + 分频值)',
  'Generate Delay Files': '生成 mg_delay.h / mg_delay.c，提供 MG_DelayUs / MG_DelayMs',
  Mode: '选择外设工作模式；不同模式会改变可用参数和引脚功能',
  'Clock Prescaler': 'ADC 时钟分频：ADC 时钟 = PCLK2 / 分频值，越低越稳但转换越慢',
  'Data Alignment': '数据对齐：右对齐低位对齐，左对齐高位对齐',
  'Scan Conversion Mode': '扫描模式：按 Rank 顺序依次转换多个通道，通常配合 DMA',
  'Continuous Conversion Mode': '连续转换：一次启动后不断重复转换，直到手动停止',
  'Discontinuous Conversion Mode': '间断模式：每次触发只转换指定数量通道',
  'Number Of Conversion': '规则组转换通道数',
  'Number Of Conversions': '注入组转换通道数',
  'External Trigger Conversion Source': '规则组触发源：软件或定时器/EXTI 事件',
  'External Trigger Conversion Edge': '外部触发边沿：上升沿、下降沿或双边沿',
  Channel: '通道选择：ADC 输入通道或内部温度/Vrefint/Vbat 通道',
  'Sampling Time': '采样保持时间：越长越准，但转换越慢',
  'Enable Analog WatchDog Mode': '模拟看门狗：转换值超出上下限时产生中断',
  'Watchdog Mode': '看门狗监控模式：单通道或全部规则/注入通道',
  'Watchdog High Threshold': '模拟看门狗上限',
  'Watchdog Low Threshold': '模拟看门狗下限',
  Resolution: 'ADC 分辨率：12/10/8/6 位，位数越低越快',
  'End Of Conversion Selection': '转换结束标志：单通道结束或整个序列结束',
  'DMA Continuous Requests': 'DMA 连续请求：持续产生 DMA 请求直到传输完成',
  'Baud Rate': '波特率：每秒传输位数；CAN 中为 APB1/(预分频×位时间 TQ 数)',
  'Word Length': '字长：一帧数据位数，通常 8/9 位',
  Parity: '校验位：无校验、偶校验或奇校验',
  'Stop Bits': '停止位：一帧结束的停止位长度',
  'Hardware Flow Control': '硬件流控：使用 RTS/CTS 控制发送节奏',
  'Hardware Flow Control (RS232)': 'RS232 硬件流控：使用 RTS/CTS 引脚',
  'Over Sampling': '过采样：多次采样求平均，提高有效分辨率',
  Prescaler: '预分频：输入时钟除以该值',
  'Prescaler (PSC)': '定时器预分频 PSC：计数时钟 = 定时器时钟 / (PSC+1)',
  'Prescaler (for Time Quantum)': 'CAN 时间量子预分频：APB1 / (PSC+1)',
  'Counter Period (ARR)': '计数周期 ARR：计数器计到该值后溢出',
  'Counter Mode': '计数模式：向上、向下或中央对齐',
  'Clock Division': '时钟分频：定时器内部采样时钟附加分频',
  'Auto-reload Preload': '自动重装载预装载：更新事件时生效，避免波形抖动',
  'Repetition Counter (RCR)': '重复计数：每 N 次溢出产生一次更新事件',
  Pulse: '比较值 CCR：决定 PWM 占空比',
  Polarity: '输出极性：高电平有效或低电平有效',
  'Output Polarity': '输出极性：高电平有效或低电平有效',
  'Idle State': '空闲状态：定时器停止时输出电平',
  'CH Idle State': '通道空闲状态：定时器停止时输出电平',
  'Break State': '刹车状态：刹车有效时输出电平',
  'Dead Time': '死区时间：互补 PWM 上下管切换等待时间，防止直通',
  'Break Enable': '刹车使能：开启刹车输入保护',
  'Break Filter': '刹车滤波器：滤除刹车输入毛刺',
  'Break Polarity': '刹车极性：刹车输入高/低有效',
  'Automatic Output': '自动输出：刹车后自动恢复输出',
  'One Pulse Mode': '单脉冲模式：触发一次后产生一个脉冲',
  'Encoder Mode': '编码器模式：正交编码器计数',
  'Input Capture Prescaler': '输入捕获预分频',
  'Input Capture Selection': '输入捕获映射到哪个通道',
  'Input Filter': '输入滤波器：滤除输入毛刺',
  'Output Compare Mode': '输出比较模式：PWM、翻转、强制电平等',
  'Output Compare Preload': '输出比较预装载',
  'Trigger Output (TRGO)': '触发输出 TRGO：作为其他外设的触发源',
  'Master/Slave Mode': '主/从模式：选择触发输入输出关系',
  'Frame Format': 'SPI 帧格式：Motorola/TI 等',
  'Data Size': 'SPI 数据帧长度：4~16 位',
  'First Bit': '位序：先发送 MSB 或 LSB',
  'Baud Rate Prescaler': 'SPI 波特率分频：SPI 时钟 = PCLK / 分频',
  'Clock Polarity (CPOL)': '时钟极性：空闲时 SCK 为高或低',
  'Clock Phase (CPHA)': '时钟相位：第一个或第二个边沿采样',
  NSS: '片选信号：硬件 NSS 或软件片选',
  'NSS Output': 'NSS 输出：多主模式下是否驱动 NSS',
  'I2C Clock Speed (Hz)': 'I2C 时钟频率：100k/400k/1M',
  'I2C Mode': 'I2C 模式：I2C 或 SMBus',
  'I2C Speed Mode': 'I2C 速度模式：标准/快速/快速+',
  'Fast Mode Duty Cycle': '快速模式占空比：SCL 低/高电平比例',
  'Primary Address Length selection': '从机地址长度：7 位或 10 位',
  'Primary slave address': '本机作为 I2C 从机时的 7/10 位地址',
  'Secondary slave address': '第二从机地址',
  'General Call address detection': '通用呼叫地址 0x00 检测',
  'Acknowledge Enable': '应答使能：收到数据后是否自动回 ACK',
  'Clock No Stretch Mode': '禁止时钟延展',
  'Dual Address Acknowledged': '双地址应答',
  'Automatic Retransmission': 'Disable：发送失败不自动重传（CAN_NART=ENABLE）；Enable：自动重传',
  'Automatic Retransmission (NART)': 'Disable：发送失败不自动重传（CAN_NART=ENABLE）；Enable：自动重传',
  'Automatic Bus-Off Management': 'Enable：进入 Bus-Off 后自动恢复；Disable：需要软件重新初始化',
  'Automatic Wake-Up Mode': 'Enable：检测到总线活动时自动唤醒；Disable：必须由软件退出睡眠',
  'Time Triggered Communication Mode': 'Enable：时间触发通信，报文带时间戳；Disable：普通 CAN 通信',
  'Receive Fifo Locked Mode': 'Enable：FIFO 满后锁定并丢弃新报文；Disable：新报文覆盖旧报文',
  'Transmit Fifo Priority': 'Enable：按请求顺序发送；Disable：按标识符优先级发送',
  'Time Quanta in Bit Segment 1': 'CAN BS1 时间段长度（TQ）',
  'Time Quanta in Bit Segment 2': 'CAN BS2 时间段长度（TQ）',
  'ReSynchronization Jump Width': 'CAN 重同步跳转宽度 SJW',
  'Time Quantum': 'CAN 时间量子 TQ：APB1 时钟除以预分频',
  'Time for one Bit': 'CAN 一位时间：TQ × (1+BS1+BS2)',
  'CAN2 Filter Start Bank': 'CAN2 起始过滤器组',
  'Filter Mode': 'CAN 过滤器模式：掩码或列表',
  'Filter Scale': 'CAN 过滤器位宽：16/32 位',
  'Filter ID': 'CAN 过滤器 ID',
  'Filter Mask': 'CAN 过滤器掩码',
  'Filter ID High': 'FilterIdHigh：滤波器 ID 的高 16 位',
  'Filter ID Low': 'FilterIdLow：滤波器 ID 的低 16 位',
  'Filter Mask ID High': 'FilterMaskIdHigh：滤波屏蔽值的高 16 位',
  'Filter Mask ID Low': 'FilterMaskIdLow：滤波屏蔽值的低 16 位',
  'Wake Up Counter': 'RTC 唤醒计数器',
  'Wake Up Clock': 'RTC 唤醒时钟源',
  'Hour Format': 'RTC 小时格式：12/24 小时',
  'Asynchronous Prescaler': 'RTC 异步预分频',
  'Synchronous Prescaler': 'RTC 同步预分频',
  'Clock Source': '时钟源选择',
  'Clock Bypass': '时钟旁路',
  'Calibration Output': '校准输出',
  'Calibration Value': '校准值',
  'Calibration Sign': '校准符号',
  'Alarm Mask Seconds': '闹钟秒掩码',
  'Alarm Mask Minutes': '闹钟分掩码',
  'Alarm Mask Hours': '闹钟时掩码',
  'Alarm Mask Date Week day': '闹钟日期/星期掩码',
  'Alarm Counter Value': 'RTC 闹钟计数初值：计数器到达该值时触发闹钟',
  'Alarm Sub Second Mask': '闹钟亚秒掩码',
  'Wake Up Interrupt': '唤醒中断',
  'Timestamp Enable': '时间戳使能',
  'Timestamp Interrupt': '时间戳中断',
  'Output Buffer': '输出缓冲器',
  'Data Direction': '数据方向：输入/输出',
  'Data Format': '数据格式',
  'Data width': '数据宽度',
  'Memory type': '存储器类型',
  'Bus Width': '总线宽度',
  'Write operation': '写操作时序',
  'Extended mode': '扩展模式',
  'Address setup time in HCLK clock cycles': '地址建立时间（HCLK 周期）',
  'Address hold time': '地址保持时间',
  'Data setup time in HCLK clock cycles': '数据建立时间（HCLK 周期）',
  'Bus turn around time in HCLK clock cycles': '总线周转时间',
  'CLK division': '时钟分频',
  'Data latency': '数据延迟',
  'Burst access mode': '突发访问模式',
  'Asynchronous wait': '异步等待',
  'Wait signal': '等待信号',
  'Wait signal polarity': '等待信号极性',
  'Wait signal active': '等待信号有效阶段',
  'Write CLK division': '写时钟分频',
  'Write data latency': '写数据延迟',
  'Read access mode': '读访问模式',
  'Write access mode': '写访问模式',
  'ECC page size': 'ECC 页大小',
  'TCLR setup time': 'TCLR 建立时间',
  'TAR setup time': 'TAR 建立时间',
  'Auto Negotiation': '以太网自协商',
  Speed: '速率：10/100 Mbps 或 GPIO 输出速度',
  'Duplex Mode': '双工模式：全双工/半双工',
  'MAC Address': 'MAC 地址',
  'Receive All': '接收所有帧',
  'Promiscuous Mode': '混杂模式',
  'Broadcast Frames Reception': '广播帧接收',
  'Multicast Frames Filter': '组播帧过滤',
  'Unicast Frames Filter': '单播帧过滤',
  'Pause Time': '暂停时间',
  'Receive Flow Control': '接收流控',
  'Transmit Flow Control': '发送流控',
  'Zero Quanta Pause': '零量子暂停',
  'Pause Low Threshold': '暂停低阈值',
  'Unicast Pause Frame Detect': '单播暂停帧检测',
  'VLAN Tag Comparison': 'VLAN 标签比较',
  'VLAN Tag Identifier': 'VLAN 标签 ID',
  'Drop TCP/IP Checksum Error': '丢弃 TCP/IP 校验和错误帧',
  'Address Aligned Beats': '地址对齐突发',
  'Fixed Burst': '固定突发',
  'Rx DMA Burst Length': '接收 DMA 突发长度',
  'Tx DMA Burst Length': '发送 DMA 突发长度',
  'Descriptor Skip Length': '描述符跳过长度',
  'DMA Arbitration': 'DMA 仲裁方式',
  'Receive Store and Forward': '接收存储转发',
  'Transmit Store and Forward': '发送存储转发',
  'Forward Error Frames': '转发错误帧',
  'Forward Undersized Good Frames': '转发过小好帧',
  'GPIO output level': 'GPIO 输出电平：初始化后的默认电平',
  'GPIO mode': 'GPIO 模式：输入/输出/复用/模拟',
  'GPIO Pull-up/Pull-down': '上下拉：内部上拉、下拉或浮空',
  'Maximum output speed': '输出速度：翻转速率，越高噪声越大',
  'User Label': '用户标签：给引脚起便于阅读的名字',
  'Preemption Priority': '抢占优先级：数值越小优先级越高',
  'Sub Priority': '子优先级：同抢占优先级时的比较顺序',
  'DMA Request Settings': 'DMA 请求参数：模式、地址自增、数据宽度、FIFO、优先级',
  'Increment Address': '地址自增：每次传输后源/目标地址是否递增',
  Peripheral: '外设侧地址：是否让外设数据寄存器地址自增',
  Memory: '存储器侧地址：是否让内存缓冲区地址自增',
  'Data Width': '单次 DMA 传输宽度：字节/半字/字',
  'Use Fifo': 'FIFO 模式：使用 DMA 内部 FIFO 缓冲',
  'FIFO Threshold': 'FIFO 阈值：达到该水位时发起传输',
  'Burst Size': '突发长度：一次 DMA 请求连续传输的节拍数',
  Direction: '传输方向：外设↔存储器',
  Priority: 'DMA 优先级：多个请求竞争时的仲裁优先级',
  'Discontinuous Channel Count': '间断模式下每次触发的通道数',
  'Injected Trigger': '注入组触发源',
  'Injected Channel 1': '注入组第 1 个通道',
  'Injected Channel 2': '注入组第 2 个通道',
  'Watchdog Channel': '模拟看门狗监控的 ADC 通道',
  'Number of Conversion': '转换通道数',
  Trigger: '触发源选择',
  'Wave Generation': 'DAC 波形生成：关闭、噪声或三角波',
  'Trigger Enable': 'DAC 触发使能',
  'Second Filter ID': '第二个过滤器 ID',
  'FIFO Assignment': 'CAN 过滤器分配到 FIFO0/FIFO1',
  'OUT1 Configuration': 'DAC 通道 1 输出配置',
  'OUT2 Configuration': 'DAC 通道 2 输出配置',
  'External Trigger': '外部触发源',
  Amplitude: 'DAC 输出幅度',
  Interface: '接口类型：RMII 或 MII',
  Bank: '过滤器/存储体编号',
  'Chip Select': '片选信号',
  'LCD Register Select': 'LCD 寄存器选择信号',
  'Byte enable': '字节使能：选择有效的字节通道',
  'Wait feature': '等待功能：插入等待周期',
  ECC: 'ECC 校验使能',
  'Analog Filter': '模拟滤波器使能',
  'Digital Filter': '数字滤波器长度',
  Hours: '小时',
  Minutes: '分钟',
  Seconds: '秒',
  'Sub Seconds': '亚秒值',
  'Date (YY-MM-DD)': '日期（年-月-日）',
  'RTC Output': 'RTC 输出选择',
  'Actual Baud Rate': '当前分频和总线时钟下的实际波特率',
  'CRC Enable': 'CRC 校验使能',
  'CRC Polynomial': 'CRC 多项式',
  'Trigger Source': '触发源选择',
  'ETR Filter': '外部触发输入滤波器',
  'OSSR State': '运行模式下死区/输出关闭状态',
  'OSSI State': '空闲模式下输出关闭状态',
  'Window (0x40..0x7F)': '窗口看门狗窗口值：喂狗必须落在该范围',
};

const RULES: [RegExp, string][] = [
  [/^Enable /, '使能该功能；关闭后对应功能不工作'],
  [/^Disable /, '禁用该功能'],
  [/Interrupt$/, '中断使能/配置：满足条件时进入中断服务函数'],
  [/Priority$/, '中断优先级：数值越小优先级越高'],
  [/^Alarm /, 'RTC 闹钟参数：设置闹钟时间、掩码和中断'],
  [/^Filter /, '过滤器参数：设置过滤条件、位宽和 ID'],
  [/^DMA /, 'DMA 参数：通道、方向、优先级和传输宽度'],
  [/^GPIO /, 'GPIO 参数：模式、上下拉、速度和默认电平'],
  [/^Clock /, '时钟参数：选择时钟源、极性和分频'],
  [/time/i, '时序参数：调整建立/保持/等待时间'],
  [/Prescaler|Division|Divider/i, '分频参数：输入时钟除以该值后作为外设时钟'],
  [/Threshold/i, '阈值参数：超过或低于该值时触发动作'],
  [/Counter|Period|Reload/i, '计数参数：决定计数范围、周期和溢出时间'],
  [/Polarity|Phase|Edge/i, '极性/相位/边沿：决定采样或触发时机'],
  [/Mode$/, '模式选择：改变外设工作方式和可用功能'],
  [/Address/i, '地址参数：设置外设地址、寄存器地址或从机地址'],
];

export function propertyTip(text: string, context = ''): string {
  const clean = text.replace(/[:：]\s*$/, '').trim();
  if (clean === 'Peripheral' || clean === 'Memory') {
    const side = clean === 'Peripheral' ? '外设' : '存储器';
    if (/Data Width/i.test(context)) return `${side}侧数据宽度：每次 DMA 传输的数据位数`;
    if (/Burst Size/i.test(context)) return `${side}侧突发长度：每次请求连续传输的节拍数`;
    if (/Increment Address/i.test(context)) return `${side}侧地址自增：每次传输后地址是否自动递增`;
    return `${side}侧 DMA 参数：具体含义由所在设置行决定`;
  }
  if (EXPLICIT[clean]) return EXPLICIT[clean];
  const stripped = clean.replace(/\s+\d+$/, '');
  if (EXPLICIT[stripped]) return EXPLICIT[stripped];
  for (const [pattern, tip] of RULES) if (pattern.test(clean)) return `${clean}：${tip}`;
  return '';
}

const OPTION_EXPLICIT: Record<string, string> = {
  'Independent mode': '每个 ADC 独立工作，互不影响',
  'Regular + Injected simultaneous': '规则组与注入组同时转换',
  'Regular simultaneous + alternate trigger': '规则组同步并交替触发',
  'Injected simultaneous + fast interleaved': '注入组同步并快速交替',
  'Injected simultaneous + slow interleaved': '注入组同步并慢速交替',
  'Injected simultaneous': '多个 ADC 注入组同时转换',
  'Regular simultaneous': '多个 ADC 规则组同时转换',
  'Fast interleaved': '快速交替采样，提高采样率',
  'Slow interleaved': '慢速交替采样',
  'Alternate trigger': '交替触发转换',
  'PCLK2 divided by 2': 'ADC 时钟 = PCLK2 / 2',
  'PCLK2 divided by 4': 'ADC 时钟 = PCLK2 / 4',
  'PCLK2 divided by 6': 'ADC 时钟 = PCLK2 / 6',
  'PCLK2 divided by 8': 'ADC 时钟 = PCLK2 / 8',
  'Right alignment': '转换结果低位对齐，直接读取数值',
  'Left alignment': '转换结果高位对齐，便于 8 位读取',
  'Regular Conversion launched by software': '软件置位 SWSTART 启动转换',
  'Rising edge': '上升沿触发',
  'Falling edge': '下降沿触发',
  'Both edges': '上升沿和下降沿都触发',
  'Rising Edge': '上升沿触发',
  'Falling Edge': '下降沿触发',
  None: '不使用该功能',
  Disabled: '关闭该功能',
  Enabled: '开启该功能',
  Disable: '关闭该功能',
  Enable: '开启该功能',
  '12 bits (15 ADC Clock cycles)': '12 位分辨率，转换需要 15 个 ADC 时钟',
  '10 bits (13 ADC Clock cycles)': '10 位分辨率，转换需要 13 个 ADC 时钟',
  '8 bits (11 ADC Clock cycles)': '8 位分辨率，转换需要 11 个 ADC 时钟',
  '6 bits (9 ADC Clock cycles)': '6 位分辨率，转换需要 9 个 ADC 时钟',
  'Both edges only': '双边沿',
  'Center Aligned Mode 1': '中央对齐模式 1：计数器上下计数，比较中断标志在向下计数时置位',
  'Center Aligned Mode 2': '中央对齐模式 2：比较中断标志在向上计数时置位',
  'Center Aligned Mode 3': '中央对齐模式 3：上下计数都置位比较中断标志',
  'Reset Mode': '复位模式：触发信号将计数器复位并重新开始',
  'Trigger Mode': '触发模式：触发信号启动计数器',
  'Gated Mode': '门控模式：触发信号高/低电平时计数器才计数',
  'External Clock Mode 1': '外部时钟模式 1：由外部引脚/ETR 提供计数时钟',
  'Receive and Transmit': '接收和发送：双向数据线',
  'Receive Only': '只接收：仅使能接收方向',
  'Transmit Only': '只发送：仅使能发送方向',
  Even: '偶校验：数据位+校验位中 1 的个数为偶数',
  Odd: '奇校验：数据位+校验位中 1 的个数为奇数',
  '1 Stop Bit': '1 个停止位',
  '2 Stop Bits': '2 个停止位',
  '1 Stop Bit ': '1 个停止位',
  LSE: '外部低速晶振：通常 32.768 kHz，供 RTC 使用',
  LSI: '内部低速 RC：约 40 kHz，供 RTC/IWDG 使用',
  HSE: '外部高速晶振：4–16 MHz，供 PLL/系统时钟使用',
  HSI: '内部高速 RC：8 MHz，供系统时钟或 PLL 使用',
  'PLL / 2': 'PLL 时钟二分频',
  'HSI / 2': 'HSI 二分频后作为 PLL 输入',
  'Standard Mode': '标准模式：最高 100 kHz',
  'Fast Mode': '快速模式：最高 400 kHz',
  Asynchronous: '异步串口：最常见 UART 模式，无需共享时钟',
  'Single Wire (Half-Duplex)': '单线半双工：TX 与 RX 共用一根数据线',
  'Multiprocessor Communication': '多处理器通信：通过地址位/空闲线唤醒从机',
  IrDA: '红外 IrDA：SIR 编解码，最高 115.2 kbit/s',
  LIN: 'LIN 总线：单主多从低速率总线',
  SmartCard: '智能卡模式：支持 ISO 7816 协议',
  'MSB First': '高位在前：先发送 bit7，再依次到 bit0',
  'LSB First': '低位在前：先发送 bit0，再依次到 bit7',
  'MSB first': '高位在前：先发送 bit7',
  'LSB first': '低位在前：先发送 bit0',
  '8-bit': '8 位数据帧：每次传输 8 位',
  '16-bit': '16 位数据帧：每次传输 16 位',
  '8 bits': '8 位数据帧',
  '16 bits': '16 位数据帧',
  '1 Edge': '第一个时钟边沿采样：CPHA=0',
  '2 Edge': '第二个时钟边沿采样：CPHA=1',
  Software: '软件 NSS：用 GPIO 或软件控制片选',
  Hardware: '硬件 NSS：由 SPI 外设自动驱动片选',
  Low: '低电平（具体含义随属性变化）',
  High: '高电平（具体含义随属性变化）',
  Medium: '中优先级',
  'Very High': '最高优先级：最先获得总线',
  Normal: '单次模式：传输完指定数量后停止',
  Circular: '循环模式：传输完自动重装，持续循环',
  Byte: '字节宽度：每次传输 8 位',
  'Half Word': '半字宽度：每次传输 16 位',
  Word: '字宽度：每次传输 32 位',
  Single: '单次传输：每个 DMA 请求搬一个数据',
  '4 Beats': '4 拍突发：每次请求连续搬 4 个数据',
  '8 Beats': '8 拍突发：每次请求连续搬 8 个数据',
  '16 Beats': '16 拍突发：每次请求连续搬 16 个数据',
  '1/4': 'FIFO 1/4 满时触发',
  '1/2': 'FIFO 1/2 满时触发',
  '3/4': 'FIFO 3/4 满时触发',
  Full: 'FIFO 满时触发',
  'Full-Duplex Master': '全双工主机：输出 SCK/NSS，MOSI 发送、MISO 接收',
  'Full-Duplex Slave': '全双工从机：接收外部 SCK/NSS，MOSI 发送、MISO 接收',
  'Half-Duplex Master': '半双工主机：单线分时双向，主机输出 SCK/NSS',
  'Half-Duplex Slave': '半双工从机：单线分时双向，时钟和片选由主机提供',
  'Receive Only Master': '只接收主机：仅通过 MISO 接收',
  'Receive Only Slave': '只接收从机：仅通过 MISO 接收',
  'Transmit Only Master': '只发送主机：仅通过 MOSI 发送',
  'Transmit Only Slave': '只发送从机：仅通过 MOSI 发送',
  'All regular + injected': '规则组和注入组全部通道',
  'No pull-up and no pull-down': '浮空：不使用内部上拉/下拉',
  'Group By Peripherals': '按外设分组显示引脚',
  'Expand Peripherals': '展开全部外设',
  'Show All': '显示全部项目',
  'available interrupts': '可用中断列表',
  'all interrupts': '全部中断',
  CMake: 'CMake 构建系统',
  'ARM-MDK': 'Keil ARM-MDK 工程',
  'LSE 32.768 kHz': '使用外部 32.768 kHz 晶振作为 RTC 时钟',
  '关闭 / 使用 LSI': '关闭 LSE，RTC 改由内部 LSI（约 40 kHz）提供时钟',
  '开启': '开启该功能',
  '关闭': '关闭该功能',
  '7-bit': '7 位从机地址：范围 0x00–0x7F',
  '10-bit': '10 位从机地址：范围 0x000–0x3FF',
  '2 / 16': '快速模式占空比 2:16：SCL 低 2 个周期、高 16 个周期',
  '16 / 9': '快速模式占空比 16:9：SCL 低 16 个周期、高 9 个周期',
  'Non Inverted': '不反相：输入/输出保持原极性',
  Inverted: '反相：输入/输出极性取反',
  Reset: '复位状态：输出低电平',
  Set: '置位状态：输出高电平',
};

export function optionTip(label: string, context = ''): string {
  if (/priority/i.test(context)) {
    return ({ Low: '低优先级：多个 DMA 请求竞争时最后仲裁', Medium: '中优先级：低于高优先级请求', High: '高优先级：优先于低/中优先级', 'Very High': '最高优先级：最先获得总线' } as Record<string, string>)[label] ?? '';
  }
  if (/Automatic Wake-Up Mode/i.test(context)) {
    return label === 'Enable'
      ? '检测到总线活动时自动唤醒，不需要软件干预'
      : '禁止自动唤醒，必须由软件退出睡眠模式';
  }
  if (/Automatic Retransmission|NART/i.test(context)) {
    return label === 'Disable'
      ? '发送失败不自动重传，生成 CAN_NART=ENABLE'
      : '发送失败自动重传，生成 CAN_NART=DISABLE';
  }
  if (/Automatic Bus-Off Management/i.test(context)) {
    return label === 'Enable' ? 'Bus-Off 后自动恢复到正常模式' : 'Bus-Off 后保持关闭，需要软件恢复';
  }
  if (/Time Triggered Communication Mode/i.test(context)) {
    return label === 'Enable' ? '启用时间触发通信，报文携带时间戳' : '普通 CAN 通信，不使用时间触发';
  }
  if (/Receive Fifo Locked Mode/i.test(context)) {
    return label === 'Enable' ? 'FIFO 满后锁定，新报文被丢弃' : 'FIFO 满后新报文覆盖旧报文';
  }
  if (/Transmit Fifo Priority/i.test(context)) {
    return label === 'Enable' ? '按发送请求顺序发送' : '按标识符优先级发送';
  }
  if (/Filter Mode/i.test(context)) {
    return label === 'Mask Mode' ? '掩码模式：ID 与 Mask 按位匹配' : '列表模式：精确匹配一个或多个 ID';
  }
  if (/Filter Scale/i.test(context)) {
    return label === '32-bit' ? '32 位滤波器：一个 FilterBank 使用一组 ID/Mask' : '16 位滤波器：一个 FilterBank 可容纳两组 ID/Mask';
  }
  if (/WWDG Prescaler/i.test(context)) return `WWDG 预分频 /${label}：计数时钟 = PCLK1 / 4096 / ${label}`;
  if (/IWDG Prescaler/i.test(context)) return `IWDG 预分频 /${label}：计数时钟 = LSI / ${label}`;
  if (/speed mode/i.test(context)) return label === 'Fast Mode' ? '快速模式：最高 400 kHz，需要 Fast Mode Duty Cycle' : label === 'Standard Mode' ? '标准模式：最高 100 kHz' : '';
  if (/speed/i.test(context)) {
    return ({ Low: '低速：约 2 MHz，边沿最缓、噪声最小', Medium: '中速：约 10 MHz', High: '高速：约 50 MHz', 'Very High': '最高速：翻转最快，EMI 最大' } as Record<string, string>)[label] ?? '';
  }
  if (/output level|initial level/i.test(context)) return label === 'High' ? '输出高电平' : label === 'Low' ? '输出低电平' : '';
  if (/cpol|clock polarity/i.test(context)) return label === 'Low' ? 'CPOL=0：空闲时 SCK 为低电平' : label === 'High' ? 'CPOL=1：空闲时 SCK 为高电平' : '';
  if (/break.*polarity/i.test(context)) return label === 'High' ? '刹车输入高电平有效' : label === 'Low' ? '刹车输入低电平有效' : '';
  if (/polarity/i.test(context)) return label === 'High' ? '高电平有效：比较匹配时输出高' : label === 'Low' ? '低电平有效：比较匹配时输出低' : '';
  if (/Jump Width|SJW/i.test(context) && /^(\d+)\s*Time$/i.test(label)) {
    const n = Number(label.match(/^(\d+)/)?.[1] ?? 0);
    return `${n} 个时间量子：CAN 重同步时允许调整的最大 TQ 数`;
  }
  if (/Time Quanta/i.test(context) && /^(\d+)\s*Time$/i.test(label)) {
    const n = Number(label.match(/^(\d+)/)?.[1] ?? 0);
    return `${n} 个时间量子（TQ）：CAN 位时间由若干 TQ 组成`;
  }
  if (/Speed Mode/i.test(context)) return label === 'Fast Mode' ? '快速模式：最高 400 kHz，需要 Fast Mode Duty Cycle' : label === 'Standard Mode' ? '标准模式：最高 100 kHz' : '';
  if (/Clock Division/i.test(context)) return `${label}：采样时钟分频 /${label}`;
  if (/Prescaler/i.test(context) && /^\d+$/.test(label)) return `预分频值 ${label}：输入时钟除以该值`;
  if (/Duty Cycle/i.test(context)) {
    if (label.replace(/\s/g, '') === '2/16') return '快速模式占空比 2:16：SCL 低 2 个周期、高 16 个周期';
    if (label.replace(/\s/g, '') === '16/9') return '快速模式占空比 16:9：SCL 低 16 个周期、高 9 个周期';
  }
  if (/Address Length/i.test(context)) return label === '7-bit' ? '7 位从机地址：范围 0x00–0x7F' : label === '10-bit' ? '10 位从机地址：范围 0x000–0x3FF' : '';
  if (/Prescaler/i.test(context) && /^\d+$/.test(label)) return `预分频值 ${label}：输入时钟先除以该值`;
  if (/^EOC flag at the end of (single channel|sequence) conversion$/.test(label)) return '转换结束标志：单通道结束或整个序列结束时置位 EOC';
  if (/^(Temperature Sensor|Vrefint|Vbat) Channel$/.test(label)) return `内部通道：${label}`;
  if (/^Timer \d+ CC\d+$/.test(label) || /^Timer \d+ CC\d+ event$/.test(label) || /^TIM\d+_CC\d+$/.test(label)) return `由 ${label.replace(' event','')} 捕获/比较事件触发`;
  if (/^Timer \d+ TRGO( event)?$/.test(label) || /^TIM\d+_TRGO$/.test(label)) return `由 ${label.replace(' event','')} 的 TRGO 输出触发`;
  if (/^EXTI Line \d+( event)?$/.test(label)) return `外部中断线 ${label.match(/\d+/)?.[0]} 触发`;
  if (/^PCLK2 \/ \d+$/.test(label)) return `ADC 时钟 = PCLK2 / ${label.split('/')[1]?.trim()}`;
  if (/^(Right|Left) Alignment$/.test(label)) return label.startsWith('Right') ? '右对齐：结果低位对齐' : '左对齐：结果高位对齐';
  if (/^(Noise Wave|Triangle Wave)$/.test(label)) return `DAC 波形：${label}`;
  if (/^(FIFO0|FIFO1)$/.test(label)) return `CAN 接收 FIFO：${label}`;
  if (/^(Loopback|Silent|Silent Loopback)$/.test(label)) return ({ Loopback: '回环模式：自发自收用于测试', Silent: '静默模式：只接收不发送', 'Silent Loopback': '静默回环：内部自测不影响总线' } as Record<string,string>)[label]!;
  if (/^(Before|During) wait state$/.test(label)) return `等待信号在${label.startsWith('Before') ? '等待状态之前' : '等待状态期间'}有效`;
  if (/^(Scan Conversion|Continuous Conversion)$/.test(label)) return label.startsWith('Scan') ? '扫描模式：依次转换多个通道' : '连续转换：启动后持续转换';
  if (/^(Output Buffer|未启用|Advanced)$/.test(label)) return ({ 'Output Buffer': 'DAC 输出缓冲器：提高驱动能力', '未启用': '该外设当前未启用', Advanced: '高级控制定时器：支持互补 PWM/死区/刹车' } as Record<string,string>)[label]!;
  if (/^All Alarm SS fields are masked$/.test(label)) return '闹钟亚秒所有位都被屏蔽，不参与比较';
  if (/^(Positive|Negative)$/.test(label)) return label === 'Positive' ? '正极性/正向计数' : '负极性/反向计数';
  if (/^Internal Trigger \(ITRx\)$/.test(label)) return '内部触发源：选择 ITR0–ITR3 作为从模式触发';
  if (/^(Update Event|Compare Pulse OC1)$/.test(label)) return `触发输出事件：${label}`;
  if (/^OC\dREF$/.test(label)) return `比较参考信号：${label}`;
  if (/^(Direct TI|Indirect TI|TRC)$/.test(label)) return ({ 'Direct TI': '直接 TI 输入', 'Indirect TI': '间接 TI 输入', TRC: 'TRC 触发输出' } as Record<string,string>)[label]!;
  if (/^Software (Start|Trigger)$/i.test(label)) return '软件置位启动，不依赖外部事件';
  if (/^(Single|All) (regular|injected)( \+ injected)? channels?$/.test(label)) return '选择转换范围：单个通道或全部规则/注入通道';
  if (/^RTC Clock \/ \d+$/.test(label)) return `RTC 时钟分频：输入时钟 / ${label.split('/')[1]?.trim()}`;
  if (/^SS\[/.test(label)) return 'RTC 闹钟亚秒掩码：选择参与比较的亚秒位';
  if (/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/.test(label)) return `星期：${label}`;
  if (/^(24|12) Hour$/.test(label)) return `${label}：${label.startsWith('24') ? '0–23 时' : '1–12 时带 AM/PM'}`;
  if (/^(BCD|Binary) data format$/.test(label)) return label.startsWith('BCD') ? 'BCD 编码：每 4 位表示一个十进制数' : '二进制格式';
  if (/^(AM|PM)$/.test(label)) return `${label}：12 小时制的上午/下午`;
  if (/^(Internal|External) Clock/.test(label)) return label.includes('ETR') ? '外部时钟：由 ETR 引脚输入' : '内部时钟：由 APB 总线提供';
  if (/^Encoder TI/.test(label)) return `编码器输入：${label.replace('Encoder ','')}`;
  if (/^(Up|Down)$/.test(label)) return label === 'Up' ? '向上计数' : '向下计数';
  if (/^(ITR\d|TI\d|TI1F_ED|TI1FP1|TI2FP2|ETRF)$/.test(label)) return `内部触发源：${label}`;
  if (/^(Active|Inactive) Level$/.test(label)) return label.startsWith('Active') ? '比较匹配时输出有效电平' : '比较匹配时输出无效电平';
  if (/^(Toggle|Force Active|Force Inactive)$/.test(label)) return ({ Toggle: '匹配时翻转输出', 'Force Active': '强制输出有效电平', 'Force Inactive': '强制输出无效电平' } as Record<string,string>)[label]!;
  if (/^Incr(4|8|16)$/.test(label)) return `${label.slice(4)} 拍突发传输`;
  if (/^(NOR\/PSRAM|NAND|Compact Flash|PC Card|LCD Interface|SRAM|PSRAM|NOR Flash)/.test(label)) return `存储器类型：${label}`;
  if (/^(Bank 1|NE\d)/.test(label)) return `存储区域/片选：${label}`;
  if (/^(RMII|MII)$/.test(label)) return label === 'RMII' ? '精简媒体独立接口：2 根数据线' : '媒体独立接口：4 根数据线';
  if (/^(10|100) Mbps$/.test(label)) return `以太网速率：${label}`;
  if (/^(Half|Full) Duplex$/.test(label)) return label.startsWith('Half') ? '半双工：不能同时收发' : '全双工：可同时收发';
  if (/^(Pass All|Hash Filter|Round-Robin|Rx Priority|Tx Priority)$/.test(label)) return `过滤/仲裁方式：${label}`;
  if (/^(No pull-up|Pull-up|Pull-down)$/.test(label)) return ({ 'No pull-up and no pull-down': '浮空，无内部上下拉', 'Pull-up': '内部上拉', 'Pull-down': '内部下拉' } as Record<string,string>)[label]!;
  if (/^(Alternate Function|Output) (Push Pull|Open Drain)$/.test(label)) return `${label}：${label.includes('Open Drain') ? '开漏输出，需要外部上拉' : '推挽输出，可主动驱动高低电平'}`;
  if (/^(I2C|SMBus)/.test(label)) return `总线模式：${label}`;
  if (/^(Alarm A|Alarm B|Wake Up|Date|Week Day)$/.test(label)) return `RTC 项目：${label}`;
  if (/^(HSE|HSI|LSI|LSE|PLL \/ 2|HSI \/ 2|Crystal \/ Oscillator|Bypass)$/.test(label)) return `时钟源：${label}`;
  if (/^\d+ bytes$/.test(label)) return `数据长度：${label}`;
  if (/^\d+$/.test(label)) return context ? `${label}：设置「${context}」的数值` : `数值 ${label}`;
  if (OPTION_EXPLICIT[label]) return OPTION_EXPLICIT[label];
  if (/^\/\s*\d+(\.\d+)?$/.test(label)) return `分频值 ${label}：输入时钟除以该值`;
  if (/^×\d+(\.\d+)?$/.test(label)) return `倍频值 ${label}：输入时钟乘以该值`;
  if (/divided by (\d+)/i.test(label)) return `时钟 = 输入时钟 / ${label.match(/divided by (\d+)/i)?.[1]}`;
  if (/Cycles/i.test(label)) return `采样时间：${label}，周期越长采样越稳`;
  if (/Channel \d+/.test(label)) return `ADC 通道 ${label.split(' ')[1]}`;
  if (/Master/i.test(label)) return '主机模式：由本机产生时钟和片选信号';
  if (/Slave/i.test(label)) return '从机模式：时钟和片选由外部主机提供';
  if (/PWM/i.test(label)) return 'PWM 输出模式：按比较值输出占空比可调的方波';
  if (/Input Capture/i.test(label)) return '输入捕获：记录边沿到来时的计数器值';
  if (/Output Compare/i.test(label)) return '输出比较：计数器与比较值匹配时改变输出';
  if (/bits?/i.test(label)) return `数据位宽：${label}`;
  if (/Mode/i.test(label)) return `${label}：选择该工作模式`;
  return context ? `${label}：用于设置「${context}」` : `${label}：选择该配置项`;
}
