//! Build the NVIC view in the chip's original vector order and plan edits without mutating state.
use crate::{arr, interrupts::limits, txt};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use std::collections::HashMap;
fn number(v: &V) -> u64 {
    v.as_u64().or_else(|| txt(v).parse().ok()).unwrap_or(0)
}
fn shared(i: &str) -> bool {
    matches!(i, "ADC1_COMP_IRQn" | "CEC_CAN_IRQn")
}
pub fn rows(s: &V) -> Result<V> {
    let profile = crate::catalog::profile(txt(&s["project"]["deviceId"]))?;
    let n = &s["nvic"];
    let mut map = HashMap::<String, V>::new();
    let mut requests = HashMap::<&str, Vec<V>>::new();
    let mut sources = HashMap::<String, Vec<V>>::new();
    for c in arr(&n["core"]) {
        let i = txt(&c["irq"]);
        let mut r = c.clone();
        r["key"] = json!(format!("core:{i}"));
        r["core"] = json!(true);
        r["owners"] = json!([]);
        r["fixed"] = json!(matches!(i, "NMI_IRQn" | "HardFault_IRQn"));
        map.insert(i.into(), r);
    }
    let t = &s["sys"]["systick"];
    if t["enabled"] == true {
        map.insert("SysTick_IRQn".into(),json!({"irq":"SysTick_IRQn","key":"irq:SysTick_IRQn","core":false,"owners":["__systick"],"enabled":t["interrupt"]==true,"preempt":number(&t["preempt"]),"sub":number(&t["sub"]),"fixed":false}));
    }
    for p in arr(&s["pins"]) {
        let l = number(
            p.get("extiLine")
                .filter(|v| !v.is_null())
                .unwrap_or(&p["index"]),
        );
        let group = if s["project"]["family"] == "STM32F0" {
            match l {
                0..=1 => "0_1",
                2..=3 => "2_3",
                _ => "4_15",
            }
            .into()
        } else {
            match l {
                0..=4 => l.to_string(),
                5..=9 => "9_5".into(),
                _ => "15_10".into(),
            }
        };
        let i = format!("EXTI{group}_IRQn");
        let r=map.entry(i.clone()).or_insert_with(||json!({"irq":i,"key":format!("irq:{i}"),"owners":[],"enabled":true,"fixed":false,"core":false}));
        r["owners"]
            .as_array_mut()
            .unwrap()
            .push(json!(format!("__exti:{}", txt(&p["name"]))));
        for (k, field) in [("preempt", "extiPreempt"), ("sub", "extiSub")] {
            r[k] = json!(r[k].as_u64().unwrap_or(u64::MAX).min(number(&p[field])))
        }
    }
    for p in arr(&s["peripherals"]) {
        let owner = &p["instance"];
        for d in arr(&p["dma"]) {
            if let Some(i) = profile.slots.get(txt(&d["stream"])) {
                requests
                    .entry(i)
                    .or_default()
                    .push(json!({"owner":owner,"name":d["request"]}));
            }
        }
        for e in arr(&p["irqs"]) {
            let i = txt(&e["irq"]);
            if shared(i) && e["enabled"] == true {
                let a = sources.entry(i.into()).or_default();
                if !a.contains(owner) {
                    a.push(owner.clone())
                }
            }
            let r = map.entry(i.into()).or_insert_with(|| {
                let mut r = e.clone();
                r["core"] = json!(false);
                r["fixed"] = json!(false);
                r["owners"] = json!([]);
                r["key"] = json!(format!("irq:{i}"));
                r
            });
            if r["core"] == true || i == "SysTick_IRQn" {
                continue;
            }
            if !arr(&r["owners"]).contains(owner) {
                r["owners"].as_array_mut().unwrap().push(owner.clone());
            }
            if e["enabled"] == true {
                for k in ["enabled", "preempt", "sub"] {
                    r[k] = e[k].clone();
                }
            }
        }
    }
    let mut out = vec![];
    for (raw, def) in profile.vectors.as_object().context("缺少向量表")? {
        let i = match raw.as_str() {
            "NonMaskableInt_IRQn" => "NMI_IRQn",
            "MemoryManagement_IRQn" => "MemManage_IRQn",
            "DebugMonitor_IRQn" => "DebugMon_IRQn",
            "SVC_IRQn" => "SVCall_IRQn",
            v => v,
        };
        let mut r=map.remove(i).or_else(||if i=="RTC_Alarm_IRQn"{map.remove("RTCAlarm_IRQn")}else{None}).unwrap_or_else(||json!({"irq":i,"key":format!("off:{i}"),"enabled":false,"preempt":0,"sub":0,"owners":[],"core":false,"fixed":true}));
        r["name"] = def[0].clone();
        r["forced"] = json!(
            n["forceDma"] == true
                && !arr(&r["owners"]).is_empty()
                && (i.starts_with("DMA1_") || i.starts_with("DMA2_"))
        );
        if let Some(req) = requests.remove(i) {
            r["requests"] = json!(req)
        }
        if shared(i) {
            r["activeSources"] = json!(sources.remove(i).unwrap_or_default())
        }
        out.push(r);
    }
    Ok(V::Array(out))
}
fn set(payload: V) -> V {
    json!({"action":"set-nvic","payload":payload})
}
pub fn change(s: &V) -> Result<V> {
    let e = &s["edit"];
    let i = txt(&e["irq"]);
    let k = txt(&e["key"]);
    let v = &e["value"];
    let src = txt(&e["source"]);
    let n = &s["nvic"];
    let f0 = s["project"]["family"] == "STM32F0";
    let rtos = s["rtos"] == true;
    if k == "priorityGroup" {
        ensure!(
            !f0 && !rtos && v.as_u64().is_some_and(|x| x <= 4),
            "当前配置不允许更改优先级分组"
        );
        let (a, b) = limits(&json!({"nvic":{"priorityGroup":v}}));
        let mut core = arr(&n["core"]).to_vec();
        for r in &mut core {
            r["preempt"] = json!(number(&r["preempt"]).min(a.into()));
            r["sub"] = json!(number(&r["sub"]).min(b.into()));
        }
        return Ok(json!([set(json!({"priorityGroup":v,"core":core}))]));
    }
    if k == "forceDma" && v.is_boolean() {
        return Ok(json!([set(json!({"forceDma":v}))]));
    }
    let list = rows(s)?;
    let r = arr(&list)
        .iter()
        .find(|r| r["irq"] == i)
        .context("当前配置未分配该中断")?;
    let core = r["core"] == true;
    let owners = arr(&r["owners"]);
    ensure!(core || !owners.is_empty(), "当前配置未分配该中断");
    let enabled = core || r["enabled"] == true || r["forced"] == true;
    let init = !core && i != "SysTick_IRQn" && owners.iter().any(|x| !txt(x).starts_with("__"));
    let order = arr(&n["order"]);
    let mut other: Vec<_> = order.iter().filter(|x| **x != i).cloned().collect();
    let (a, b) = limits(s);
    let supports = rtos && !f0 && a >= 5;
    ensure!(enabled || k == "enabled", "请先启用中断");
    if k == "move"
        && matches!(v.as_i64(), Some(1 | -1))
        && let Some(pos) = order.iter().position(|x| x == i)
    {
        let target = (pos as i64 + v.as_i64().unwrap()) as usize;
        ensure!(target <= other.len(), "超出中断顺序范围");
        other.insert(target, json!(i));
        return Ok(json!([set(json!({"order":other}))]));
    }
    if let Some(on) = v.as_bool() {
        if k == "sequence" && init && n["initEnabled"][i] != false {
            if on {
                other.push(json!(i))
            }
            return Ok(json!([set(json!({"order":other}))]));
        }
        if (k == "initEnabled" && init)
            || (k == "handlers" && !core && i != "SysTick_IRQn")
            || (k == "usesRtos" && init && supports)
        {
            let mut changes = vec![];
            if k == "usesRtos" && on && number(&r["preempt"]) < 5 {
                let mut p = s.clone();
                p["edit"] = json!({"irq":i,"key":"preempt","value":5});
                changes.extend(arr(&change(&p)?).iter().cloned());
            }
            let mut payload = json!({});
            payload[k] = n[k].clone();
            payload[k][i] = v.clone();
            if k == "initEnabled" {
                payload["order"] = json!(other)
            }
            changes.push(set(payload));
            return Ok(V::Array(changes));
        }
    }
    ensure!(r["fixed"] != true, "此中断的优先级固定");
    if k == "enabled" {
        ensure!(
            v.is_boolean() && r["forced"] != true && !core,
            "此中断由系统管理"
        )
    } else {
        ensure!(
            matches!(k, "preempt" | "sub")
                && v.as_u64()
                    .is_some_and(|x| x <= u64::from(if k == "preempt" { a } else { b })
                        && !(k == "preempt" && supports && n["usesRtos"][i] == true && x < 5)),
            "优先级超出当前分组的范围"
        );
    }
    if core {
        let mut list = arr(&n["core"]).to_vec();
        for row in &mut list {
            if row["irq"] == i {
                row[k] = v.clone()
            }
        }
        return Ok(json!([set(json!({"core":list}))]));
    }
    ensure!(
        src.is_empty() || (shared(i) && k == "enabled" && owners.iter().any(|x| x == src)),
        "无效的中断来源"
    );
    let mut edits = vec![];
    for owner in arr(&r["activeSources"])
        .iter()
        .chain(owners)
        .map(txt)
        .filter(|x| src.is_empty() || *x == src)
    {
        if owner == "__systick" {
            let mut tick = s["sys"]["systick"].clone();
            tick[if k == "enabled" { "interrupt" } else { k }] = v.clone();
            edits.push(json!({"action":"set-sys","payload":{"systick":tick}}))
        } else if let Some(pin) = owner.strip_prefix("__exti:") {
            let field = match k {
                "enabled" => "extiMode",
                "preempt" => "extiPreempt",
                _ => "extiSub",
            };
            let val = if k == "enabled" {
                json!(if v == true { "interrupt" } else { "event" })
            } else {
                v.clone()
            };
            edits
                .push(json!({"action":"set-pin-attrs","payload":{"pin":pin,"patch":{(field):val}}}))
        } else if let Some(p) = arr(&s["peripherals"])
            .iter()
            .find(|p| p["instance"] == owner)
        {
            if owner == "RTC" && k == "enabled" && v == true {
                ensure!(
                    i != "TAMPER_IRQn",
                    "F1 防侵入中断需要单独配置 BKP，当前 RTC 页面未提供该功能"
                );
                let params = &p["params"];
                if i == "TAMP_STAMP_IRQn" && params["timestampEnable"] != true {
                    ensure!(
                        params["calibrationOutput"] != true
                            && matches!(txt(&params["output"]), "" | "disable"),
                        "时间戳与 RTC 输出共用引脚，请先关闭输出"
                    );
                    return Ok(
                        json!([{"action":"set-peripheral","payload":{"instance":"RTC","mode":"Enabled","params":{"timestampEnable":true,"timestampInterrupt":true}}}]),
                    );
                }
            }
            let mut irqs = arr(&p["irqs"]).to_vec();
            for entry in &mut irqs {
                if entry["irq"] == i {
                    if !src.is_empty() && enabled {
                        entry["preempt"] = r["preempt"].clone();
                        entry["sub"] = r["sub"].clone()
                    }
                    entry[k] = v.clone()
                }
            }
            edits.push(json!({"action":"set-peripheral-config","payload":{"instance":owner,"sourceOnly":!src.is_empty(),"patch":{"irqs":irqs}}}));
            break;
        }
    }
    if edits.is_empty() {
        bail!("中断所属外设已关闭")
    }
    Ok(V::Array(edits))
}
fn aux(id: &str) -> bool {
    matches!(id, "COMP1" | "COMP2" | "HDMI_CEC" | "CEC" | "IRTIM")
}
fn applies(profile: &crate::catalog::Profile, id: &str, cfg: &V, irq: &str) -> bool {
    if irq.starts_with("DMA1_") || irq.starts_with("DMA2_") {
        return arr(&cfg["dma"]).iter().any(|r| {
            profile
                .slots
                .get(txt(&r["stream"]))
                .is_some_and(|k| k == irq)
        });
    }
    let key = id.replacen("I2S", "SPI", 1);
    let owners = arr(&profile.vectors[irq][1]);
    key != "DMA"
        && owners.iter().any(|x| {
            x == &key
                || (key == "DAC" && matches!(txt(x), "DAC1" | "DAC2"))
                || (key == "HDMI_CEC" && x == "CEC")
        })
}
pub(crate) fn f0_wakeup(chip: &str) -> bool {
    let small = chip.split("STM32F0").nth(1).unwrap_or_default();
    ["71", "72", "78", "91", "98"]
        .iter()
        .any(|v| small.starts_with(v))
        || (small.starts_with("30") && small.as_bytes().get(3) == Some(&b'C'))
        || (small.starts_with("70") && small.as_bytes().get(3) == Some(&b'B'))
}
fn rtc(params: &mut V, chip: &str, irq: &str, row: &V) {
    let small = chip.split("STM32F0").nth(1).unwrap_or_default();
    let wake = f0_wakeup(chip);
    let (prefix, events): (&str, &[&str]) = match irq {
        "RTC_IRQn" if !small.is_empty() => (
            "alarm",
            if wake {
                &["alarmA", "wakeup", "timestamp"]
            } else {
                &["alarmA", "timestamp"]
            },
        ),
        "RTC_IRQn" if chip.contains("STM32F1") => ("global", &["second", "overflow"]),
        "RTCAlarm_IRQn" => ("alarm", &["alarmA"]),
        "RTC_Alarm_IRQn" => ("alarm", &["alarmA", "alarmB"]),
        "RTC_WKUP_IRQn" => ("wakeup", &["wakeup"]),
        "TAMP_STAMP_IRQn" => ("timestamp", &["timestamp"]),
        _ => return,
    };
    params[format!("{prefix}Preempt")] = row["preempt"].clone();
    params[format!("{prefix}Sub")] = row["sub"].clone();
    let selected: Vec<_> = events
        .iter()
        .copied()
        .filter(|k| prefix == "global" || params[format!("{k}Enable")] == true)
        .collect();
    if row["enabled"] != true {
        for k in events {
            params[format!("{k}Interrupt")] = json!(false)
        }
    } else if !selected
        .iter()
        .any(|k| params[format!("{k}Interrupt")] == true)
    {
        let k = selected.first().copied().unwrap_or(events[0]);
        if prefix != "global" {
            params[format!("{k}Enable")] = json!(true)
        }
        params[format!("{k}Interrupt")] = json!(true)
    }
}
pub fn sync(s: &V) -> Result<V> {
    let chip = txt(&s["device"]);
    let profile = crate::catalog::profile(chip)?;
    let id = txt(&s["instance"]);
    let mut ports = s["peripherals"].clone();
    let (pre, sub) = limits(
        &json!({"project":{"family":if chip.contains("STM32F0"){"STM32F0"}else{""}},"nvic":{"priorityGroup":s["group"]}}),
    );
    let mut rows = arr(&s["irqs"]).to_vec();
    for r in &mut rows {
        for (key, hi) in [("preempt", pre), ("sub", sub)] {
            r[key] = json!(number(&r[key]).min(hi.into()));
        }
        let irq = txt(&r["irq"]);
        let on = r["enabled"] == true;
        let cfg = &mut ports[id];
        if !irq.starts_with("DMA") && (aux(id) || matches!(id, "TSC" | "TOUCHSENSING")) {
            cfg["params"]["interrupt"] = json!(on)
        }
        if id == "RTC" && txt(&r["source"]).is_empty() {
            let p = &mut cfg["params"];
            if p.is_null() {
                *p = json!({})
            }
            rtc(p, chip, irq, r)
        }
        let prefix = if id == "WWDG" && irq == "WWDG_IRQn" {
            Some("ewi")
        } else if id.starts_with("TIM")
            && !irq.starts_with("DMA")
            && (!matches!(id, "TIM1" | "TIM8") || irq.contains("_UP"))
        {
            Some("update")
        } else {
            None
        };
        if let Some(prefix) = prefix {
            let p = &mut cfg["params"];
            p[if prefix == "ewi" {
                "ewi"
            } else {
                "updateInterrupt"
            }] = json!(on);
            p[format!("{prefix}Preempt")] = r["preempt"].clone();
            p[format!("{prefix}Sub")] = r["sub"].clone();
        }
        for (owner, other) in ports.as_object_mut().context("外设配置无效")? {
            if owner == id || txt(&other["mode"]).is_empty() || !applies(profile, owner, other, irq)
            {
                continue;
            }
            let multiple = chip.contains("STM32F0") && shared(irq);
            let mask = multiple && s["sourceOnly"] != true && !on;
            if mask && aux(owner) {
                other["params"]["interrupt"] = json!(false)
            }
            if other["irqs"].is_null() {
                other["irqs"] = json!([])
            }
            let entries = other["irqs"].as_array_mut().context("中断配置无效")?;
            let mut found = false;
            for copy in entries.iter_mut().filter(|x| x["irq"] == irq) {
                found = true;
                copy["enabled"] = json!(if multiple {
                    copy["enabled"] == true && !mask
                } else {
                    on
                });
                for k in ["preempt", "sub"] {
                    copy[k] = r[k].clone()
                }
            }
            if !found && !multiple {
                let mut new = r.clone();
                new.as_object_mut().unwrap().remove("source");
                entries.push(new)
            }
        }
    }
    ports[id]["irqs"] = json!(rows);
    Ok(ports)
}
