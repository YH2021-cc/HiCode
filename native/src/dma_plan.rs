//! Validate the entire replacement before publishing any DMA assignments.
use crate::{arr, catalog, txt};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use std::collections::{HashMap, HashSet};
fn address(v: &V, align: u32, symbol: bool) -> Result<V> {
    let text = if v.is_null() {
        String::new()
    } else {
        v.as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| v.to_string())
    };
    let t = text.trim();
    if t.is_empty() {
        return Ok(V::Null);
    }
    if symbol
        && !t.as_bytes()[0].is_ascii_digit()
        && t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Ok(json!(t));
    }
    let val = t.strip_suffix(['U', 'u']).unwrap_or(t);
    let num = if let Some(h) = val.strip_prefix("0x").or_else(|| val.strip_prefix("0X")) {
        u32::from_str_radix(h, 16)
    } else {
        val.parse::<u32>()
    };
    let n = num
        .ok()
        .filter(|n| *n > 0 && n % align == 0 && !val.contains('+'))
        .context("DMA 缓冲区地址无效或未按传输宽度对齐")?;
    Ok(json!(format!("0x{n:x}")))
}
fn packed(p: &V) -> Option<&'static str> {
    let mode = txt(&p["commonMode"]);
    if matches!(
        mode,
        "reginjec" | "regsim_alter" | "injec_fast" | "injec_slow" | "regsim" | "fast" | "slow"
    ) {
        return Some("word");
    }
    if (mode.starts_with("dual_") || mode.starts_with("triple_"))
        && (mode.contains("_regsim") || mode.contains("_interl"))
    {
        return match txt(&p["dmaAccessMode"]) {
            "mode2" => Some("word"),
            "mode1" | "mode3" => Some("halfword"),
            _ => None,
        };
    }
    None
}
fn active(p: &V, event: &str) -> bool {
    !matches!(
        txt(&p[format!("{}Mode", event.to_lowercase())]),
        "" | "disable" | "disabled"
    )
}
fn request(raw: &str, p: &V) -> String {
    if let Some((id, suffix)) = raw.split_once('_') {
        if id.starts_with("TIM") && suffix.contains('/') {
            let mut parts = suffix.split('/');
            let event = parts
                .clone()
                .find(|e| e.starts_with("CH") && active(p, e))
                .or_else(|| parts.find(|e| !e.starts_with("CH")))
                .unwrap_or(suffix.split('/').next().unwrap());
            return format!("{id}_{event}");
        }
        if id.starts_with("I2S") && matches!(suffix, "TX" | "RX") {
            return raw.replacen("I2S", "SPI", 1);
        }
    }
    raw.into()
}
pub fn plan(s: &V) -> Result<V> {
    let file = &s["project"];
    let chip = txt(&file["device"]["id"]);
    let id = txt(&s["instance"]);
    let profile = catalog::profile(chip)?;
    let key = id.replacen("I2S", "SPI", 1);
    let params = &file["peripherals"][id]["params"];
    let mut used = HashSet::new();
    let mut occupied = HashMap::new();
    for (name, cfg) in file["peripherals"].as_object().into_iter().flatten() {
        if name != id && !matches!(txt(&cfg["mode"]), "" | "Disabled") {
            for row in arr(&cfg["dma"]) {
                occupied.insert(txt(&row["stream"]), txt(&row["request"]).to_owned());
            }
        }
    }
    if id != "MEMTOMEM" {
        for row in arr(&file["dmaMemory"]) {
            occupied.insert(txt(&row["stream"]), txt(&row["request"]).to_owned());
        }
    }
    let mut result = vec![];
    let mut remap = None;
    for raw in s["rows"].as_array().context("DMA 请求列表无效")? {
        let mut r = raw.clone();
        let stream = txt(&raw["stream"]);
        let name = request(txt(&raw["request"]), params);
        ensure!(
            !(name.starts_with("I2S") && name.contains("_EXT_")),
            "{name} 需要 I2S 全双工扩展块，当前 SPL 生成器仅支持主音频块"
        );
        ensure!(
            name == key
                || name.strip_prefix(&key).is_some_and(|x| x.starts_with('_'))
                || (key == "DAC" && matches!(name.as_str(), "DAC1" | "DAC2")),
            "DMA 请求冲突：{name} 不属于 {id}"
        );
        let slot = profile
            .routes
            .get(&name)
            .and_then(|a| a.get(stream))
            .or_else(|| {
                let (owner, event) = name.split_once('_')?;
                profile.routes.iter().find_map(|(group, slots)| {
                    let (prefix, events) = group.split_once('_')?;
                    if owner == prefix && events.split('/').any(|x| x == event) {
                        slots.get(stream)
                    } else {
                        None
                    }
                })
            })
            .with_context(|| format!("DMA 配置冲突：当前型号不支持 {name} → {stream}"))?;
        if let Some(o) = occupied.insert(stream, name.clone()) {
            bail!("DMA 通道冲突：{stream} 已分配给 {o}，请先释放该通道。")
        }
        ensure!(
            used.insert(name.clone()) || id == "MEMTOMEM",
            "DMA 请求冲突：{name}"
        );
        r["channel"] = json!(slot);
        r["request"] = json!(name);
        let f4 = stream.contains(" Stream");
        let double = r["doubleBuffer"] == true;
        if id == "MEMTOMEM" {
            ensure!(
                !double && name == "MEMTOMEM" && (!f4 || stream.starts_with("DMA2 ")),
                "无效的内存复制 DMA 配置"
            );
            r["direction"] = json!("m2m");
            r["mode"] = json!("normal");
            r["doubleBuffer"] = json!(false);
            r["useFifo"] = json!(f4);
            result.push(r);
            continue;
        }
        if ["STM32F071", "STM32F072", "STM32F078"]
            .iter()
            .any(|f| chip.contains(f))
            && matches!(key.as_str(), "SPI2" | "I2C1" | "USART2" | "USART3")
        {
            let high = stream.ends_with(" Channel6") || stream.ends_with(" Channel7");
            if let Some((old, prev)) = remap {
                ensure!(
                    old == high,
                    "DMA 重映射冲突：{key} 收发共用同一个 SYSCFG 开关，{prev} 和 {stream} 不能同时使用。请将收发通道同时选择默认组或重映射组。"
                )
            }
            remap = Some((high, stream));
        }
        ensure!(f4 || !double, "该请求不支持双缓冲");
        let width = packed(params);
        if f4 {
            let align = if matches!(id, "DCMI" | "SDIO") {
                4
            } else {
                match width.unwrap_or(txt(&r["memDataWidth"])) {
                    "word" => 4,
                    "halfword" => 2,
                    _ => 1,
                }
            };
            let symbols = !matches!(id, "SAI1" | "DCMI" | "SDIO");
            for k in ["buffer", "buffer2"] {
                if k == "buffer2" && !double {
                    continue;
                }
                let a = address(&r[k], align, symbols)?;
                if a.is_null() {
                    r.as_object_mut().unwrap().remove(k);
                } else {
                    r[k] = a
                }
            }
            if double {
                ensure!(
                    r["buffer"].is_null() || r["buffer"] != r["buffer2"],
                    "两个缓冲区不能使用相同地址"
                );
                r["mode"] = json!("circular")
            }
        }
        let rx = name.ends_with("_RX");
        let direction = |input| json!(if input { "p2m" } else { "m2p" });
        if id.starts_with("TIM") {
            if let Some((_, ch)) = name.split_once("_CH")
                && matches!(ch, "1" | "2" | "3" | "4")
            {
                ensure!(
                    active(params, &format!("CH{ch}")),
                    "请先启用对应定时器通道：{name}"
                );
                r["direction"] = direction(matches!(
                    txt(&params[format!("ch{ch}Mode")]),
                    "input" | "pwmi"
                ));
            }
        } else if let Some(w) = width
            && matches!(id, "ADC1" | "ADC2" | "ADC3")
            && !chip.contains("STM32F0")
        {
            ensure!(id == "ADC1", "多重 ADC 的公共数据寄存器使用 ADC1 DMA 请求");
            r["direction"] = direction(true);
            r["periphInc"] = json!(false);
            r["periphDataWidth"] = json!(w);
            r["memDataWidth"] = json!(w);
        } else if id == "SAI1" {
            let block = params["block"].as_str().unwrap_or("A");
            ensure!(
                matches!(
                    (block, name.as_str()),
                    ("A" | "AB", "SAI1_A") | ("B" | "AB", "SAI1_B")
                ),
                "请先启用对应 SAI 音频块"
            );
            r["direction"] = direction(if name == "SAI1_B" && block == "AB" {
                params["directionB"].as_str().unwrap_or("rx") == "rx"
            } else {
                params["direction"] == "rx"
            });
            r["periphInc"] = json!(false);
        } else if id == "SDIO" {
            if rx || name.ends_with("_TX") {
                r["direction"] = direction(rx)
            }
            r["periphDataWidth"] = json!("word");
            r["memDataWidth"] = json!("word");
            r["periphInc"] = json!(false);
        } else if id.starts_with("USART") || id.starts_with("UART") {
            let dir = txt(&params["dataDirection"]);
            ensure!(
                !matches!(dir, "rx" | "tx") || name.ends_with(&format!("_{}", dir.to_uppercase())),
                "DMA 请求冲突：当前传输方向不支持 {name}"
            );
            r["direction"] = direction(rx)
        } else if key.starts_with("SPI") {
            let i2s = id.starts_with("I2S");
            let mode = txt(&params["spiMode"]);
            let suffix = if i2s {
                if txt(&params["i2sMode"]).contains("rx") {
                    "_RX"
                } else {
                    "_TX"
                }
            } else if mode.starts_with("rx-")
                || mode.starts_with("half-") && params["oneWireRx"] == true
                || mode.is_empty() && params["direction"] == "rx"
            {
                "_RX"
            } else if mode.starts_with("half-")
                || mode.starts_with("tx-")
                || mode.is_empty() && params["direction"] == "tx"
            {
                "_TX"
            } else {
                ""
            };
            ensure!(
                name.ends_with(suffix),
                "DMA 请求冲突：当前传输方向不支持 {name}"
            );
            r["direction"] = direction(rx);
            for k in ["memDataWidth", "periphDataWidth"] {
                if r[k].is_null() {
                    r[k] = json!(if i2s
                        || params["dataSize"]
                            .as_u64()
                            .or_else(|| txt(&params["dataSize"]).parse().ok())
                            .unwrap_or(8)
                            > 8
                    {
                        "halfword"
                    } else {
                        "byte"
                    })
                }
            }
        }
        result.push(r)
    }
    Ok(V::Array(result))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_slot() -> Result<()> {
        let devices = catalog::load()?;
        assert_eq!(arr(&devices["devices"]).len(), 340);
        let mut count = 0;
        let mut unsupported = 0;
        for d in arr(&devices["devices"]) {
            let chip = txt(&d["id"]);
            let db = catalog::profile(chip)?;
            for (req, slots) in &db.routes {
                let instance = if matches!(req.as_str(), "DAC1" | "DAC2") {
                    "DAC"
                } else {
                    req.split('_').next().unwrap()
                };
                let params = json!({"block":"AB","ch1Mode":"pwm","ch2Mode":"input","ch3Mode":"pwm","ch4Mode":"input"});
                for (stream, channel) in slots {
                    let row = json!({"request":req,"stream":stream});
                    let mut msg = json!({"project":{"device":{"id":chip},"peripherals":{(instance):{"mode":"Enabled","params":params}}},"instance":instance,"rows":[row]});
                    if req.starts_with("I2S") && req.contains("_EXT_") {
                        ensure!(
                            plan(&msg).unwrap_err().to_string().contains("全双工扩展块"),
                            "{chip} {req}"
                        );
                        unsupported += 1;
                        continue;
                    }
                    let result = plan(&msg).with_context(|| format!("{chip} {req} {stream}"))?;
                    let normalized = txt(&result[0]["request"]);
                    let expected = db
                        .routes
                        .get(normalized)
                        .and_then(|m| m.get(stream))
                        .unwrap_or(channel);
                    ensure!(
                        result[0]["channel"] == *expected,
                        "{chip} {req} {stream} channel"
                    );
                    msg["project"]["peripherals"]["occupied"] =
                        json!({"mode":"Enabled","dma":[{"stream":stream,"request":"other"}]});
                    ensure!(plan(&msg).is_err(), "{chip} duplicate {stream}");
                    count += 1;
                }
            }
        }
        eprintln!(
            "DMA {count} slot and conflict checks, {unsupported} unsupported I2S extension cases rejected"
        );
        Ok(())
    }
    #[test]
    fn buffer_validation() {
        assert_eq!(
            address(&json!("0x20000004U"), 4, false).unwrap(),
            "0x20000004"
        );
        assert!(address(&json!("0x20000002"), 4, false).is_err());
        assert!(address(&json!("my_buffer"), 4, true).is_ok());
        assert!(address(&json!("my_buffer"), 4, false).is_err());
    }
}
