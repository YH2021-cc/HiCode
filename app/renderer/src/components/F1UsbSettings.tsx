import PropertyPanel from './PropertyPanel';
import { useState } from 'react';
import { fsLayout } from '../../../../src/core/f1Usb';
import type {GuiPin} from '../../../shared/types';
import UsbHelp from './UsbHelp';
import Dropdown from './Dropdown';
import './usb-f1.css';

interface Props {
  f0?:boolean;
  id:string;
  f4?:boolean;
  page:'hardware'|'USB_DEVICE'|'USB_HOST';
  pins:GuiPin[];
  hz?:number|null;
  params: Record<string,unknown>;
  busy:boolean;
  save:(patch: Record<string,unknown>)=>void;
}

export default function F1UsbSettings(props:Props) {
  const [tab,select]=useState(props.page==='USB_HOST'?'Host Class':'Class Parameters');
  return usbSettingsView(props,tab,select,UsbHelp);
}

export function usbSettingsView({id,f0,f4,page,pins,hz,params:p,busy,save}:Props,tab:string,select:(tab:string)=>void,Help:typeof UsbHelp) {
  const hs=id==='USB_OTG_HS', otg=hs||id==='USB_OTG_FS', hw=page==='hardware', host=page==='USB_HOST';
  const ulpi=hs&&(p.phy??(pins.some(pin=>pin.signal?.includes('_ULPI_'))?'ulpi':'internal'))==='ulpi';
  const legacyOtg=otg&&!f4;
  const role=String(p.usbRole??'device');
  const tabs=[...(host?['Host Class']:['Class Parameters','Device Descriptor',...(legacyOtg?[]:['Configuration Descriptor']),otg?'FIFO Settings':'Endpoint Settings']), '使用帮助'];

  const l=fsLayout(f4?{...p,ep0:64}:p);
  function row(label:string,tip:string,content:React.ReactNode) {
    return <div className="usb-line"><span data-tip={tip}>{label} <i>i</i></span>{content}</div>;
  }
  function list(key:string,label:string,tip:string,values:string[],fallback=values[0]!,names=values) {
    return row(label,tip,<Dropdown disabled={busy||values.length===1} value={String(p[key]??fallback)}
      options={values.map((value,i)=>({value,label:names[i]??value}))} onChange={value=>save({[key]:value})}/>);
  }
  function flag(key:string,label:string,tip:string,def=false) {
    return row(label,tip,<Dropdown disabled={busy} value={String(p[key]??def)}
      options={[{value:'false',label:'Disabled'},{value:'true',label:'Enabled'}]} onChange={x=>save({[key]:x==='true'})}/>);
  }
  function field(key:string,label:string,tip:string,def:string|number,min=1,max=64) {
    const num=typeof def==='number', initial=String(p[key]??def);
    return row(label,tip,<input className="usb-value" key={key+initial} type={num?'number':'text'} min={min} max={max} maxLength={f0?31:60}
      defaultValue={initial} disabled={busy} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onBlur={e=>{
        const val=e.currentTarget.value.trim();
        if (!val || (f0&&!/^[ -~]+$/.test(val)) || (['vid','pid'].includes(key)&&!/^0x[0-9a-f]{4}$/i.test(val))) {e.currentTarget.value=initial;return;}
        const next=num?Math.max(min,Math.min(max,Math.trunc(Number(val)))):val;
        e.currentTarget.value=String(next);
        if(String(next)!==initial)save({[key]:next});
      }}/>);
  }
  if (f0) return <PropertyPanel className="f1-usb">
    {hw ? <>
      <h4>USB Device</h4>
      {row('Mode','F0 内置全速设备控制器，不支持主机模式。',<strong>Device Only</strong>)}
      {row('Speed','全速 USB，数据引脚固定为 PA11 和 PA12。',<strong>Full Speed · 12 Mbit/s</strong>)}
      {row('Device Class','当前配套标准库提供 HID 鼠标模板。',<strong>HID Mouse</strong>)}
      {row('USB Clock','请在时钟配置中选择有效的 48 MHz 时钟源。',<strong className={hz===48000000?'usb-ok':'usb-bad'}>{hz===48000000?'48 MHz':'48 MHz required'}</strong>)}
      <h4>Interrupt IN</h4>
      {row('Endpoint','端点 1 向主机提交四字节鼠标报告。',<strong>0x81 · 4 bytes</strong>)}
      {row('Data Pins','小封装与 PA9 和 PA10 共用焊盘时自动重映射。',<strong>PA11 / D−　PA12 / D+</strong>)}
    </> : <>
      <h4>Device Descriptor</h4>
      {field('vid','Vendor ID','十六进制厂商编号，例如 0x0483。','0x0483')}
      {field('pid','Product ID','十六进制产品编号，例如 0x5710。','0x5710')}
      {field('manufacturer','Manufacturer','最多 31 个可打印 ASCII 字符。','STMicroelectronics')}
      {field('product','Product','最多 31 个可打印 ASCII 字符。','HiCode HID Mouse')}
    </>}
  </PropertyPanel>;
  const control=otg?'vbusPin':'disconnectPin';
  const outputs=pins.filter(x=>x.signal==='GPIO_Output'&&(!otg||x.name!==(hs?'PB13':'PA9'))).map(x=>x.name);
  return <PropertyPanel className="f1-usb">
    {!hw&&<div className="uart-tabs">{tabs.map(t=><button key={t} className={tab===t?'active':''} onClick={()=>select(t)}>{t}</button>)}</div>}
    {hw&&<>
      <h4>Mode</h4>
      {otg?list('usbRole','Mode',f4?'固定设备或主机角色。':'固定主机不占用 ID，双角色模式使用 PA10。',f4?['device','host']:['device','host','otg'],'device',['Device Only','Host Only','OTG / Dual Role Device']):row('USB Mode','该型号只支持全速设备。',<strong>Device (FS)</strong>)}
      {otg&&!ulpi&&flag('vbusSensing','Activate VBUS',hs?'使用 PB13 检测总线电压。':'使用 PA9 检测总线电压，不用于驱动电源。',!f4)}
      {otg&&!ulpi&&flag('sofOutput','Activate SOF','输出帧起始信号。')}
      <h4>Basic Parameters</h4>
      {row('Speed','取决于物理层和主机协商结果。',<strong>{ulpi?'High Speed · 480 Mbit/s':'Full Speed · 12 Mbit/s'}</strong>)}
      {hs?row('Physical Interface','外部高速收发器需完整的 ULPI 总线。',<Dropdown disabled={busy} value={ulpi?'ulpi':'internal'} options={[{value:'internal',label:'Internal FS PHY'},{value:'ulpi',label:'External ULPI PHY'}]} onChange={phy=>save({phy,speed:phy==='ulpi'?'high':'full'})}/>):row('Physical Interface','片内物理接口。',<strong>Internal PHY</strong>)}
      {!otg&&flag('lowPower','Suspend Wake-up','启用 EXTI 18 唤醒中断，不自动将整个系统置于 STOP。')}
      {(!otg||role!=='device')&&<>
        <h4>Board Configuration</h4>
        {list(control,otg?'VBUS Power Switch':'D+ Pull-up Control','请先把控制脚设置为 GPIO_Output，并将初始电平设为无效电平。',['',...outputs],'',[otg?'Externally Managed':'External Fixed',...outputs])}
        {!!p[control]&&flag('activeHigh','Active High','启用时高电平有效，禁用时低电平有效。',otg)}
      </>}
      <h4>Clock Information</h4>
      {ulpi?row('ULPI Clock','高速模式使用外部 PHY 时钟。',<strong>60 MHz · External</strong>):row('USB Clock','USB 需要精确的 48 MHz，请在时钟树配置。',<strong className={hz===48000000?'usb-ok':'usb-bad'}>{hz?(hz/1e6).toFixed(3)+' MHz':'48 MHz required'}</strong>)}
    </>}
    {!hw&&tab==='使用帮助'&&<Help id={id} f4={f4} page={page} pins={pins} params={p} hz={hz}/>}
    {host&&tab==='Host Class'&&<>
      <h4>HID Host</h4>
      {list('hidInterfaces','HID Interfaces','按接口号分别枚举键盘和鼠标的中断输入端点，同时轮询已选接口。',['both','mouse','keyboard'],'both',['Mouse + Keyboard','Mouse Only','Keyboard Only'])}
      {p.hidInterfaces!=='keyboard'&&list('hidProtocol','Mouse Protocol','默认使用启动协议，支持基本移动和三键。报告协议按描述符解析相对坐标、滚轮和最多 16 个按键，布局不支持时自动回退。',['boot','report'],'boot',['Boot Protocol','Report Protocol'])}
      {p.hidInterfaces!=='mouse'&&row('Keyboard Protocol','键盘按标准启动协议接收。',<strong>Boot Protocol</strong>)}
      {row('Process Mode','在主循环中调用 STL_USB_Process。',<strong>Polling</strong>)}
      <h4>Receive Callbacks</h4>
      {list('hidCallback','Callback Mode','回调在主机轮询中执行。请及时复制数据，避免耗时操作。',['decoded','raw','both'],'decoded',['Decoded Events','Raw Reports','Decoded + Raw'])}
      {p.hidCallback!=='raw'&&p.hidInterfaces!=='keyboard'&&row('Mouse Event','usbh_usr.c 的 HID_MOUSE_EVENT 用户区。坐标和滚轮为有符号数，buttons 位 0 至 4 依次对应左、右、中、侧键 1 和侧键 2。',<code>STL_HID_MouseReceived</code>)}
      {p.hidCallback!=='raw'&&p.hidInterfaces!=='mouse'&&row('Keyboard Event','在 USB_KEY 用户区处理标准键盘字符。',<code>USR_KEYBRD_ProcessData</code>)}
      {['raw','both'].includes(String(p.hidCallback))&&row('Raw Report','在 HID_RAW 用户区按接口号处理原始数据。指针仅在回调期间有效。',<code>STL_HID_RawReceived</code>)}
    </>}
    {!hw&&!host&&tab==='Class Parameters'&&<>
      <h4>Device Class</h4>
      {list('usbClass',hs?'Class For HS IP':'Class For FS IP','切换设备类时自动更新端点、描述符及缓冲区。',legacyOtg?['hid']:['hid','keyboard','custom','cdc'],'hid',['HID Mouse','HID Keyboard','Custom HID','CDC · Virtual COM Port'])}
      {!legacyOtg&&<>
        {f4?row('EP0 Max Packet Size','控制端点固定为 64 字节。',<strong>64 B</strong>):list('ep0','EP0 Max Packet Size','控制端点单包大小，单位为字节。',['8','16','32','64'],'64')}
        {l.cdc?<><h4>Default Line Coding</h4>
          {field('baudRate','Baud Rate','默认线路编码，不改变 USB 总线速率。',115200,1,4000000)}
          {list('dataBits','Data Bits','数据位。',['7','8'],'8')}
          {list('parity','Parity','校验方式。',['none','even','odd'],'none',['None','Even','Odd'])}
          {list('stopBits','Stop Bits','停止位。',['1','2'])}
        </>:<>
          {field('interval','Polling Interval (ms)','主机轮询周期。',10,1,255)}
          {l.custom&&<>{field('reportIn','Input Report (Bytes)','设备发送给主机。',64)}{field('reportOut','Output Report (Bytes)','主机发送给设备。',64)}</>}
        </>}
        <h4>Application Interface</h4>
        {row('Transmit','返回 1 表示已提交一包，返回 0 表示忙或参数无效。',<code>USB_{l.cdc?'CDC':'HID'}_Transmit(data, length)</code>)}
        {row('TX Busy','队列仍有待发送的数据或结束包时返回 1。',<code>USB_TxBusy()</code>)}
        {!!l.rx&&row('RX Queue','最多缓存 8 个包，缓冲区过小时保留当前包。USB_RxOverruns 记录队列溢出次数。',<code>USB_ReadPacket(data, capacity)</code>)}
        {!!l.rx&&row('Receive','在 USB_RX 用户区接收，或在主循环通过 USB_ReadPacket 读取队列。',<code>USB_ReceiveCallback(data, length)</code>)}
      </>}
    </>}
    {!hw&&tab==='Device Descriptor'&&<>
      <h4>Device Identification</h4>
      {field('vid','Vendor ID','格式为 0x 加四位十六进制数。产品请使用获授权的标识。','0x0483')}
      {field('pid','Product ID','格式为 0x 加四位十六进制数。','0x5710')}
      {field('manufacturer','Manufacturer String','设备制造商名称。','STMicroelectronics')}
      {field('product','Product String','在主机上显示的设备名称。',otg?'HiCode USB OTG Device':'HiCode HID Device')}
      {!legacyOtg&&<>{list('serialSource','Serial Number Source','从芯片唯一标识生成或使用固定序列号。',['custom','uid'],'custom',['Custom','MCU Unique ID'])}
        {p.serialSource!=='uid'&&field('serial','Serial Number','设备序列号。','000000000001')}</>}
    </>}
    {!hw&&tab==='Configuration Descriptor'&&<>
      <h4>Power Attributes</h4>
      {flag('selfPowered','Self Powered','启用表示设备使用独立电源。')}
      {field('maxPower','Max Power (mA)','总线最大电流，按 2 mA 向上取整。',100,0,500)}
    </>}
    {!hw&&tab==='Endpoint Settings'&&<>
      <h4>USB Packet Memory · Automatic</h4>
      <table><thead><tr><th>Endpoint</th><th>Type</th><th>Max Packet</th><th>PMA Offset</th></tr></thead>
      <tbody>{l.rows.map(r=><tr key={r.address}><td>{r.address}</td><td>{r.kind}</td><td>{r.bytes} B</td><td>0x{r.offset.toString(16).toUpperCase().padStart(3,'0')}</td></tr>)}</tbody></table>
      <progress max={512} value={l.used}/><strong>{l.used} / 512 Bytes</strong>
    </>}
    {!hw&&tab==='FIFO Settings'&&<>
      <h4>Device FIFO · Automatic</h4>
      {f4?<>{row('Rx / Tx0 / Tx1 / Tx2','单位为 32 位字。',<strong>{hs?'512 / 128 / 320 / 64':'128 / 64 / 96 / 32'} words</strong>)}
        <table><thead><tr><th>Endpoint</th><th>Type</th><th>Max Packet</th></tr></thead>
        <tbody>{l.rows.map(r=><tr key={r.address}><td>{r.address}</td><td>{r.kind}</td><td>{ulpi&&r.kind==='Bulk'?512:r.bytes} B</td></tr>)}</tbody></table></>
        :row('Rx / Tx0 / Tx1','单位为 32 位字。',<strong>128 / 64 / 128 words</strong>)}
    </>}
  </PropertyPanel>;
}
