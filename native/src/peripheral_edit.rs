//! Derive dependent settings on a private project copy. Publish only after all checks pass.
use crate::{activation, arr, catalog, dma_plan, linkage, txt};
use anyhow::{Context, Result, ensure};
use serde_json::{Value as V, json};

fn num(v: &V, default: u64) -> u64 {
    v.as_u64()
        .or_else(|| v.as_str()?.parse().ok())
        .or_else(|| v.as_f64().map(|x| x as u64))
        .unwrap_or(default)
}
fn irq<'a>(cfg: &'a V, id: &str) -> Option<&'a V> {
    arr(&cfg["irqs"]).iter().find(|x| x["irq"] == id)
}
fn rtc(cfg: &mut V, chip: &str, max: (u32, u32)) {
    let f1 = chip.contains("STM32F1");
    let f0 = chip.contains("STM32F0");
    let mut events = vec![(
        "alarmA",
        if f1 { "ALR" } else { "ALRA" },
        if f1 {
            "RTCAlarm_IRQn"
        } else {
            "RTC_Alarm_IRQn"
        },
        "alarm",
    )];
    if !f0 && !f1 {
        events.push(("alarmB", "ALRB", "RTC_Alarm_IRQn", "alarm"))
    }
    if !f1 && (!f0 || crate::vector_model::f0_wakeup(chip)) {
        events.push(("wakeup", "WUT", "RTC_WKUP_IRQn", "wakeup"))
    }
    if f1 {
        events.extend([
            ("second", "SEC", "RTC_IRQn", "global"),
            ("overflow", "OW", "RTC_IRQn", "global"),
        ])
    } else {
        events.push(("timestamp", "TS", "TAMP_STAMP_IRQn", "timestamp"))
    }
    if f0 {
        for e in &mut events {
            e.2 = "RTC_IRQn";
            e.3 = "alarm"
        }
    }
    let mut rows: Vec<V> = vec![];
    let mut p = cfg["params"].clone();
    for &(key, source, id, group) in &events {
        let saved = arr(&cfg["irqs"])
            .iter()
            .find(|x| x["source"] == format!("RTC_IT_{source}"));
        let old = saved
            .or_else(|| {
                arr(&cfg["irqs"])
                    .iter()
                    .find(|x| x["irq"] == id && txt(&x["source"]).is_empty())
            })
            .unwrap_or(&V::Null);
        let pre = num(&p[format!("{group}Preempt")], num(&old["preempt"], 0)).min(max.0.into());
        let sub = num(&p[format!("{group}Sub")], num(&old["sub"], 0)).min(max.1.into());
        let idx = rows.iter().position(|x| x["irq"] == id).unwrap_or_else(|| {
            rows.push(json!({"irq":id,"name":id,"enabled":false,"preempt":pre,"sub":sub}));
            rows.len() - 1
        });
        let r = &mut rows[idx];
        let explicit = events.iter().any(|(other, _, v, _)| {
            *v == id && !cfg["params"][format!("{other}Interrupt")].is_null()
        });
        let active = p[format!("{key}Enable")]
            .as_bool()
            .unwrap_or(group == "global" || saved.is_some());
        let enabled = p[format!("{key}Interrupt")]
            .as_bool()
            .or_else(|| saved?["enabled"].as_bool())
            .unwrap_or(!explicit && old["enabled"] == true && r["enabled"] != true);
        if active && enabled {
            if r["enabled"] != true {
                r["preempt"] = json!(pre);
                r["sub"] = json!(sub)
            }
            r["enabled"] = json!(true);
            p[format!("{key}Interrupt")] = json!(true);
            if group != "global" {
                p[format!("{key}Enable")] = json!(true)
            }
        }
    }
    cfg["params"] = p;
    cfg["irqs"] = json!(rows);
    cfg.as_object_mut().unwrap().remove("nvic");
}
fn configure(file: &mut V, e: &V, shared: &V) -> Result<()> {
    let chip = txt(&file["device"]["id"]).to_owned();
    let id = txt(&e["instance"]);
    let max = crate::interrupts::limits(
        &json!({"project":{"family":if chip.contains("STM32F0"){"STM32F0"}else{""}},"nvic":file["nvic"]}),
    );
    let ports = &file["peripherals"];
    let cfg = &ports[id];
    let p = &cfg["params"];
    let mut next = cfg.clone();
    match id {
        "DCMI" => {
            let (mode, sync, width) = activation::camera_mode(p)?;
            let params = &mut next["params"];
            params["dcmiMode"] = json!(mode);
            params["syncMode"] = json!(sync);
            params["dataWidth"] = json!(width.to_string());
            if sync == "embedded" {
                params["jpeg"] = json!(false)
            }
        }
        "SDIO" => {
            let (mode, width) = activation::sdio_mode(txt(&cfg["mode"]), p);
            next["mode"] = json!(mode);
            let params = &mut next["params"];
            params["busWidth"] = json!(width.to_string());
            params["clockEdge"] = json!(if p["clockEdge"] == "falling" {
                "falling"
            } else {
                "rising"
            });
            params["clockDiv"] = json!(num(&p["clockDiv"], 0).min(255));
            for key in ["clockBypass", "clockPowerSave", "flowControl"] {
                params[key] = json!(p[key] == true)
            }
            if irq(cfg, "SDIO_IRQn").is_none() {
                let mut rows = arr(&cfg["irqs"]).to_vec();
                rows.insert(0,json!({"irq":"SDIO_IRQn","name":"SDIO global interrupt","enabled":false,"preempt":0,"sub":0}));
                next["irqs"] = json!(rows)
            }
        }
        "RTC" => rtc(&mut next, &chip, max),
        "WWDG" => {
            let old = irq(cfg, "WWDG_IRQn").unwrap_or(&cfg["nvic"]);
            next["irqs"] = json!([{"name":"Window watchdog interrupt","irq":"WWDG_IRQn","enabled":cfg["mode"]=="Enabled"&&p["ewi"].as_bool().unwrap_or(old["enabled"]==true),
 "preempt":num(&p["ewiPreempt"],num(&old["preempt"],0)).min(max.0.into()),"sub":num(&p["ewiSub"],num(&old["sub"],0)).min(max.1.into())}]);
        }
        "TSC" | "TOUCHSENSING" => {
            let old = arr(&cfg["irqs"])
                .iter()
                .find(|q| matches!(txt(&q["irq"]), "TSC_IRQn" | "TS_IRQn"))
                .unwrap_or(&V::Null);
            for k in ["tscRoute", "tscValue"] {
                next["params"].as_object_mut().unwrap().remove(k);
            }
            next["irqs"] = json!([{"irq":"TSC_IRQn","name":"Touch sensing controller interrupt","enabled":p["interrupt"].as_bool().unwrap_or(old["enabled"]==true),"preempt":num(&old["preempt"],1).min(3),"sub":0}])
        }
        "COMP1" | "COMP2" | "CEC" | "HDMI_CEC" | "IRTIM" => {
            next["params"].as_object_mut().unwrap().remove("routePin");
            if id.starts_with("COMP") && txt(&p["inverting"]).is_empty() {
                let external = file["pins"]
                    .as_object()
                    .into_iter()
                    .flat_map(|m| m.values())
                    .any(|x| x["signal"] == format!("{id}_INM"));
                next["params"]["inverting"] = json!(if external { "io" } else { "1_4vref" })
            }
            let profile = catalog::profile(&chip)?;
            if id != "IRTIM"
                && cfg["mode"] == "Enabled"
                && let Some((name, desc)) =
                    profile.vectors.as_object().unwrap().iter().find(|(_, v)| {
                        arr(&v[1])
                            .iter()
                            .any(|owner| owner == id || id == "HDMI_CEC" && owner == "CEC")
                    })
            {
                let old = irq(cfg, name).unwrap_or(&V::Null);
                let peer = ports
                    .as_object()
                    .unwrap()
                    .iter()
                    .filter(|(k, c)| *k != id && !matches!(txt(&c["mode"]), "" | "Disabled"))
                    .flat_map(|(_, c)| arr(&c["irqs"]))
                    .find(|r| r["irq"] == *name && r["enabled"] == true)
                    .unwrap_or(old);
                next["irqs"] = json!([{"irq":name,"name":desc[0],"enabled":p["interrupt"].as_bool().unwrap_or(old["enabled"]==true),"preempt":num(&peer["preempt"],0).min(max.0.into()),"sub":num(&peer["sub"],0).min(max.1.into())}]);
            }
        }
        "DAC" | "DAC1" => {
            let mut rows = arr(&cfg["irqs"]).to_vec();
            let key = "TIM6_DAC_IRQn";
            if e["routeDacChannels"] == true {
                if (e["params"]["out1Underrun"] == true || e["params"]["out2Underrun"] == true)
                    && let Some(entry) = arr(shared).iter().find(|r| r["irq"] == key)
                {
                    rows.retain(|r| r["irq"] != key);
                    let mut r = entry.clone();
                    r["enabled"] = json!(true);
                    rows.push(r);
                    next["irqs"] = json!(rows);
                }
            } else if id == "DAC" {
                rows.retain(|r| r["irq"] != "DAC_IRQn");
                if !rows.iter().any(|r| r["irq"] == key) {
                    rows.push(json!({"name":"TIM6 global interrupt, DAC1 and DAC2 underrun error interrupts","irq":key,"enabled":false,"preempt":0,"sub":0}))
                }
                if p["externalTrigger"] == true {
                    if !rows.iter().any(|r| r["irq"] == "EXTI9_5_IRQn") {
                        rows.push(json!({"name":"EXTI Line 9-5 interrupt","irq":"EXTI9_5_IRQn","enabled":p["extiInterrupt"]==true,"preempt":num(&p["extiPreempt"],0),"sub":num(&p["extiSub"],0)}))
                    }
                } else {
                    rows.retain(|r| r["irq"] != "EXTI9_5_IRQn")
                }
                next["irqs"] = json!(rows)
            }
        }
        _ => (),
    }
    file["peripherals"][id] = next;
    Ok(())
}
fn external(file: &V) -> bool {
    let ports = &file["peripherals"];
    let o = &file["clocks"]["overrides"];
    let sai = if ports["SAI1"]["params"]["block"] == "B" {
        "saiB"
    } else {
        "saiA"
    };
    (audio(ports) && o["i2sSource"] == "external")
        || (!txt(&ports["SAI1"]["mode"]).is_empty() && o[sai] == "external")
}
fn audio(ports: &V) -> bool {
    ["I2S2", "I2S3"]
        .iter()
        .any(|id| !txt(&ports[*id]["mode"]).is_empty())
}
fn adc(file: &mut V, before: &V, e: &V) {
    let id = txt(&e["instance"]);
    let chip = txt(&before["device"]["id"]);
    let f1 = chip.contains("STM32F1");
    let changes = &e["params"];
    if f1
        && let Some(div) = txt(&changes["clockPrescaler"])
            .get(3..)
            .and_then(|v| v.parse::<u32>().ok())
            .filter(|v| matches!(v, 2 | 4 | 6 | 8))
    {
        file["clocks"]["overrides"]["adcDiv"] = json!(div)
    }
    if !(f1 && id != "ADC3" || chip.contains("STM32F4")) {
        return;
    }
    for (key, cfg) in file["peripherals"].as_object_mut().unwrap() {
        if !matches!(key.as_str(), "ADC1" | "ADC2" | "ADC3")
            || cfg["mode"] != "Enabled"
            || f1 && key == "ADC3"
        {
            continue;
        }
        for k in [
            "clockPrescaler",
            "commonMode",
            "dmaAccessMode",
            "twoSamplingDelay",
        ] {
            if (!f1 || k == "commonMode")
                && let Some(v) = changes.get(k)
            {
                cfg["params"][k] = v.clone()
            }
        }
        if key == "ADC1" {
            let width = dma_plan::packed(&cfg["params"]);
            if (width.is_some()
                || dma_plan::packed(&before["peripherals"]["ADC1"]["params"]).is_some())
                && let Some(dma) = cfg.get_mut("dma").and_then(V::as_array_mut)
            {
                for row in dma {
                    for k in ["memDataWidth", "periphDataWidth"] {
                        row[k] = json!(width.unwrap_or("halfword"))
                    }
                    row["direction"] = json!("p2m");
                    row["periphInc"] = json!(false)
                }
            }
        }
    }
}
fn dma(file: &mut V, before: &V, e: &V) -> Result<()> {
    let id = txt(&e["instance"]);
    let prev = &before["peripherals"][id];
    let p = &file["peripherals"][id]["params"];
    let serial = id.starts_with("USART") || id.starts_with("UART");
    if serial && e["resetSerial"] == true {
        let cfg = &mut file["peripherals"][id];
        cfg["params"] = e.get("params").cloned().unwrap_or(json!({}));
        cfg["nvic"] = json!({"enabled":false,"preempt":0,"sub":0});
        for k in ["irqs", "dma", "constants"] {
            cfg[k] = json!([])
        }
        return Ok(());
    }
    let Some(rows) = prev["dma"].as_array() else {
        return Ok(());
    };
    if rows.is_empty() && id != "SAI1" {
        return Ok(());
    }
    let mut rows = rows.clone();
    if serial {
        let suffix = match txt(&p["dataDirection"]) {
            "rx" => "_RX",
            "tx" => "_TX",
            _ => return Ok(()),
        };
        rows.retain(|r| txt(&r["request"]).ends_with(suffix))
    } else if id.starts_with("TIM") {
        rows.retain_mut(|row| {
            let name = dma_plan::request(txt(&row["request"]), &prev["params"]);
            if let Some((_, ch)) = name.split_once("_CH")
                && matches!(ch, "1" | "2" | "3" | "4")
            {
                let mode = txt(&p[format!("ch{ch}Mode")]);
                if matches!(mode, "" | "disable" | "disabled") {
                    return false;
                }
                row["direction"] = json!(if matches!(mode, "input" | "pwmi") {
                    "p2m"
                } else {
                    "m2p"
                });
            }
            row["request"] = json!(name);
            true
        })
    } else if id == "SAI1" {
        let block = p["block"].as_str().unwrap_or("A");
        rows.retain(|r| {
            matches!(
                (block, txt(&r["request"])),
                ("A" | "AB", "SAI1_A") | ("B" | "AB", "SAI1_B")
            )
        });
        for row in &mut rows {
            let rx = if block == "AB" && row["request"] == "SAI1_B" {
                p["directionB"].as_str().unwrap_or("rx") == "rx"
            } else {
                p["direction"] == "rx"
            };
            row["direction"] = json!(if rx { "p2m" } else { "m2p" });
        }
        file["peripherals"][id]["params"]["useDma"] = json!(!rows.is_empty())
    } else if id.starts_with("SPI") || id.starts_with("I2S") {
        let (suffix, width) = dma_plan::bus_dma(id, p);
        let old = dma_plan::bus_dma(id, &prev["params"]).1;
        rows.retain(|r| txt(&r["request"]).ends_with(suffix));
        if old != width {
            for r in &mut rows {
                r["periphDataWidth"] = json!(width);
                if r["memDataWidth"] == old {
                    r["memDataWidth"] = json!(width)
                }
            }
        }
    } else {
        return Ok(());
    }
    let mut vectors = catalog::dma_vectors(
        &json!({"device":file["device"]["id"],"peripherals":file["peripherals"],"requests":[{"instance":id,"dma":rows}]}),
    )?;
    let cfg = &mut file["peripherals"][id];
    cfg["irqs"] = vectors[id].take();
    cfg["dma"] = V::Array(rows);
    Ok(())
}
pub fn apply(s: &V) -> Result<V> {
    let before = &s["project"];
    let e = &s["change"];
    let id = txt(&e["instance"]);
    let mut plan = activation::plan(s)?;
    let mut file = before.clone();
    file["pins"] = plan["pins"].take();
    file["peripherals"] = plan["peripherals"].take();
    if plan["memory"] != true {
        file = linkage::peripheral(&json!({"project":file,"payload":e}))?;
        if !matches!(txt(&e["mode"]), "" | "Disabled") {
            configure(&mut file, e, &s["shared"])?;
            if e["routeAdcChannels"] == true && id.starts_with("ADC") {
                adc(&mut file, before, e)
            }
            dma(&mut file, before, e)?;
        }
    }
    if txt(&file["device"]["id"]).contains("STM32F4") {
        if !audio(&file["peripherals"])
            && let Some(o) = file
                .pointer_mut("/clocks/overrides")
                .and_then(V::as_object_mut)
        {
            o.remove("i2sSource");
        }
        if matches!(id, "I2S2" | "I2S3" | "SAI1") {
            audio_pin(&mut file, before)?;
        }
    }
    Ok(file)
}

fn audio_pin(file: &mut V, before: &V) -> Result<()> {
    if external(file) {
        let pc9 = &file["pins"]["PC9"];
        ensure!(
            pc9.is_null() || pc9["signal"] == "I2S_CKIN",
            "PC9 已分配给 {}",
            txt(&pc9["signal"])
        );
        file["pins"]["PC9"]["signal"] = json!("I2S_CKIN");
    } else if file["pins"]["PC9"]["signal"] == "I2S_CKIN" && external(before) {
        file["pins"]
            .as_object_mut()
            .context("无效的引脚表")?
            .remove("PC9");
    }
    Ok(())
}

pub fn edit_clock(p: &V) -> Result<V> {
    let before = &p["project"];
    let mut file = before.clone();
    let id = txt(&before["device"]["id"]);
    let f4 = id.starts_with("st.stm32f4/");
    if p["kind"] == "hse" {
        let freq = p["freqHz"]
            .as_f64()
            .context("Invalid HSE frequency")?
            .round();
        let bypass = before["rcc"]["hse"] == "bypass";
        let (min, max) = if f4 {
            if bypass { (1, 50) } else { (4, 26) }
        } else if id.starts_with("st.stm32f0/") {
            (if bypass { 1 } else { 4 }, 32)
        } else {
            let profile = crate::linkage::profile(&json!({"id":id}))?;
            let limits = &profile["branches"];
            if bypass {
                (
                    1,
                    limits["bypassMax"]
                        .as_u64()
                        .context("Missing bypass limit")?,
                )
            } else {
                (
                    limits["hseMin"].as_u64().context("Missing HSE minimum")?,
                    limits["hseMax"].as_u64().context("Missing HSE maximum")?,
                )
            }
        };
        ensure!(
            (min as f64 * 1e6..=max as f64 * 1e6).contains(&freq),
            "HSE 输入频率必须在 {min}–{max} MHz"
        );
        file["clocks"]["sources"]["HSE"] = json!({"enabled":true,"freq":freq as u64});
    } else {
        ensure!(
            p["kind"] == "overrides" && p.get("overrides").is_some(),
            "Invalid clock edit"
        );
        if p["overrides"].is_null() {
            if let Some(c) = file.get_mut("clocks").and_then(V::as_object_mut) {
                c.remove("overrides");
            }
        } else {
            ensure!(p["overrides"].is_object(), "Invalid clock overrides");
            file["clocks"]["overrides"] = p["overrides"].clone();
        }
        if f4 {
            if file["pins"].is_null() {
                file["pins"] = json!({});
            }
            audio_pin(&mut file, before)?;
        }
    }
    Ok(file)
}

#[cfg(test)]
mod clock_edit_tests {
    use super::*;
    #[test]
    fn clock_edges() -> Result<()> {
        let devices = catalog::load()?;
        let mut count = 0;
        for d in arr(&devices["devices"]) {
            let id = txt(&d["id"]);
            let (low, high, bypass) = if id.contains("STM32F0") {
                (4, 32, 32)
            } else if id.contains("STM32F4") {
                (4, 26, 50)
            } else if id.contains("STM32F105") || id.contains("STM32F107") {
                (3, 25, 50)
            } else if id.contains("STM32F100") {
                (4, 24, 24)
            } else {
                (4, 16, 25)
            };
            for (mode, min, max) in [("crystal", low, high), ("bypass", 1, bypass)] {
                let lo = min * 1000000;
                let hi = max * 1000000;
                for hz in [lo - 1, lo, hi, hi + 1] {
                    let result = edit_clock(
                        &json!({"project":{"device":{"id":id},"rcc":{"hse":mode}},"kind":"hse","freqHz":hz}),
                    );
                    assert_eq!(
                        result.is_ok(),
                        hz >= lo && hz <= hi,
                        "{id} {mode} {hz} {result:?}"
                    );
                }
            }
            count += 1;
        }
        assert_eq!(count, 340);
        Ok(())
    }
    #[test]
    fn pc9_ownership() -> Result<()> {
        for (port, key, block) in [
            ("I2S2", "i2sSource", ""),
            ("I2S3", "i2sSource", ""),
            ("SAI1", "saiA", "A"),
            ("SAI1", "saiB", "B"),
        ] {
            let mut req = json!({"kind":"overrides","project":{"device":{"id":"st.stm32f4/STM32F429ZITx"},"pins":{},"peripherals":{(port):{"mode":"Enabled","params":{"block":block}}}},"overrides":{(key):"external"}});
            let enabled = edit_clock(&req)?;
            assert_eq!(enabled["pins"]["PC9"]["signal"], "I2S_CKIN");
            req["project"]["pins"]["PC9"] = json!({"signal":"GPIO_Output"});
            assert!(edit_clock(&req).is_err());
            req["overrides"] = V::Null;
            assert_eq!(edit_clock(&req)?["pins"], req["project"]["pins"]);
            req["project"] = enabled;
            assert_eq!(edit_clock(&req)?["pins"], json!({}));
        }
        Ok(())
    }
}
