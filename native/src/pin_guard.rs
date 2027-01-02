//! Validate edits to the live pinout against already enabled peripherals.
use super::{active, bus, bus_groups, numbered, special::*};
use crate::{linkage::owns, resource_owner, txt};
use anyhow::{Result, bail, ensure};
use serde_json::Value as V;
use std::collections::{BTreeMap, HashSet};
fn signals(pins: &V) -> HashSet<&str> {
    pins.as_object()
        .into_iter()
        .flat_map(|m| m.values())
        .map(|p| txt(&p["signal"]))
        .collect()
}
fn touch(signals: &HashSet<&str>, params: &V) -> BTreeMap<usize, (String, Vec<String>)> {
    let mut groups = BTreeMap::<usize, Vec<String>>::new();
    for x in signals {
        if let Some(n) = touch_group(x) {
            groups.entry(n).or_default().push((*x).to_owned())
        }
    }
    groups
        .into_iter()
        .map(|(n, mut pads)| {
            pads.sort();
            let sample = params[format!("sample{n}")]
                .as_str()
                .unwrap_or(pads.last().unwrap())
                .to_owned();
            (n, (sample, pads))
        })
        .collect()
}
fn validate_eth(
    file: &V,
    before: &V,
    old: &HashSet<&str>,
    now: &HashSet<&str>,
    f1: bool,
) -> Result<()> {
    let cfg = &file["peripherals"]["ETH"];
    if !active(cfg) {
        return Ok(());
    }
    let pins = &file["pins"];
    let p = &cfg["params"];
    let needed = eth_signals(p);
    for x in &needed {
        ensure!(
            !old.contains(x.as_str()) || now.contains(x.as_str()),
            "{x} 已由 ETH 占用，请先更换接口或关闭 ETH"
        )
    }
    let mut groups = HashSet::new();
    for (name, pad) in pins.as_object().into_iter().flatten() {
        let x = txt(&pad["signal"]);
        if !x.starts_with("ETH_") {
            continue;
        }
        ensure!(
            x == "ETH_PPS_OUT" || before[name]["signal"] == x || needed.iter().any(|k| k == x),
            "{x} 与当前以太网接口不匹配"
        );
        if f1 && let Some(pair) = eth_group(x) {
            groups.insert(pair.iter().position(|v| v == name));
        }
    }
    ensure!(
        groups.len() <= 1,
        "F1 接收引脚必须成组重映射，请在 ETH 参数页切换"
    );
    let key = txt(&p["phyResetPin"]);
    if p["phyReset"] == true && key != "none" && before[key]["label"] == "ETH_PHY_RESET" {
        let pad = &pins[key];
        ensure!(
            pad["signal"] == "GPIO_Output"
                && pad["label"] == "ETH_PHY_RESET"
                && pad["init"] == "high",
            "{key} 已用于 PHY 复位，请先在 ETH 参数页解除绑定"
        )
    }
    Ok(())
}
pub(crate) fn check(s: &V) -> Result<()> {
    let file = &s["project"];
    let before = &s["before"];
    let pins = &file["pins"];
    let ports = &file["peripherals"];
    let chip = txt(&file["device"]["id"]);
    let f1 = chip.contains("STM32F1");
    let old = signals(before);
    let now = signals(pins);
    if s["ethOnly"] == true {
        return validate_eth(file, before, &old, &now, f1);
    }
    resource_owner::usb(file)?;
    for (id, cfg) in ports.as_object().into_iter().flatten() {
        if !active(cfg) {
            continue;
        }
        let p = &cfg["params"];
        let suffix = match id.as_str() {
            "USB" => vec!["DM".into(), "DP".into()],
            "USB_OTG_FS" | "USB_OTG_HS" => otg(id, p, before, f1, chip.contains("STM32F4")),
            "CAN" | "CAN1" | "CAN2" | "CAN3" => vec!["RX".into(), "TX".into()],
            _ if ["UART", "USART", "SPI", "I2S", "I2C"]
                .iter()
                .any(|prefix| numbered(id, prefix)) =>
            {
                bus(id, p, txt(&cfg["mode"]))
                    .into_iter()
                    .map(str::to_owned)
                    .collect()
            }
            _ => continue,
        };
        let owner = if txt(&p["spiMode"]).starts_with("i2s") {
            id.replacen("SPI", "I2S", 1)
        } else {
            id.clone()
        };
        let need = suffix
            .iter()
            .map(|role| format!("{owner}_{role}"))
            .collect::<Vec<_>>();
        for x in &need {
            ensure!(
                !old.contains(x.as_str()) || now.contains(x.as_str()),
                "引脚冲突：{x} 正在使用，请先修改 {id} 模式或关闭外设。"
            )
        }
        if id.starts_with("USB") {
            let ctrl = if id == "USB" {
                txt(&p["disconnectPin"])
            } else if matches!(txt(&p["usbRole"]), "host" | "otg") {
                txt(&p["vbusPin"])
            } else {
                ""
            };
            ensure!(
                ctrl.is_empty()
                    || before[ctrl]["signal"] != "GPIO_Output"
                    || pins[ctrl]["signal"] == "GPIO_Output",
                "{ctrl} 正由 {id} 使用，请先解除控制引脚绑定"
            )
        }
        let mut assigned = vec![];
        for (name, pad) in pins.as_object().into_iter().flatten() {
            let x = txt(&pad["signal"]);
            if !owns(&owner, x) {
                continue;
            }
            ensure!(
                old.contains(x) || need.iter().any(|v| v == x),
                "当前 {id} 模式未启用 {x}，请先修改外设参数。"
            );
            assigned.push(name.as_str());
        }
        let groups = bus_groups(&owner);
        ensure!(
            !f1 || groups.is_empty()
                || groups.iter().any(|g| assigned
                    .iter()
                    .all(|name| g.split_whitespace().any(|x| x == *name))),
            "引脚冲突：{id} 必须使用同一组 AFIO 重映射。"
        );
    }
    let mut needed = vec![];
    if active(&ports["DCMI"]) {
        let (_, sync, n) = camera_mode(&ports["DCMI"]["params"])?;
        needed.push("DCMI_PIXCLK".to_string());
        if sync == "external" {
            needed.extend(["DCMI_HSYNC".to_owned(), "DCMI_VSYNC".to_owned()])
        }
        needed.extend((0..n).map(|i| format!("DCMI_D{i}")));
    }
    if ports.is_object() {
        for prefix in ["FSMC", "FMC"] {
            needed.extend(memory_signals(ports, prefix, false)?)
        }
    }
    for x in needed {
        ensure!(
            !old.contains(x.as_str()) || now.contains(x.as_str()),
            "引脚冲突：{x} 已被启用的外设占用，请先修改外设模式或关闭对应的存储区。"
        )
    }
    validate_eth(file, before, &old, &now, f1)?;
    if active(&ports["SDIO"]) {
        let cfg = &ports["SDIO"];
        let (_, n) = sdio_mode(txt(&cfg["mode"]), &cfg["params"]);
        let required = |x: &str| {
            matches!(x, "SDIO_CK" | "SDIO_CMD")
                || x.strip_prefix("SDIO_D")
                    .and_then(|num| num.parse::<usize>().ok())
                    .is_some_and(|v| v < n)
        };
        for x in old.difference(&now) {
            ensure!(
                !required(x),
                "{x} 正由 SDIO 使用，请先更改总线宽度或关闭 SDIO"
            )
        }
        for x in now.difference(&old) {
            ensure!(
                !x.starts_with("SDIO_") || required(x),
                "当前 SDIO 模式不使用 {x}，请先在参数页切换模式"
            )
        }
    }
    if let Some(cfg) = ports.get("TSC").or_else(|| ports.get("TOUCHSENSING"))
        && cfg["mode"] == "Enabled"
    {
        let prior = touch(&old, &cfg["params"]);
        let next = touch(&now, &cfg["params"]);
        if prior != next {
            ensure!(
                !next.is_empty(),
                "请在 Touch Channels 中至少配置一组采样电容和触摸电极"
            );
            for (n, (sample, pads)) in &next {
                ensure!(
                    pads.len() > 1 && pads.contains(sample),
                    "TSC G{n} 需要一个采样电容和至少一个触摸电极，请在 Touch Channels 中调整"
                )
            }
            for (n, (sample, _)) in prior {
                ensure!(
                    next.get(&n).is_some_and(|(x, _)| x == &sample),
                    "请在 Touch Channels 中更换或移除 TSC G{n} 的采样电容"
                )
            }
        }
    }
    for (id, cfg) in ports.as_object().into_iter().flatten() {
        if cfg["mode"] != "Enabled" {
            continue;
        }
        let sigs = match id.as_str() {
            "COMP1" | "COMP2" => vec![format!("{id}_INP"), format!("{id}_INM")],
            "IRTIM" => vec!["IR_OUT".into()],
            "HDMI_CEC" | "CEC" => vec!["CEC".into()],
            _ => continue,
        };
        for x in sigs {
            let next = assigned(pins, &x);
            if next == assigned(before, &x) {
                continue;
            }
            if x.ends_with("_INM") {
                ensure!(
                    next == Some(if id == "COMP1" { "PA0" } else { "PA2" })
                        && matches!(txt(&cfg["params"]["inverting"]), "" | "io"),
                    "请先在 {id} 的 Inverting Input 中更换 {x} 输入源"
                )
            } else if next.is_none() {
                bail!("{x} 正由 {id} 使用，请先更换引脚或关闭该外设")
            }
        }
    }
    Ok(())
}
