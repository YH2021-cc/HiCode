//! Plan physical pins against the default package layout before checking live ownership.
#[path = "pin_guard.rs"]
pub(crate) mod guard;
#[path = "activation_special.rs"]
mod special;
use crate::{arr, timer_pins, txt};
use anyhow::{Result, bail, ensure};
use serde_json::{Value as V, json};
pub(crate) use special::{camera_mode, sdio_mode};
use std::collections::HashSet;

fn bus_groups(id: &str) -> &'static [&'static str] {
    match id {
        "USART1" => &["PA9 PA10 PA8 PA11 PA12", "PB6 PB7 PA8 PA11 PA12"],
        "USART2" => &["PA2 PA3 PA4 PA0 PA1", "PD5 PD6 PD7 PD3 PD4"],
        "USART3" => &[
            "PB10 PB11 PB12 PB13 PB14",
            "PC10 PC11 PC12 PB13 PB14",
            "PD8 PD9 PD10 PD11 PD12",
        ],
        "CAN" | "CAN1" => &["PA11 PA12", "PB8 PB9", "PD0 PD1"],
        "CAN2" => &["PB12 PB13", "PB5 PB6"],
        "I2C1" => &["PB6 PB7 PB5", "PB8 PB9 PB5"],
        "SPI1" => &["PA4 PA5 PA6 PA7", "PA15 PB3 PB4 PB5"],
        "SPI3" | "I2S3" => &["PA15 PB3 PB4 PB5 PC7", "PA4 PC10 PC11 PC12 PC7"],
        _ => &[],
    }
}
fn preferred(signal: &str) -> &'static str {
    match signal {
        "DCMI_PIXCLK" => "PA6",
        "DCMI_HSYNC" => "PA4",
        "DCMI_VSYNC" => "PB7",
        s => s
            .strip_prefix("DCMI_D")
            .and_then(|n| n.parse::<usize>().ok())
            .and_then(|i| {
                [
                    "PC6", "PC7", "PC8", "PC9", "PE4", "PB6", "PE5", "PE6", "PC10", "PC12", "PB5",
                    "PD2", "PF11", "PG15",
                ]
                .get(i)
                .copied()
            })
            .unwrap_or(""),
    }
}
fn candidate(pad: &V, sig: &str) -> bool {
    arr(&pad["candidates"]).iter().any(|x| x == sig)
}
// A later signal may need an earlier signal's pad. Only displace a planned
// assignment; never displace a board connection.
fn place(
    idx: usize,
    domains: &[Vec<usize>],
    by_pad: &mut [Option<usize>],
    order: &mut Vec<usize>,
    visited: &mut [bool],
) -> bool {
    for occupied in [false, true] {
        for &pad in &domains[idx] {
            if visited[pad] || by_pad[pad].is_some() != occupied {
                continue;
            }
            visited[pad] = true;
            if let Some(prev) = by_pad[pad] {
                if !place(prev, domains, by_pad, order, visited) {
                    continue;
                }
            } else {
                order.push(pad)
            }
            by_pad[pad] = Some(idx);
            return true;
        }
    }
    false
}
fn route(s: &V, id: &str, needed: &[String], pins: &mut V) -> Result<()> {
    if needed.is_empty() {
        return Ok(());
    }
    let pads = arr(&s["pads"]);
    let f1 = s["family"] == "STM32F1";
    let name = |i: usize| txt(&pads[i]["name"]);
    let assigned = |sig: &str| (0..pads.len()).find(|&i| pins[name(i)]["signal"] == sig);
    let prefix = format!("引脚冲突：{id} 未启用。");
    let mut layouts = bus_groups(id);
    let timer = s["change"]["routeTimerChannels"] == true;
    if timer {
        layouts = timer_pins::groups(id)
    }
    let fits = |layout: &str, sig: &str, i: usize| {
        if timer {
            let key = sig
                .strip_prefix(id)
                .and_then(|v| v.strip_prefix('_'))
                .unwrap_or("");
            timer_pins::slot(id, key)
                .is_none_or(|slot| layout.split_whitespace().nth(slot) == Some(name(i)))
        } else {
            layout.split_whitespace().any(|x| x == name(i))
        }
    };
    let layout = if f1 && !layouts.is_empty() {
        let layout = layouts.iter().find(|layout| {
            needed.iter().all(|sig| {
                if let Some(i) = assigned(sig) {
                    fits(layout, sig, i)
                } else {
                    pads.iter()
                        .enumerate()
                        .any(|(i, p)| fits(layout, sig, i) && candidate(p, sig))
                }
            })
        });
        if layout.is_none() {
            if timer {
                bail!("引脚冲突：{id} 无法使用同一组 AFIO 重映射，请先调整已有引脚。")
            }
            bail!("{prefix}所选信号不属于同一组 AFIO 映射，请检查时钟、数据与片选引脚。")
        }
        layout.copied()
    } else {
        None
    };
    let wanted = needed
        .iter()
        .filter(|sig| assigned(sig).is_none())
        .collect::<Vec<_>>();
    let free = |i: usize| {
        !needed
            .iter()
            .any(|sig| pins[name(i)]["signal"] == sig.as_str())
    };
    let domains = wanted
        .iter()
        .map(|sig| {
            let mut options = (0..pads.len())
                .filter(|&i| {
                    free(i) && candidate(&pads[i], sig) && layout.is_none_or(|l| fits(l, sig, i))
                })
                .collect::<Vec<_>>();
            options.sort_by_key(|&i| name(i) != preferred(sig));
            options
        })
        .collect::<Vec<_>>();
    let mut by_pad = vec![None; pads.len()];
    let mut order = vec![];
    for idx in 0..wanted.len() {
        place(
            idx,
            &domains,
            &mut by_pad,
            &mut order,
            &mut vec![false; pads.len()],
        );
    }
    let mut conflicts = vec![];
    for &i in &order {
        let pin = name(i);
        let sig = wanted[by_pad[i].unwrap()];
        if let Some(owner) = ["signal", "extiMode", "label"]
            .iter()
            .map(|k| txt(&pins[pin][*k]))
            .find(|v| !v.is_empty())
        {
            conflicts.push(format!("{sig}：{pin} 已被 {owner} 占用"))
        }
    }
    if conflicts.is_empty() {
        for (idx, sig) in wanted.iter().enumerate() {
            if by_pad.contains(&Some(idx)) {
                continue;
            }
            let options = pads
                .iter()
                .enumerate()
                .filter(|(_, p)| candidate(p, sig))
                .map(|(i, _)| {
                    let pin = name(i);
                    let owner = ["signal", "label", "extiMode"]
                        .iter()
                        .map(|k| txt(&pins[pin][*k]))
                        .find(|x| !x.is_empty())
                        .unwrap_or("其他功能");
                    format!("{pin} 已被 {owner} 占用")
                })
                .collect::<Vec<_>>();
            conflicts.push(format!(
                "{sig}：{}",
                if options.is_empty() {
                    "当前封装无可用引脚".into()
                } else {
                    options.join("、")
                }
            ));
        }
    }
    ensure!(
        conflicts.is_empty(),
        "{prefix}{}。请先释放引脚或调整配置。",
        conflicts.join("；")
    );
    for i in order {
        pins[name(i)]["signal"] = json!(wanted[by_pad[i].unwrap()]);
    }
    Ok(())
}
fn numbered(id: &str, prefix: &str) -> bool {
    id.strip_prefix(prefix)
        .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}
fn active(c: &V) -> bool {
    !matches!(txt(&c["mode"]), "" | "Disabled")
}
fn channels(p: &V) -> Vec<String> {
    let mut roles = vec![];
    let mut add = |x: &str| {
        if !roles.iter().any(|v| v == x) {
            roles.push(x.to_owned())
        }
    };
    let trigger = txt(&p["triggerSource"]);
    if !matches!(txt(&p["encoderMode"]), "" | "disable") {
        add("CH1");
        add("CH2")
    }
    if p["clockSource"] == "etr" || trigger == "etrf" {
        add("ETR")
    }
    if matches!(trigger, "ti1fp1" | "ti1f_ed") {
        add("CH1")
    }
    if trigger == "ti2fp2" {
        add("CH2")
    }
    if p["breakEnable"] == true {
        add("BKIN")
    }
    for n in 1..=4 {
        let mode = txt(&p[format!("ch{n}Mode")]);
        if matches!(mode, "" | "disable") {
            continue;
        }
        if mode == "input" {
            let sel = txt(&p[format!("ch{n}InputSelection")]);
            if sel == "trc" {
                continue;
            }
            let target = if sel == "indirect" {
                if n % 2 == 1 { n + 1 } else { n - 1 }
            } else {
                n
            };
            add(&format!("CH{target}"))
        } else {
            add(&format!("CH{n}"));
            if mode != "pwmi" && p[format!("ch{n}Complementary")] == true {
                add(&format!("CH{n}N"))
            }
        }
    }
    roles
}
fn bus(id: &str, p: &V, mode: &str) -> Vec<&'static str> {
    let mut out = vec![];
    if numbered(id, "UART") || numbered(id, "USART") {
        if mode.contains("Single Wire") || mode == "SmartCard" || p["dataDirection"] == "tx" {
            out.push("TX")
        } else if p["dataDirection"] == "rx" {
            out.push("RX")
        } else {
            out.extend(["TX", "RX"])
        }
        if matches!(mode, "Synchronous" | "SmartCard") {
            out.push("CK")
        }
        match txt(&p["flowControl"]) {
            "rtscts" | "rts_cts" | "cts_rts" => out.extend(["RTS", "CTS"]),
            "rts" => out.push("RTS"),
            "cts" => out.push("CTS"),
            _ => (),
        }
    } else if numbered(id, "I2C") {
        out.extend(["SCL", "SDA"]);
        if matches!(txt(&p["mode"]), "smbus-alert" | "smbus-host") {
            out.push("SMBA")
        }
    } else if numbered(id, "I2S") || txt(&p["spiMode"]).starts_with("i2s") {
        out.extend(["CK", "WS", "SD"]);
        let m = txt(&p["i2sMode"]);
        let mclk = if id.starts_with("I2S") {
            p["mclk"] == true && !m.ends_with("-slave") && !m.starts_with("slave-")
        } else {
            p["i2sMclk"] == true
        };
        if mclk {
            out.push("MCK")
        }
    } else if numbered(id, "SPI") {
        let m = txt(&p["spiMode"]);
        let slave = if m.is_empty() {
            p["mode"] == "slave"
        } else {
            m.ends_with("-slave")
        };
        out.push("SCK");
        if m.starts_with("half-")
            || m.starts_with("rx-")
            || m.starts_with("tx-")
            || m.is_empty() && matches!(txt(&p["direction"]), "rx" | "tx")
        {
            out.push(if m.starts_with("rx-") != slave {
                "MISO"
            } else {
                "MOSI"
            })
        } else {
            out.extend(["MISO", "MOSI"])
        }
        if matches!(txt(&p["nss"]), "hard" | "hardware") {
            out.push("NSS")
        }
    }
    out
}
pub fn plan(s: &V) -> Result<V> {
    let e = &s["change"];
    let id = txt(&e["instance"]);
    let mut plan = s["prepared"].clone();
    ensure!(
        plan["pins"].is_object() && plan["peripherals"].is_object(),
        "无效的外设配置"
    );
    let ports = &s["prepared"]["peripherals"];
    let config = &ports[id];
    let mut p = config["params"].as_object().cloned().unwrap_or_default();
    if let Some(v) = e["params"].as_object() {
        p.extend(v.clone());
    }
    let p = V::Object(p);
    let mut needed = vec![];
    if let Some(signals) = special::memory(s, id, &mut plan, &p)? {
        needed = signals
    } else if !(["USART", "UART", "I2C", "SPI", "I2S", "TIM", "CAN", "ADC"]
        .iter()
        .any(|prefix| numbered(id, prefix))
        || matches!(id, "ADC" | "CAN"))
    {
        needed = special::special(s, id, &mut plan, &p)
            .map_err(|err| anyhow::anyhow!("引脚冲突：{id} 未启用。{err}"))?;
    } else if active(e) {
        let mut prefix = id.to_string();
        let mut clean = None;
        if numbered(id, "TIM") {
            ensure!(s["supported"] == true, "当前芯片不支持 {id}");
            if e["routeTimerChannels"] == true {
                needed = channels(&p).iter().map(|x| format!("{id}_{x}")).collect();
                clean = Some(format!("{id}_"))
            }
        } else if id == "ADC" || numbered(id, "ADC") {
            if e["routeAdcChannels"] == true {
                let count = p["injectedCount"]
                    .as_u64()
                    .or_else(|| txt(&p["injectedCount"]).parse().ok())
                    .unwrap_or(0);
                ensure!(count <= 4, "{id} 注入转换序列最多包含 4 项");
                let mut used = HashSet::new();
                for ch in arr(&p["channels"])
                    .iter()
                    .map(|r| r["channel"].clone())
                    .chain((1..=count).map(|r| {
                        p.get(format!("injectedChannel{r}"))
                            .cloned()
                            .unwrap_or(json!(r - 1))
                    }))
                {
                    let value = ch
                        .as_str()
                        .map(str::to_owned)
                        .unwrap_or_else(|| ch.to_string());
                    if !value.is_empty()
                        && value.bytes().all(|b| b.is_ascii_digit())
                        && used.insert(value.clone())
                    {
                        needed.push(format!("{id}_IN{value}"))
                    }
                }
                clean = Some(format!("{id}_IN"));
            }
        } else if id.starts_with("CAN") {
            if !active(config) {
                ensure!(
                    !(txt(&s["device"]).contains("STM32F103") && active(&ports["USB"])),
                    "引脚冲突：{id} 未启用。USB 和 CAN 共用专用 SRAM，重映射引脚后仍不能同时使用。"
                );
                needed = vec![format!("{id}_RX"), format!("{id}_TX")];
            }
        } else {
            if !active(config) && (numbered(id, "SPI") || numbered(id, "I2S")) {
                let peer = if id.starts_with("SPI") {
                    id.replacen("SPI", "I2S", 1)
                } else {
                    id.replacen("I2S", "SPI", 1)
                };
                ensure!(
                    !active(&ports[&peer]),
                    "引脚冲突：{id} 未启用。{peer} 已使用同一硬件接口，请先停用 {peer}。"
                );
            }
            if id.starts_with("SPI") && txt(&p["spiMode"]).starts_with("i2s") {
                prefix = id.replacen("SPI", "I2S", 1)
            }
            needed = bus(id, &p, txt(&e["mode"]))
                .iter()
                .map(|x| format!("{prefix}_{x}"))
                .collect();
            clean = Some(if id.starts_with("I2C") {
                format!("{id}_SMBA")
            } else {
                format!("{prefix}_")
            });
        }
        if let Some(stem) = clean {
            if let Some(pins) = plan["pins"].as_object_mut() {
                pins.retain(|_, cfg| {
                    let x = txt(&cfg["signal"]);
                    !x.starts_with(&stem) || needed.iter().any(|n| n == x)
                });
            }
        }
    }
    route(s, id, &needed, &mut plan["pins"])?;
    Ok(plan)
}
