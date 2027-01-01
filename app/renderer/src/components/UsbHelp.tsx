import { useState } from 'react';
import type { GuiPin } from '../../../shared/types';
import './usb-help.css';

interface Props {
  f0?: boolean;
  id: string;
  f4?: boolean;
  page: 'hardware' | 'USB_DEVICE' | 'USB_HOST';
  params: Record<string, unknown>;
  pins: GuiPin[];
  hz?: number | null;
}

const relay = `/* main.c · USER CODE BEGIN 3 */
static uint8_t packet[USB_OUT_SIZE];
static int pending;
if (!pending) {
    pending = USB_ReadPacket(packet, sizeof packet);
}
if (pending && USB_Transmit(packet, pending)) {
    pending = 0;
}`;

const mouse = `/* usbh_usr.c · USER CODE BEGIN HID_MOUSE_EVENT */
static volatile int16_t dx, dy, wheel;
static volatile uint16_t buttons;
dx = mouse->x;
dy = mouse->y;
wheel = mouse->wheel;
buttons = mouse->buttons;`;

const raw = `/* usbh_usr.c · USER CODE BEGIN HID_RAW */
static volatile uint8_t lastInterface;
static volatile uint16_t lastLength;
lastInterface = interfaceNumber;
lastLength = length;
/* Copy data[0..length-1] here if needed. */`;

const keyboard = `/* usbh_usr.c · USER CODE BEGIN USB_KEY */
static volatile uint8_t lastKey;
lastKey = key;`;

const legacyMouse = `/* main.c · USER CODE BEGIN Includes */
#include "usbd_hid_core.h"
extern USB_OTG_CORE_HANDLE USB_OTG_dev;

/* main.c · USER CODE BEGIN 3 */
static uint8_t neutral[4] = {0};
static int sent;
if (!sent && USB_OTG_dev.dev.device_status == USB_OTG_CONFIGURED) {
    USBD_HID_SendReport(&USB_OTG_dev, neutral, sizeof neutral);
    sent = 1;
}`;

function Example({ code }: { code:string }) {
  const [status, setStatus] = useState('复制代码');
  return <div className="usb-demo">
    <div><strong>C · 标准库示例</strong>
      <button type="button" onClick={async()=>{
        try { await navigator.clipboard.writeText(code); setStatus('已复制'); }
        catch { setStatus('请选中代码复制'); }
      }}>{status}</button>
    </div>
    <pre><code>{code}</code></pre>
  </div>;
}

export default function UsbHelp(props:Props) {
  const [host,setHost]=useState(props.page==='USB_HOST'||(props.page==='hardware'&&props.params.usbRole==='host'));
  return usbHelpView(props,host,setHost,Example);
}

export function usbHelpView({ id, f0, f4, page, params:p, pins, hz }:Props,host:boolean,setHost:(host:boolean)=>void,Sample:typeof Example) {
  const hs=id==='USB_OTG_HS', otg=id.startsWith('USB_OTG_'), legacy=otg&&!f4;
  const ulpi=hs&&(p.phy??(pins.some(pin=>pin.signal?.includes('_ULPI_'))?'ulpi':'internal'))==='ulpi';
  const kind=legacy?'hid':String(p.usbClass??'hid');
  const cdc=kind==='cdc', custom=kind==='custom';
  const keyOnly=p.hidInterfaces==='keyboard';
  const report=p.hidProtocol==='report';
  const rawOnly=p.hidCallback==='raw';
  const name=cdc?'CDC 虚拟串口':custom?'Custom HID':kind==='keyboard'?'HID 键盘':'HID 鼠标';
  const routed=(signal:string,fallback:string)=>pins.find(pin=>pin.signal===id+'_'+signal)?.name??fallback;
  const example=host?(rawOnly?raw:keyOnly?keyboard:mouse):legacy?legacyMouse:cdc||custom?relay:
    `/* main.c · USER CODE BEGIN 3 */
static uint8_t neutral[USB_IN_SIZE] = {0};
static int sent;
if (!sent) sent = USB_Transmit(neutral, sizeof neutral);`;
  const clock=ulpi?'外部 PHY · 60 MHz':hz==null?'USB 时钟需 48 MHz':(hz/1e6).toFixed(3)+' MHz';
  return <section className="usb-guide" aria-label="USB 使用帮助">
    <header>
      <div><small>{id}　/　{ulpi?'ULPI':'Full Speed'}</small>
        <h3>{host?'连接键盘和鼠标':'连接电脑并验证 USB 设备'}</h3>
        <span>查看指南不会更改工程配置。</span>
      </div>
      {otg&&<div className="usb-topics">{['设备模式','主机模式'].map((s,i)=>
        <button type="button" key={s} aria-pressed={host===!!i} onClick={()=>setHost(!!i)}>{s}</button>)}</div>}
    </header>
    <div className="usb-facts">
      <div><small>数据接口</small><b>{ulpi?'ULPI · 8 位数据总线':routed('DM',hs?'PB14':'PA11')+' / D−　'+routed('DP',hs?'PB15':'PA12')+' / D+'}</b></div>
      <div><small>时钟</small><b className={!ulpi&&hz!=null&&hz!==48000000?'usb-alert':''}>{clock}</b></div>
      <div><small>协议栈</small><b>{host?'USB_HOST · '+(keyOnly?'Keyboard':report?'HID Report':'HID Boot'):'USB_DEVICE · '+name}</b></div>
    </div>
    {f0 ? <>
      <ol>
        <li><h4>连接 USB 从机口</h4><p>将 PA11 接 D−、PA12 接 D+，连接公共地。使用支持数据传输的 USB 线。TSSOP20 和 UFQFPN28 的数据引脚与 PA9、PA10 共用焊盘，生成器自动重映射。请勿同时分配这些焊盘。</p></li>
        <li><h4>配置 HID 鼠标</h4><p>开启 USB 即启用 HID 鼠标。时钟树中确认 USB 为 48 MHz。F070 使用 PLL，支持 HSI48 的型号也可选择 HSI48 并使用 USB SOF 校准。保留 USB_IRQn，在 Device Descriptor 中填写设备信息。示例 VID 和 PID 仅供开发验证。</p></li>
        <li><h4>生成工程并验证</h4><p>把示例放入 main.c 主循环的 USER CODE BEGIN 2。四字节依次为按键掩码、X、Y、滚轮。示例只提交一次全零报告，不会移动光标。返回 0 表示已提交。</p>
          <Sample code={`static uint8_t report[4] = {0};
static uint8_t submitted;
if (!submitted && STL_USB_SendReport(report, sizeof report) == 0U) {
    submitted = 1U;
}`}/>
        </li>
      </ol>
      <details><summary>电脑未识别设备时如何排查</summary><p>检查数据线、D− 和 D+ 顺序、时钟和 USB 中断。成功枚举后在设备管理器中查看 HID 鼠标及硬件 ID。当前模板不提供虚拟串口或主机模式。</p></details>
    </> : <>
    <ol>
      <li><h4>连接硬件</h4>
        <p>{host?'把键盘、鼠标或 2.4 GHz 接收器插入主机口。先断开共用数据线的从机口，确认板载 VBUS 开关能为外设提供 5 V。':'用支持数据传输的线将板载 USB 从机口接到电脑。USB 转串口和 ST-Link 可独立用于日志和调试。'}</p>
        {ulpi&&<p>外部高速 PHY 需要 CK、STP、DIR、NXT 和 D0–D7。若板上只有 PB14、PB15，请选择 Internal FS PHY。</p>}
        {!otg&&<p>确认板上有 D+ 上拉。固定电阻选择 External Fixed，使用可控上拉时按原理图选择控制脚和有效电平。F103 的 USB 与 CAN 共用专用 SRAM，不能同时开启。</p>}
        {otg&&<p>{ulpi?'按外部 PHY 原理图检查总线检测和供电。':(hs?'PB13':'PA9')+' 用于 VBUS 电压检测，不能直接给外设供电。'}{host&&' 在 VBUS Power Switch 选择已配置的 GPIO_Output，初始电平应为无效电平。外部管理供电时选择 Externally Managed。'}</p>}
      </li>
      <li><h4>设置时钟与中断</h4>
        <p>{ulpi?'确认 ULPI 时钟由外部 PHY 提供。':f4?'在时钟树检查 48 MHz 域。以 F407 为例，8 MHz HSE 配合 PLLM=8、PLLN=336、PLLP=2、PLLQ=7，可得到 168 MHz 系统时钟和 48 MHz USB 时钟。':'在时钟树确认 USB 为 48 MHz。'+(legacy?'检查 OTG FS 分频。':'例如 F103 的 PLL 为 72 MHz 时，USB 分频选择 /1.5。')}</p>
        <p>在 NVIC Settings 启用 <code>{hs?'OTG_HS_IRQn':otg?'OTG_FS_IRQn':'USB_LP_CAN1_RX0_IRQn'}</code>。遇到引脚冲突，请先释放占用的信号。</p>
      </li>
      <li><h4>{host?'配置 USB_HOST':'配置 USB_DEVICE'}</h4>
        {otg&&<p>在 Parameter Settings 选择 <code>{host?'Host Only':'Device Only'}</code>。{legacy&&'双角色模式还需要 PA10 检测 ID。'}然后在左侧中间件中打开对应协议栈。</p>}
        {host?<><p>HID Interfaces 选择 Mouse + Keyboard 可分别处理复合接收器的两个接口。只需一种设备时可选 Mouse Only 或 Keyboard Only。</p>
          <p>默认 Boot Protocol 支持基础移动和三键。要使用滚轮和侧键，请选 Report Protocol。实际功能取决于设备报告描述符。Callback Mode 可选择解码事件、原始报告或两者。</p></>:
          <><p>{legacy?'F105/F107 的设备模式提供 HID 鼠标。':'开启 USB_DEVICE，在 Class Parameters 选择 CDC、HID 鼠标、HID 键盘或 Custom HID。'} 在 Device Descriptor 配置 VID、PID 和产品名。发布产品前请使用获授权的标识。</p>
          {cdc&&<p>Default Line Coding 设置默认串口参数。CDC 不会自动桥接硬件 USART，收发逻辑由应用实现。</p>}
          {custom&&<p>回环测试时将输入和输出报告设为相同长度。PC 端使用 HID 工具，按报告长度收发。</p>}</>}
      </li>
      <li><h4>生成代码并验证</h4>
        <p>{host?'保留 STL_USB_Process() 轮询，避免长时间阻塞。按回调名称找到 usbh_usr.c 的用户区，复制示例后在调试器观察变量。':cdc||custom?'把示例放入 main.c 的主循环用户区。重新编译、烧录后，'+(cdc?'在设备管理器找到新 COM 口，关闭终端本地回显，分别发送 63、64、65 字节并比较回读。':'在电脑发送一份输出报告，核对返回内容。'):'把示例放入 main.c 标明的用户区，发送一次全零报告，不会产生按键或移动。编译烧录后，在电脑设备管理器检查 HID 设备。'}</p>
        <Sample key={example} code={example}/>
        {!host&&!legacy&&(cdc||custom)&&<p>每次只提交一个端点包，长度不得超过当前协商速率下的端点容量。发送返回 0 时保留数据重试。收发队列各 8 包，使用 USB_RxOverruns 检查接收溢出。FreeRTOS 工程请将循环逻辑放入运行中的任务。</p>}
      </li>
    </ol>
    <details><summary>常见问题与板卡接线</summary>
      {f4?<p>伍陆电子金星 F407 的 P9 接 PA11 ↔ D−、PA12 ↔ D+。USB1 从机口与 USB3 主机口不能同时使用。主机模式下 PA15 高电平开启供电，调试选择 SWD。</p>:!otg&&<p>正点原子 F103 精英版使用 USB_SLAVE，P6 选择 USB。USB_232 是 CH340 串口，不能替代从机数据口。</p>}
      <p>{host?'能枚举但鼠标方向异常时，先试 Boot Protocol。滚轮无效时改用 Report Protocol 和 Decoded + Raw，对照 interfaceNumber、length 及 buttons。':'电脑未识别设备时，先换数据线并直连电脑，检查跳线、48 MHz 时钟和中断。固定上拉的板卡可在程序运行后重新插拔数据线。'}</p>
    </details>
    </>}
  </section>;
}
