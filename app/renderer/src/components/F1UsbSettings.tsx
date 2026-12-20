import { useState } from 'react';
import { fsLayout } from '../../../../src/core/f1Usb';
import type {GuiPin} from '../../../shared/types';
import Dropdown from './Dropdown';
import './usb-f1.css';

interface Props {
  id:string;
  page:'hardware'|'USB_DEVICE'|'USB_HOST';
  pins:GuiPin[];
  hz?:number|null;
  params: Record<string,unknown>;
  busy:boolean;
  save:(patch: Record<string,unknown>)=>void;
}

export default function F1UsbSettings({id,page,pins,hz,params:p,busy,save}:Props) {
  const otg=id==='USB_OTG_FS', hw=page==='hardware', host=page==='USB_HOST';
  const role=String(p.usbRole??'device');
  const tabs=host?['Host Class']:['Class Parameters','Device Descriptor',...(otg?[]:['Configuration Descriptor']),otg?'FIFO Settings':'Endpoint Settings'];
  const [tab,select]=useState(tabs[0]);
  const l=fsLayout(p);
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
    return row(label,tip,<input className="usb-value" key={key+initial} type={num?'number':'text'} min={min} max={max} maxLength={60}
      defaultValue={initial} disabled={busy} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onBlur={e=>{
        const val=e.currentTarget.value.trim();
        if (!val || (['vid','pid'].includes(key)&&!/^0x[0-9a-f]{4}$/i.test(val))) {e.currentTarget.value=initial;return;}
        const next=num?Math.max(min,Math.min(max,Math.trunc(Number(val)))):val;
        e.currentTarget.value=String(next);
        if(String(next)!==initial)save({[key]:next});
      }}/>);
  }
  const control=otg?'vbusPin':'disconnectPin';
  const outputs=pins.filter(x=>x.signal==='GPIO_Output'&&(!otg||x.name!=='PA9')).map(x=>x.name);
  return <div className="f1-usb">
    {!hw&&<div className="uart-tabs">{tabs.map(t=><button key={t} className={tab===t?'active':''} onClick={()=>select(t)}>{t}</button>)}</div>}
    {hw&&<>
      <h4>Mode</h4>
      {otg?list('usbRole','Mode','固定主机不占用 ID，双角色模式使用 PA10。',['device','host','otg'],'device',['Device Only','Host Only','OTG / Dual Role Device']):row('USB Mode','该型号只支持全速设备。',<strong>Device (FS)</strong>)}
      {otg&&flag('vbusSensing','Activate VBUS','使用 PA9 检测总线电压，不用于驱动电源。',true)}
      {otg&&flag('sofOutput','Activate SOF','通过 PA8 输出帧起始信号。')}
      <h4>Basic Parameters</h4>
      {row('Speed','内置全速收发器。',<strong>Full Speed · 12 Mbit/s</strong>)}
      {row('Physical Interface','片内物理接口。',<strong>Internal PHY</strong>)}
      {!otg&&flag('lowPower','Suspend Wake-up','启用 EXTI 18 唤醒中断，不自动将整个系统置于 STOP。')}
      {(!otg||role!=='device')&&<>
        <h4>Board Configuration</h4>
        {list(control,otg?'VBUS Power Switch':'D+ Pull-up Control','请先把控制脚设置为 GPIO_Output，并将初始电平设为无效电平。',['',...outputs],'',[otg?'Externally Managed':'External Fixed',...outputs])}
        {!!p[control]&&flag('activeHigh','Active High','启用时高电平有效，禁用时低电平有效。',otg)}
      </>}
      <h4>Clock Information</h4>
      {row('USB Clock','USB 需要精确的 48 MHz，请在时钟树配置。',<strong className={hz===48000000?'usb-ok':'usb-bad'}>{hz?(hz/1e6).toFixed(3)+' MHz':'48 MHz required'}</strong>)}
    </>}
    {host&&<><h4>Host Parameters</h4>{row('Class For FS IP','标准库主机 HID 支持键盘和鼠标。',<strong>HID · Keyboard / Mouse</strong>)}{row('Process Mode','主循环中调用 STL_USB_Process。',<strong>Polling</strong>)}</>}
    {!hw&&!host&&tab==='Class Parameters'&&<>
      <h4>Device Class</h4>
      {list('usbClass','Class For FS IP','切换设备类时自动更新端点、描述符及缓冲区。',otg?['hid']:['hid','keyboard','custom','cdc'],'hid',['HID Mouse','HID Keyboard','Custom HID','CDC · Virtual COM Port'])}
      {!otg&&<>
        {list('ep0','EP0 Max Packet Size','控制端点单包大小，单位为字节。',['8','16','32','64'],'64')}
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
        {!!l.rx&&row('Receive','在 usb_endp.c 的 USB_RX 用户区处理收到的数据。',<code>USB_ReceiveCallback(data, length)</code>)}
      </>}
    </>}
    {!hw&&tab==='Device Descriptor'&&<>
      <h4>Device Identification</h4>
      {field('vid','Vendor ID','格式为 0x 加四位十六进制数。产品请使用获授权的标识。','0x0483')}
      {field('pid','Product ID','格式为 0x 加四位十六进制数。','0x5710')}
      {field('manufacturer','Manufacturer String','设备制造商名称。','STMicroelectronics')}
      {field('product','Product String','在主机上显示的设备名称。',otg?'HiCode USB OTG Device':'HiCode HID Device')}
      {!otg&&<>{list('serialSource','Serial Number Source','从芯片唯一标识生成或使用固定序列号。',['custom','uid'],'custom',['Custom','MCU Unique ID'])}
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
    {!hw&&tab==='FIFO Settings'&&<><h4>Device FIFO · Automatic</h4>{row('Rx / Tx0 / Tx1','单位为 32 位字。',<strong>128 / 64 / 128 words</strong>)}</>}
  </div>;
}
