//! Hardware resource ownership shared by editing and generation.
use crate::{arr, catalog, txt};
use anyhow::{Context, Result, ensure};
use serde_json::Value as V;
fn timer_vector<'a>(id: &str, irq: &'a str) -> &'a str {
    let xl = id
        .split_once("STM32F101")
        .is_some_and(|(_, part)| matches!(part.as_bytes().get(1), Some(b'F' | b'G')));
    if !xl {
        return irq;
    }
    match irq {
        "TIM9_IRQn" => "TIM1_BRK_TIM9_IRQn",
        "TIM10_IRQn" => "TIM1_UP_TIM10_IRQn",
        "TIM11_IRQn" => "TIM1_TRG_COM_TIM11_IRQn",
        "TIM12_IRQn" => "TIM8_BRK_TIM12_IRQn",
        "TIM13_IRQn" => "TIM8_UP_TIM13_IRQn",
        "TIM14_IRQn" => "TIM8_TRG_COM_TIM14_IRQn",
        _ => irq,
    }
}
pub fn tick(file: &V) -> Result<Option<String>> {
    let fr = &file["middleware"]["freertos"];
    let timer = fr["tickSource"].as_str().unwrap_or("systick");
    if fr["enabled"] != true || timer == "systick" {
        return Ok(None);
    }
    let id = txt(&file["device"]["id"]);
    let vectors = catalog::profile(id)?
        .vectors
        .as_object()
        .context("缺少中断表")?;
    let names: Vec<_> = vectors
        .iter()
        .filter(|(name, desc)| !name.starts_with("DMA") && arr(&desc[1]).iter().any(|x| x == timer))
        .map(|(k, _)| timer_vector(id, k))
        .collect();
    let irq = names
        .iter()
        .copied()
        .find(|name| name.contains("_UP_"))
        .or_else(|| {
            if names.len() == 1 {
                Some(names[0])
            } else {
                None
            }
        })
        .filter(|_| {
            timer
                .strip_prefix("TIM")
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|c| c.is_ascii_digit()))
        })
        .with_context(|| format!("当前芯片没有可用的 FreeRTOS 更新中断：{timer}"))?;
    for (name, cfg) in file["peripherals"].as_object().into_iter().flatten() {
        if matches!(txt(&cfg["mode"]), "" | "Disabled") {
            continue;
        }
        ensure!(
            name != timer
                && !arr(&cfg["irqs"])
                    .iter()
                    .any(|row| row["enabled"] == true && timer_vector(id, txt(&row["irq"])) == irq),
            "时基冲突：FreeRTOS 使用 {timer}（{irq}），请先释放 {name} 或更换时基。"
        );
    }
    Ok(Some(irq.to_owned()))
}
pub fn usb(file: &V) -> Result<()> {
    if !matches!(txt(&file["peripherals"]["USB"]["mode"]), "" | "Disabled")
        && txt(&file["device"]["id"]).contains("STM32F0")
        && matches!(txt(&file["device"]["package"]), "TSSOP20" | "UFQFPN28")
    {
        for pin in ["PA9", "PA10"] {
            let signal = txt(&file["pins"][pin]["signal"]);
            ensure!(
                signal.is_empty(),
                "引脚冲突：USB 与 {pin} 共用封装引脚，不能同时使用 {signal}。"
            )
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn timer_ownership() -> Result<()> {
        let devices = catalog::load()?;
        let mut count = 0;
        for d in arr(&devices["devices"]) {
            let id = txt(&d["id"]);
            let vectors = catalog::profile(id)?.vectors.as_object().unwrap();
            let mut timers = std::collections::BTreeSet::new();
            for desc in vectors.values() {
                for v in arr(&desc[1]) {
                    if txt(v).starts_with("TIM") {
                        timers.insert(txt(v));
                    }
                }
            }
            for timer in timers {
                let mut file = json!({"device":{"id":id},"middleware":{"freertos":{"enabled":true,"tickSource":timer}}});
                let Ok(Some(irq)) = tick(&file) else { continue };
                file["peripherals"][timer] = json!({"mode":"Enabled"});
                ensure!(tick(&file).is_err(), "{id} {timer} owner");
                file["peripherals"][timer]["mode"] = json!("Disabled");
                file["peripherals"]["peer"] =
                    json!({"mode":"Enabled","irqs":[{"irq":irq,"enabled":true}]});
                ensure!(tick(&file).is_err(), "{id} {timer} shared IRQ");
                file["peripherals"]["peer"]["irqs"][0]["enabled"] = json!(false);
                assert_eq!(tick(&file)?, Some(irq));
                count += 1
            }
        }
        eprintln!("Tick ownership {count} timer cases");
        ensure!(count >= 340, "时基覆盖不足");
        Ok(())
    }
    #[test]
    fn pads() {
        let mut f = json!({"device":{"id":"STM32F042F6Px","package":"TSSOP20"},"peripherals":{"USB":{"mode":"Enabled"}},"pins":{"PA9":{"signal":"USART1_TX"}}});
        assert!(usb(&f).is_err());
        f["device"]["package"] = json!("LQFP48");
        assert!(usb(&f).is_ok());
    }
}
