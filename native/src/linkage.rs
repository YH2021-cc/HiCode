use crate::{arr, txt};
use anyhow::{Context, Result, ensure};
use serde_json::{Value as V, json};
pub fn pins(s: &V) -> Result<V> {
    let mut out = s["pins"].as_object().cloned().unwrap_or_default();
    let batch = s["batch"] == true;
    for e in arr(&s["entries"]) {
        let pin = txt(&e["pin"]);
        let sig = txt(&e["signal"]);
        ensure!(!pin.is_empty(), "缺少引脚名称");
        if sig.is_empty() {
            out.remove(pin);
            continue;
        }
        let mut cfg = out.get(pin).cloned().unwrap_or_else(|| json!({}));
        let old = txt(&cfg["signal"]);
        if batch && !old.is_empty() && old != sig {
            anyhow::bail!("引脚冲突：{pin} 已用于 {old}，请先解除占用")
        }
        if old != sig && !batch {
            let obj = cfg.as_object_mut().context("无效的引脚配置")?;
            for k in ["extiAutoInput", "extiLine", "extiMode", "extiEdge"] {
                obj.remove(k);
            }
        }
        if !sig.starts_with("GPIO_") {
            out.retain(|name, c| name == pin || c["signal"] != sig);
        }
        cfg["signal"] = json!(sig);
        out.insert(pin.into(), cfg);
    }
    Ok(V::Object(out))
}
pub fn profile(p: &V) -> Result<V> {
    let id = txt(&p["id"]);
    let o = &p["o"];
    let f1 = id.contains("STM32F1");
    let f0 = id.contains("STM32F0");
    let high = ["F042", "F048", "F071", "F072", "F078", "F091", "F098"]
        .iter()
        .any(|pat| id.contains(pat));
    let prediv = high
        || ["F030CC", "F030RC", "F070"]
            .iter()
            .any(|pat| id.contains(pat));
    let cl = id.contains("F105") || id.contains("F107");
    let value = id.contains("F100");
    let mut sources = vec!["HSI"];
    if p["rcc"]["hse"] != "off" {
        sources.push("HSE")
    }
    if f0 && high {
        sources.push("HSI48")
    }
    let mut choices = vec!["PLL"];
    choices.extend(&sources);
    let sys = o["sysSource"]
        .as_str()
        .unwrap_or(if f0 && o["source"] == "HSI48" {
            "HSI48"
        } else {
            "PLL"
        });
    let usb = if f0 {
        json!(
            o["usbSource"]
                .as_str()
                .unwrap_or(if o["source"] == "HSI48" {
                    "hsi48"
                } else {
                    "pll"
                })
        )
    } else {
        V::Null
    };
    let pre = json!((1..=if f1 && !cl && !value { 2 } else { 16 }).collect::<Vec<_>>());
    let mul = if cl {
        json!([4, 5, 6, 6.5, 7, 8, 9])
    } else if f0 || f1 {
        json!((2..=16).collect::<Vec<_>>())
    } else {
        json!([])
    };
    let branches = if f1 {
        json!({"cl":cl,"value":value,"usb":cl||id.contains("F102")||id.contains("F103"),"pre":pre,"mul":mul,
 "hseMax":if cl{25}else if value{24}else{16},"hseMin":if cl{3}else{4},"bypassMax":if cl{50}else if value{24}else{25},
 "inputMin":if cl{3000000}else{1000000},"inputMax":if cl{12000000}else if value{24000000}else{25000000},"pllMin":if cl{18000000}else{16000000}})
    } else if p["branches"].is_object() {
        p["branches"].clone()
    } else {
        crate::clock_solver::branches(p)?
    };
    Ok(
        json!({"branches":branches,"rtcSource":p["rtcSource"],"lsePin":p["lsePin"],"usbSource":usb,"sources":sources,"sys":sys,"sysChoices":choices,
 "pre":if (f1&&p["source"]=="HSE")||(f0&&(prediv||p["source"]=="HSE")){pre}else{json!([])},"mul":mul}),
    )
}
pub(crate) fn owns(id: &str, x: &str) -> bool {
    match id {
        "IRTIM" => x == "IR_OUT",
        "Debug" => ["SYS_SW", "SYS_JT", "SYS_NJ", "SYS_TRACE"]
            .iter()
            .any(|s| x.starts_with(s)),
        "HDMI_CEC" | "CEC" => ["HDMI_CEC", "CEC"]
            .iter()
            .any(|s| x == *s || x.strip_prefix(s).is_some_and(|v| v.starts_with('_'))),
        "FSMC" | "FMC" => x.starts_with("FMC_") || x.starts_with("FSMC_"),
        "USB" => x.starts_with("USB_") && !x.starts_with("USB_OTG"),
        _ => x == id || x.strip_prefix(id).is_some_and(|v| v.starts_with('_')),
    }
}
pub fn peripheral(s: &V) -> Result<V> {
    let mut f = s["project"].clone();
    let edit = &s["payload"];
    let id = txt(&edit["instance"]);
    ensure!(!id.is_empty(), "外设名称无效");
    let chip = txt(&s["project"]["device"]["id"]);
    if matches!(txt(&edit["mode"]), "" | "Disabled") {
        if let Some(m) = f["peripherals"].as_object_mut() {
            m.remove(id);
        }
        if chip.contains("STM32F1")
            && matches!(id, "I2S2" | "I2S3")
            && let Some(o) = f
                .pointer_mut("/clocks/overrides")
                .and_then(V::as_object_mut)
        {
            o.remove(if id == "I2S2" {
                "i2s2Source"
            } else {
                "i2s3Source"
            });
        }
        if let Some(pins) = f["pins"].as_object_mut() {
            pins.retain(|_, p| !owns(id, txt(&p["signal"])));
        }
    } else {
        let cfg = &mut f["peripherals"][id];
        cfg["mode"] = edit["mode"].clone();
        let mut params = cfg["params"].as_object().cloned().unwrap_or_default();
        if let Some(p) = edit["params"].as_object() {
            params.extend(p.clone());
        }
        cfg["params"] = V::Object(params);
    }
    Ok(f)
}
fn cap(v: &mut V, max: u32) {
    if let Some(x) = v.as_u64() {
        *v = json!(x.min(max.into()))
    }
}
pub fn nvic(s: &V) -> Result<V> {
    let mut f = s["project"].clone();
    let p = &s["patch"];
    if !f["nvic"].is_object() {
        f["nvic"] = json!({})
    }
    for k in ["handlers", "initEnabled", "usesRtos", "core", "forceDma"] {
        if let Some(x) = p.get(k) {
            f["nvic"][k] = x.clone()
        }
    }
    if let Some(order) = p["order"].as_array() {
        let mut keys = vec![];
        for i in order {
            if !keys.contains(i) {
                keys.push(i.clone())
            }
        }
        f["nvic"]["order"] = json!(keys)
    }
    if let Some(g) = p.get("priorityGroup") {
        let g = g.as_u64().filter(|g| *g <= 4).context("中断分组无效")?;
        f["nvic"]["priorityGroup"] = json!(g);
        let (a, b) = if txt(&f["device"]["id"]).contains("STM32F0") {
            (3, 0)
        } else {
            ((1u32 << g) - 1, (1u32 << (4 - g)) - 1)
        };
        for cfg in f
            .get_mut("peripherals")
            .and_then(V::as_object_mut)
            .into_iter()
            .flat_map(|m| m.values_mut())
        {
            let clip = |r: &mut V| {
                if let Some(v) = r.get_mut("preempt") {
                    cap(v, a)
                }
                if let Some(v) = r.get_mut("sub") {
                    cap(v, b)
                }
            };
            if let Some(irq) = cfg.get_mut("nvic") {
                clip(irq)
            }
            if let Some(rows) = cfg.get_mut("irqs").and_then(V::as_array_mut) {
                for row in rows {
                    clip(row)
                }
            }
            if let Some(params) = cfg.get_mut("params").and_then(V::as_object_mut) {
                for (k, v) in params {
                    if k.ends_with("Preempt") {
                        cap(v, a)
                    } else if k.ends_with("Sub") {
                        cap(v, b)
                    }
                }
            }
        }
        if let Some(pins) = f.get_mut("pins").and_then(V::as_object_mut) {
            for pin in pins.values_mut() {
                if let Some(v) = pin.get_mut("extiPreempt") {
                    cap(v, a)
                }
                if let Some(v) = pin.get_mut("extiSub") {
                    cap(v, b)
                }
            }
        }
    }
    Ok(f)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn release_only_owned_pins() -> Result<()> {
        let r = peripheral(
            &json!({"project":{"peripherals":{"USB":{}},"pins":{"a":{"signal":"USB_OTG_FS_DM"},"b":{"signal":"USB_DP"}}},"payload":{"instance":"USB","mode":null}}),
        )?;
        assert!(r["pins"]["a"].is_object() && r["pins"]["b"].is_null());
        Ok(())
    }
    #[test]
    fn shared_group_limits() -> Result<()> {
        let f = nvic(
            &json!({"project":{"device":{"id":"STM32F103"},"pins":{"PA0":{"extiSub":15}},"peripherals":{"TIM2":{"irqs":[{"preempt":12}],"params":{"updateSub":15}}}},"patch":{"priorityGroup":2,"order":["a","a"]}}),
        )?;
        assert_eq!(f["peripherals"]["TIM2"]["irqs"][0]["preempt"], 3);
        assert_eq!(f["peripherals"]["TIM2"]["params"]["updateSub"], 3);
        assert_eq!(f["pins"]["PA0"]["extiSub"], 3);
        assert_eq!(f["nvic"]["order"], json!(["a"]));
        Ok(())
    }
}
fn integer(v: &V, d: usize) -> usize {
    v.as_u64()
        .map(|x| x as usize)
        .or_else(|| txt(v).parse().ok())
        .unwrap_or(d)
}
fn label(v: &V) -> String {
    v.as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| v.to_string())
}
pub fn analog(s: &V) -> Result<V> {
    let changed = arr(&s["changed"]);
    let signals = arr(&s["signals"]);
    let mut ports = s["peripherals"].clone();
    let f0 = txt(&s["device"]).contains("STM32F0");
    for signal in changed {
        let Some((id, key)) = txt(signal).split_once('_') else {
            continue;
        };
        if txt(&ports[id]["mode"]).is_empty() {
            continue;
        }
        if id.starts_with("DAC") && matches!(key, "OUT1" | "OUT2") {
            for n in 1..=2 {
                ports[id]["params"][format!("out{n}")] =
                    json!(signals.contains(&json!(format!("{id}_OUT{n}"))));
            }
        } else if id.starts_with("ADC")
            && key
                .strip_prefix("IN")
                .is_some_and(|x| !x.is_empty() && x.bytes().all(|b| b.is_ascii_digit()))
        {
            let p = &mut ports[id]["params"];
            let count = integer(&p["injectedCount"], 0);
            ensure!(count <= 4, "{id} 注入转换序列最多包含 4 项");
            let mut injected = vec![];
            for rank in 1..=count {
                let c = &p[format!("injectedChannel{rank}")];
                let channel = if c.is_null() {
                    (rank - 1).to_string()
                } else {
                    label(c)
                };
                let name = format!("{id}_IN{channel}");
                ensure!(
                    !changed.contains(&json!(name)) || signals.contains(&json!(name)),
                    "{name} 正用于注入转换，请先在 {id} 中更换或移除该通道"
                );
                injected.push(name)
            }
            let prev = arr(&p["channels"]);
            let mut channels: Vec<_> = prev
                .iter()
                .filter(|r| {
                    let name = json!(format!("{id}_IN{}", label(&r["channel"])));
                    !changed.contains(&name) || signals.contains(&name)
                })
                .cloned()
                .collect();
            let sample = if f0 {
                prev.first()
                    .and_then(|r| r.get("samplingTime"))
                    .filter(|x| !x.is_null())
                    .cloned()
                    .unwrap_or(json!("3"))
            } else {
                json!("3")
            };
            for sig in signals {
                if let Some(channel) = txt(sig).strip_prefix(&format!("{id}_IN"))
                    && changed.contains(sig)
                    && !injected.iter().any(|x| x == txt(sig))
                    && !channels.iter().any(|r| label(&r["channel"]) == channel)
                {
                    channels.push(json!({"channel":channel,"samplingTime":sample}))
                }
            }
            ensure!(
                prev.is_empty() || !channels.is_empty(),
                "{id} 至少需要一个规则通道，请先更换通道或关闭外设"
            );
            ensure!(
                f0 || channels.len() <= 16,
                "{id} 规则转换序列最多包含 16 项"
            );
            if !f0 && (channels.len() > 1 || count > 1) {
                p["scan"] = json!(true)
            }
            if p["discontinuous"] == true {
                p["discontinuousCount"] =
                    json!(integer(&p["discontinuousCount"], 1).min(channels.len()))
            }
            p["nbrOfConversion"] = json!(channels.len());
            p["scanConvMode"] = json!(channels.len() > 1);
            p["channels"] = V::Array(channels);
        }
    }
    Ok(ports)
}
#[cfg(test)]
#[test]
fn analog_links() -> Result<()> {
    let mut msg = json!({"device":"STM32F103","signals":["ADC1_IN3"],"changed":["ADC1_IN0","ADC1_IN3","DAC_OUT2"],"peripherals":{"ADC1":{"mode":"Enabled","params":{"channels":[{"channel":0}]}},"DAC":{"mode":"Enabled","params":{"out2":true}}}});
    let result = analog(&msg)?;
    assert_eq!(result["ADC1"]["params"]["channels"][0]["channel"], "3");
    assert_eq!(result["DAC"]["params"]["out2"], false);
    msg["signals"] = json!([]);
    assert!(analog(&msg).is_err());
    msg["peripherals"]["ADC1"]["params"]["injectedCount"] = json!(1);
    assert!(analog(&msg).unwrap_err().to_string().contains("注入"));
    Ok(())
}
