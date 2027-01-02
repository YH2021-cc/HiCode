//! Signals with dedicated pads, shared buses and controller-level ownership.
use super::{active, candidate, numbered};
use crate::{arr, txt};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use std::collections::{BTreeMap, HashSet};
fn string(v: &V, fallback: &str) -> String {
    if v.is_null() {
        fallback.into()
    } else {
        v.as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| v.to_string())
    }
}
fn width(v: &V, default: usize) -> Result<usize> {
    let n = string(v, "").parse::<usize>().unwrap_or(0);
    ensure!(n <= 32, "存储器总线宽度无效");
    Ok(if n == 0 { default } else { n })
}
fn bus(out: &mut Vec<String>, prefix: &str, n: usize) {
    out.extend((0..n).map(|i| format!("{prefix}{i}")))
}
fn names(words: &str) -> Vec<String> {
    words.split_whitespace().map(str::to_owned).collect()
}
fn bank(id: &str) -> bool {
    matches!(id, "FSMC_CF" | "FSMC_SDRAM1" | "FSMC_SDRAM2")
        || ["FSMC_NOR", "FSMC_NAND"]
            .iter()
            .any(|k| matches!(id.strip_prefix(k), Some("1" | "2" | "3" | "4")))
}
fn bank_signals(id: &str, p: &V, prefix: &str) -> Result<Vec<String>> {
    let n = &id[id.len() - 1..];
    let mut lines;
    if id.starts_with("FSMC_NOR") {
        lines = vec![
            format!("NE{}", string(&p["bank"], n)),
            "NOE".into(),
            "NWE".into(),
        ];
        bus(&mut lines, "D", if p["dataWidth"] == "8" { 8 } else { 16 });
        if p["memoryType"].as_str().unwrap_or("lcd") == "lcd" {
            let sel = txt(&p["lcdRegisterSelect"]);
            if numbered(sel, "A") {
                lines.push(sel.into())
            }
        } else {
            bus(&mut lines, "A", width(&p["addressWidth"], 0)?);
            if p["byteEnable"] == true {
                lines.extend(names("NBL0 NBL1"))
            }
            for (k, x) in [("waitMode", "NWAIT"), ("clockMode", "CLK")] {
                if !matches!(txt(&p[k]), "" | "disable") {
                    lines.push(x.into())
                }
            }
        }
    } else if id.starts_with("FSMC_SDRAM") {
        let sel = string(&p["bank"], if n == "1" { "0" } else { "1" });
        lines = names("SDCLK SDNRAS SDNCAS SDNWE");
        lines.push(format!("SDNE{sel}"));
        lines.push(format!("SDCKE{sel}"));
        bus(&mut lines, "D", width(&p["dataWidth"], 16)?);
        bus(&mut lines, "A", width(&p["rowBits"], 12)?);
        lines.extend(names("BA0 BA1"))
    } else if id.starts_with("FSMC_NAND") {
        lines = names(&format!("NCE{n} NOE NWE CLE ALE NWAIT"));
        bus(&mut lines, "D", if p["dataWidth"] == "16" { 16 } else { 8 });
    } else {
        lines = names("NCE4_1 NCE4_2 NIORD NIOWR NREG INTR NWAIT");
        bus(&mut lines, "D", 16);
        bus(&mut lines, "A", 11);
    }
    Ok(lines.into_iter().map(|x| format!("{prefix}_{x}")).collect())
}
pub(super) fn memory_signals(ports: &V, prefix: &str, check: bool) -> Result<Vec<String>> {
    let mut signals = vec![];
    let mut seen = HashSet::new();
    for (k, c) in ports.as_object().context("无效的存储区配置")? {
        if !bank(k) || c["mode"] != "Enabled" {
            continue;
        }
        for x in bank_signals(k, &c["params"], prefix)? {
            if seen.insert(x.clone()) {
                signals.push(x)
            } else if check && (x.contains("_NE") || x.contains("_SDNE")) {
                bail!("{x} 已被其他存储区占用")
            }
        }
    }
    Ok(signals)
}
pub(super) fn memory(s: &V, id: &str, plan: &mut V, p: &V) -> Result<Option<Vec<String>>> {
    let controller = matches!(id, "FSMC" | "FMC");
    if !controller && !bank(id) {
        return Ok(None);
    }
    plan["memory"] = json!(true);
    let prefix = if arr(&s["pads"]).iter().any(|v| candidate(v, "FMC_NE1")) {
        "FMC"
    } else {
        "FSMC"
    };
    let prev = memory_signals(&plan["peripherals"], prefix, false)?;
    let ports = plan["peripherals"]
        .as_object_mut()
        .context("存储区配置无效")?;
    ports.remove("FMC");
    ports.remove("FSMC");
    if controller {
        if !active(&s["change"]) {
            ports.retain(|k, _| !bank(k))
        } else if prev.is_empty() {
            ports.insert("FSMC_NOR1".into(),json!({"mode":"Enabled","params":{"bank":"1","chipSelect":"NE1","dataWidth":"16","memoryType":"lcd"}}));
        }
    } else if !active(&s["change"]) {
        ports.remove(id);
    } else {
        let cfg = ports.entry(id.to_owned()).or_insert(json!({}));
        cfg["mode"] = json!("Enabled");
        cfg["params"] = p.clone();
    }
    let selected = memory_signals(&plan["peripherals"], prefix, true)
        .map_err(|e| anyhow::anyhow!("引脚冲突：{id} 未启用。{e}"))?;
    plan["pins"].as_object_mut().unwrap().retain(|_, v| {
        let x = txt(&v["signal"]);
        !(x.starts_with("FMC_") || x.starts_with("FSMC_"))
            || selected.iter().any(|n| n == x)
            || (!selected.is_empty() && !prev.iter().any(|n| n == x))
    });
    Ok(Some(selected))
}
pub(super) fn assigned<'a>(pins: &'a V, sig: &str) -> Option<&'a str> {
    pins.as_object()?
        .iter()
        .find(|(_, p)| p["signal"] == sig)
        .map(|(k, _)| k.as_str())
}
fn available(s: &V, pin: &str, sig: &str) -> bool {
    arr(&s["pads"])
        .iter()
        .any(|p| p["name"] == pin && candidate(p, sig))
}
fn remove(pins: &mut V, name: &str) {
    pins.as_object_mut().unwrap().remove(name);
}
fn cleanup(pins: &mut V, owned: impl Fn(&str) -> bool, needed: &[String]) {
    pins.as_object_mut().unwrap().retain(|_, v| {
        let sig = txt(&v["signal"]);
        !owned(sig) || needed.iter().any(|x| x == sig)
    })
}
fn eth(s: &V, pins: &mut V, p: &V, prev: &V, on: bool) -> Result<Vec<String>> {
    let old = prev["phyResetPin"].as_str().unwrap_or("none");
    let target = if on && p["phyReset"] == true {
        p["phyResetPin"].as_str().unwrap_or("none")
    } else {
        "none"
    };
    let owned = prev["phyReset"] == true
        && pins[old]["label"] == "ETH_PHY_RESET"
        && pins[old]["signal"] == "GPIO_Output";
    if owned && old != target {
        remove(pins, old)
    }
    if target != "none" {
        ensure!(
            available(s, target, "GPIO_Output"),
            "{target} 不是有效的复位引脚"
        );
        ensure!(
            pins.get(target).is_none() || owned && old == target,
            "{target} 已被 {} 占用",
            txt(&pins[target]["signal"])
        );
        pins[target]["signal"] = json!("GPIO_Output");
        pins[target]["init"] = json!("high");
        pins[target]["label"] = json!("ETH_PHY_RESET");
    }
    if !on {
        return Ok(vec![]);
    }
    let wanted = eth_signals(p);
    let remap = p["remap"]
        .as_bool()
        .unwrap_or(pins["PD9"]["signal"] == "ETH_RXD0");
    let target = |x: &str| {
        if s["family"] != "STM32F1" {
            return None;
        }
        let pair = eth_group(x)?;
        Some(pair[usize::from(remap)])
    };
    let mut removed = BTreeMap::new();
    pins.as_object_mut().unwrap().retain(|pin, v| {
        let x = txt(&v["signal"]);
        if !x.starts_with("ETH_") || x == "ETH_PPS_OUT" {
            return true;
        }
        if wanted.iter().any(|sig| sig == x) && target(x).is_none_or(|pad| pad == pin) {
            return true;
        }
        removed.insert(x.to_owned(), v.clone());
        false
    });
    for x in &wanted {
        if let Some(pin) = target(x)
            && pins[pin]["signal"] != x.as_str()
        {
            ensure!(available(s, pin, x), "当前封装不支持 {pin} 的 {x}");
            ensure!(
                pins.get(pin).is_none(),
                "{pin} 已被 {} 占用",
                txt(&pins[pin]["signal"])
            );
            pins[pin] = removed.remove(x).unwrap_or_else(|| json!({"signal":x}));
        }
    }
    Ok(wanted)
}
fn auxiliary(s: &V, id: &str, pins: &mut V, p: &V, existing: bool) -> Result<()> {
    let target = s["change"]["params"]["routePin"].as_str();
    let move_pad = |pins: &mut V, sig: &str, dest: &str| -> Result<()> {
        let old = assigned(pins, sig).map(str::to_owned);
        if old.as_deref() == Some(dest) {
            return Ok(());
        }
        if dest != "none" {
            ensure!(available(s, dest, sig), "{dest} 不支持 {sig}");
            if let Some(v) = pins.get(dest) {
                bail!(
                    "{dest} 已被 {} 占用",
                    v["signal"]
                        .as_str()
                        .or(v["label"].as_str())
                        .unwrap_or("GPIO")
                )
            }
            pins[dest] = old
                .as_ref()
                .map(|k| pins[k].clone())
                .unwrap_or_else(|| json!({"signal":sig}));
        }
        if let Some(name) = old {
            remove(pins, &name)
        }
        Ok(())
    };
    if matches!(id, "COMP1" | "COMP2") {
        let pos = format!("{id}_INP");
        let neg = format!("{id}_INM");
        let out = format!("{id}_OUT");
        let external = p["inverting"]
            .as_str()
            .map(|x| x == "io")
            .unwrap_or(!existing || assigned(pins, &neg).is_some());
        let dest = target
            .or_else(|| assigned(pins, &out))
            .unwrap_or("none")
            .to_owned();
        if dest == "none" {
            move_pad(pins, &out, "none")?
        }
        move_pad(pins, &pos, if id == "COMP1" { "PA1" } else { "PA3" })?;
        move_pad(
            pins,
            &neg,
            if !external {
                "none"
            } else if id == "COMP1" {
                "PA0"
            } else {
                "PA2"
            },
        )?;
        move_pad(pins, &out, &dest)?;
    } else {
        let (x, default) = if id == "IRTIM" {
            ("IR_OUT", "PB9")
        } else {
            ("CEC", "PB8")
        };
        let dest = target
            .or_else(|| assigned(pins, x))
            .or_else(|| {
                if available(s, default, x) {
                    Some(default)
                } else {
                    arr(&s["pads"])
                        .iter()
                        .find(|v| candidate(v, x))
                        .map(|v| txt(&v["name"]))
                }
            })
            .context("当前封装无可用引脚")?
            .to_owned();
        ensure!(dest != "none", "必须选择 {x} 引脚");
        move_pad(pins, x, &dest)?;
    }
    Ok(())
}
pub(super) fn touch_group(sig: &str) -> Option<usize> {
    let (g, ch) = sig.strip_prefix("TSC_G")?.split_once("_IO")?;
    if !matches!(ch, "1" | "2" | "3" | "4") {
        return None;
    }
    g.parse().ok().filter(|v| (1..=8).contains(v))
}
fn touch(s: &V, pins: &mut V, params: &mut V, existing: bool) -> Result<()> {
    let mut pads = arr(&s["pads"])
        .iter()
        .flat_map(|p| {
            arr(&p["candidates"])
                .iter()
                .map(move |sig| (txt(sig), txt(&p["name"])))
        })
        .filter(|(sig, _)| touch_group(sig).is_some())
        .collect::<Vec<_>>();
    pads.sort_by_key(|p| p.0);
    let group = |pins: &V, n: usize| {
        let mut found = pins
            .as_object()
            .unwrap()
            .values()
            .map(|v| txt(&v["signal"]))
            .filter(|x| touch_group(x) == Some(n))
            .map(str::to_owned)
            .collect::<Vec<_>>();
        found.sort();
        found
    };
    let put = |pins: &mut V, x: &str, name: Option<&str>| -> Result<()> {
        let pin = arr(&s["pads"])
            .iter()
            .find(|p| name.is_none_or(|k| p["name"] == k) && candidate(p, x))
            .with_context(|| format!("当前封装不支持 {x}"))?;
        let key = txt(&pin["name"]);
        if let Some(old) = pins.get(key) {
            ensure!(
                old["signal"] == x,
                "{key} 已被 {} 占用",
                old["signal"]
                    .as_str()
                    .or(old["label"].as_str())
                    .unwrap_or("GPIO")
            )
        }
        pins[key]["signal"] = json!(x);
        Ok(())
    };
    let pair = |pins: &mut V, n: usize, x: &str| -> Result<()> {
        let (sig, _) = pads
            .iter()
            .find(|(k, name)| touch_group(k) == Some(n) && *k != x && pins.get(*name).is_none())
            .with_context(|| format!("G{n} 没有配对引脚"))?;
        put(pins, sig, None)
    };
    let drop_pad = |pins: &mut V, x: &str| {
        pins.as_object_mut()
            .unwrap()
            .retain(|_, v| v["signal"] != x)
    };
    for n in 1..=8 {
        let k = format!("sample{n}");
        if let Some(last) = group(pins, n).last()
            && params[&k].is_null()
        {
            params[k] = json!(last)
        }
    }
    if !existing {
        if (1..=8).all(|n| group(pins, n).is_empty()) {
            put(pins, "TSC_G1_IO1", None)?;
            put(pins, "TSC_G1_IO4", None)?
        }
        for n in 1..=8 {
            let ios = group(pins, n);
            if let [only] = ios.as_slice() {
                pair(pins, n, only)?
            }
        }
    }
    let key = txt(&s["change"]["params"]["tscRoute"]);
    let value = txt(&s["change"]["params"]["tscValue"]);
    if key == "sync" {
        drop_pad(pins, "TSC_SYNC");
        if value != "none" {
            put(pins, "TSC_SYNC", Some(value))?
        }
    } else if let Some(n) = key
        .strip_prefix("sample")
        .and_then(|v| v.parse::<usize>().ok())
        .filter(|v| (1..=8).contains(v))
    {
        let ios = group(pins, n);
        if value == "none" {
            for x in ios {
                drop_pad(pins, &x)
            }
            params.as_object_mut().unwrap().remove(key);
        } else {
            ensure!(touch_group(value) == Some(n), "采样引脚不属于当前组");
            if let Some(last) = ios.last()
                && !ios.iter().any(|x| x == value)
            {
                drop_pad(pins, params[key].as_str().unwrap_or(last))
            }
            put(pins, value, None)?;
            if ios.is_empty() {
                pair(pins, n, value)?
            }
            params[key] = json!(value)
        }
    } else if touch_group(key).is_some() {
        if value == "true" {
            put(pins, key, None)?
        } else {
            drop_pad(pins, key)
        }
    }
    for k in ["tscRoute", "tscValue"] {
        params.as_object_mut().unwrap().remove(k);
    }
    let mut any = false;
    for n in 1..=8 {
        let ios = group(pins, n);
        if let Some(last) = ios.last() {
            any = true;
            let k = format!("sample{n}");
            let sample = params[&k].as_str().unwrap_or(last).to_owned();
            ensure!(
                ios.contains(&sample) && ios.len() > 1,
                "TSC G{n} 需要一个采样电容和至少一个触摸电极，请在 Touch Channels 中调整"
            );
            params[k] = json!(sample)
        }
    }
    ensure!(any, "请在 Touch Channels 中至少配置一组采样电容和触摸电极");
    Ok(())
}
pub(super) fn special(s: &V, id: &str, plan: &mut V, params: &V) -> Result<Vec<String>> {
    let on = active(&s["change"]);
    let f1 = s["family"] == "STM32F1";
    let f4 = s["family"] == "STM32F4";
    let mut wanted = vec![];
    let mut suffix = vec![];
    let ports = &s["prepared"]["peripherals"];
    let existing = active(&ports[id]);
    let prev = &ports[id]["params"];
    let pins = &mut plan["pins"];
    let p = params;
    match id {
        "RTC" => {
            if on
                && p["clockSource"].as_str().unwrap_or("lse") == "lse"
                && arr(&s["pads"])
                    .iter()
                    .any(|pad| candidate(pad, "RCC_OSC32_IN"))
            {
                wanted = names("RCC_OSC32_IN RCC_OSC32_OUT")
            }
            if on
                && (p["calibrationOutput"] == true
                    || p["timestampEnable"] == true
                    || !matches!(txt(&p["output"]), "" | "disable"))
            {
                wanted.push(
                    if f4 {
                        "RTC_AF1"
                    } else if f1 {
                        "RTC_OUT"
                    } else if p["timestampEnable"] == true {
                        "RTC_TS"
                    } else if p["calibrationOutput"] == true {
                        "RTC_OUT_CALIB"
                    } else {
                        "RTC_OUT_ALARM"
                    }
                    .into(),
                )
            }
            let free = !txt(&ports[id]["mode"]).is_empty()
                && prev["clockSource"].as_str().unwrap_or("lse") == "lse"
                && s["rcc"]["lse"] != true
                && s["rcc"]["mco"] != "lse";
            cleanup(
                pins,
                |x| {
                    matches!(
                        x,
                        "RTC_OUT" | "RTC_OUT_CALIB" | "RTC_OUT_ALARM" | "RTC_TS" | "RTC_AF1"
                    ) || free && matches!(x, "RCC_OSC32_IN" | "RCC_OSC32_OUT")
                },
                &wanted,
            )
        }
        "ETH" => return eth(s, pins, p, prev, on),
        "DAC" | "DAC1" => {
            let route = s["change"]["routeDacChannels"] == true;
            if on && (route || !existing) {
                let cfg = if route { p } else { prev };
                if cfg["out1"] != false {
                    wanted.push(format!("{id}_OUT1"))
                }
                if cfg["out2"] == true {
                    wanted.push(format!("{id}_OUT2"))
                }
            }
            if route {
                cleanup(pins, |x| x.starts_with(&format!("{id}_OUT")), &wanted);
                let old = prev["extiPin"].as_str().unwrap_or("PF9");
                let owned = prev["externalTrigger"] == true
                    && pins[old]["label"] == "DAC_EXTI9"
                    && pins[old]["signal"] == "GPIO_Input";
                let target = if on && p["externalTrigger"] == true {
                    p["extiPin"].as_str().unwrap_or(old)
                } else {
                    ""
                };
                if owned && old != target {
                    remove(pins, old)
                }
                if !target.is_empty() {
                    ensure!(
                        available(s, target, &format!("{id}_EXTI9")),
                        "当前封装不支持 {target} 作为 DAC 触发源。"
                    );
                    ensure!(
                        (pins.get(target).is_none() || owned && old == target)
                            && !pins.as_object().unwrap().iter().any(|(k, v)| k != target
                                && k.len() == 3
                                && k.starts_with('P')
                                && k.ends_with('9')
                                && !txt(&v["extiMode"]).is_empty()),
                        "{target} 或 EXTI9 已被占用。"
                    );
                    let edge = match txt(&p["extiEdge"]) {
                        "both" => "both",
                        "falling" => "falling",
                        _ => "rising",
                    };
                    let cfg = &mut pins[target];
                    cfg["signal"] = json!("GPIO_Input");
                    cfg["label"] = json!("DAC_EXTI9");
                    cfg["extiLine"] = json!(9);
                    cfg["extiMode"] = json!("event");
                    cfg["extiEdge"] = json!(edge);
                }
            }
        }
        _ if !on => (),
        "TSC" | "TOUCHSENSING" => {
            let mut params = p.clone();
            touch(s, pins, &mut params, existing)?;
            plan["peripherals"][id]["mode"] = json!("Enabled");
            plan["peripherals"][id]["params"] = params;
            return Ok(vec![]);
        }
        "COMP1" | "COMP2" | "IRTIM" | "CEC" | "HDMI_CEC" => {
            auxiliary(s, id, pins, p, !txt(&ports[id]["mode"]).is_empty())?
        }
        "USB" => {
            ensure!(
                !(s["family"] == "STM32F0"
                    && matches!(txt(&s["package"]), "TSSOP20" | "UFQFPN28")
                    && ["PA9", "PA10"]
                        .iter()
                        .any(|k| !txt(&pins[*k]["signal"]).is_empty())),
                "USB 与 PA9、PA10 共用封装引脚，请先解除冲突。"
            );
            ensure!(
                !(txt(&s["device"]).contains("STM32F103")
                    && (active(&ports["CAN"]) || active(&ports["CAN1"]))),
                "USB 和 CAN 共用专用 SRAM，重映射引脚后仍不能同时使用。"
            );
            if !existing {
                suffix = names("DM DP")
            }
        }
        "USB_OTG_FS" | "USB_OTG_HS" => {
            let peer = if id == "USB_OTG_FS" {
                "USB_OTG_HS"
            } else {
                "USB_OTG_FS"
            };
            ensure!(
                !f4 || !active(&ports[peer]),
                "当前工程使用单个 USB 协议栈，请先关闭 {peer}。"
            );
            suffix = otg(id, p, pins, f1, f4);
        }
        "DCMI" => {
            let (mode, _, size) = camera_mode(p)?;
            suffix = names(if mode == "embedded8" {
                "PIXCLK"
            } else {
                "PIXCLK HSYNC VSYNC"
            });
            bus(&mut suffix, "D", size);
        }
        "SAI1" => {
            let block = p["block"].as_str().unwrap_or("A");
            ensure!(matches!(block, "A" | "B" | "AB"), "SAI1 音频块无效");
            for b in block.chars() {
                if b == 'A' || block == "B" {
                    suffix.extend([format!("FS_{b}"), format!("SCK_{b}")])
                }
                suffix.push(format!("SD_{b}"))
            }
        }
        "SDIO" => {
            let (_, n) = sdio_mode(txt(&s["change"]["mode"]), p);
            suffix = names("CK CMD");
            bus(&mut suffix, "D", n)
        }
        "LTDC" if !existing => {
            suffix = names("CLK HSYNC VSYNC DE R3 R4 R5 R6 R7 G2 G3 G4 G5 G6 G7 B3 B4 B5 B6 B7")
        }
        _ if numbered(id, "FMPI2C") && !existing => suffix = names("SCL SDA"),
        _ => (),
    }
    wanted.extend(suffix.iter().map(|x| format!("{id}_{x}")));
    if on && matches!(id, "DCMI" | "SDIO" | "SAI1" | "USB_OTG_FS" | "USB_OTG_HS") {
        let prefix = format!("{id}_");
        let mclk = if p["block"] == "B" {
            "SAI1_MCLK_B"
        } else {
            "SAI1_MCLK_A"
        };
        cleanup(
            pins,
            |x| x.starts_with(&prefix) && !(id == "SAI1" && x.starts_with(mclk)),
            &wanted,
        );
    }
    Ok(wanted)
}

pub(crate) fn camera_mode(p: &V) -> Result<(String, &'static str, usize)> {
    let mode = string(
        &p["dcmiMode"],
        if p["syncMode"] == "external" {
            ""
        } else {
            "embedded8"
        },
    );
    let mode = if mode.is_empty() {
        format!("external{}", string(&p["dataWidth"], "8"))
    } else {
        mode
    };
    ensure!(
        matches!(
            mode.as_str(),
            "embedded8" | "external8" | "external10" | "external12" | "external14"
        ),
        "不支持的 DCMI 模式"
    );
    let size = mode[8..].parse()?;
    let sync = if mode == "embedded8" {
        "embedded"
    } else {
        "external"
    };
    Ok((mode, sync, size))
}
pub(crate) fn sdio_mode(mode: &str, p: &V) -> (&'static str, usize) {
    match mode {
        "SD 1 bit" => ("SD 1 bit", 1),
        "SD 4 bits Wide bus" => ("SD 4 bits Wide bus", 4),
        "MMC 1 bit" => ("MMC 1 bit", 1),
        "MMC 4 bits Wide bus" => ("MMC 4 bits Wide bus", 4),
        "MMC 8 bits Wide bus" => ("MMC 8 bits Wide bus", 8),
        _ => match string(&p["busWidth"], "").as_str() {
            "1" => ("SD 1 bit", 1),
            "8" => ("MMC 8 bits Wide bus", 8),
            _ => ("SD 4 bits Wide bus", 4),
        },
    }
}

pub(super) fn eth_signals(p: &V) -> Vec<String> {
    let mut wanted = names("MDIO MDC RXD0 RXD1 TX_EN TXD0 TXD1");
    wanted.extend(names(if p["interface"] == "mii" {
        "RX_CLK TX_CLK RX_DV RX_ER CRS COL RXD2 RXD3 TXD2 TXD3"
    } else {
        "REF_CLK CRS_DV"
    }));
    wanted
        .iter()
        .map(|x| format!("ETH_{x}"))
        .collect::<Vec<_>>()
}
pub(super) fn eth_group(x: &str) -> Option<[&'static str; 2]> {
    Some(match x {
        "ETH_CRS_DV" | "ETH_RX_DV" => ["PA7", "PD8"],
        "ETH_RXD0" => ["PC4", "PD9"],
        "ETH_RXD1" => ["PC5", "PD10"],
        "ETH_RXD2" => ["PB0", "PD11"],
        "ETH_RXD3" => ["PB1", "PD12"],
        _ => return None,
    })
}
pub(super) fn otg(id: &str, p: &V, pins: &V, f1: bool, f4: bool) -> Vec<String> {
    let mut suffix;
    let external = p["phy"].as_str().map(|x| x == "ulpi").unwrap_or_else(|| {
        pins.as_object()
            .into_iter()
            .flat_map(|m| m.values())
            .any(|c| txt(&c["signal"]).starts_with("USB_OTG_HS_ULPI_"))
    });
    if f4 && id == "USB_OTG_HS" && external {
        suffix = names("ULPI_CK ULPI_STP ULPI_DIR ULPI_NXT");
        bus(&mut suffix, "ULPI_D", 8)
    } else {
        suffix = names("DM DP");
        if p["vbusSensing"].as_bool().unwrap_or(f1) {
            suffix.push("VBUS".into())
        }
        if f1 && p["usbRole"] == "otg" {
            suffix.push("ID".into())
        }
        if p["sofOutput"] == true {
            suffix.push("SOF".into())
        }
    }

    suffix
}
