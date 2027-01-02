//! Use the same AFIO and channel constraints for the inspector and project edits.
use crate::{arr, txt};
use anyhow::{Context, Result, ensure};
use serde_json::{Value as V, json};
use std::collections::HashSet;
pub(crate) fn groups(id: &str) -> &'static [&'static str] {
    match id {
        "TIM1" => &[
            "PA8 PA9 PA10 PA11 PB13 PB14 PB15 PB12 PA12",
            "PA8 PA9 PA10 PA11 PA7 PB0 PB1 PA6 PA12",
            "PE9 PE11 PE13 PE14 PE8 PE10 PE12 PE15 PE7",
        ],
        "TIM2" => &[
            "PA0 PA1 PA2 PA3",
            "PA15 PB3 PA2 PA3",
            "PA0 PA1 PB10 PB11",
            "PA15 PB3 PB10 PB11",
        ],
        "TIM3" => &["PA6 PA7 PB0 PB1", "PB4 PB5 PB0 PB1", "PC6 PC7 PC8 PC9"],
        "TIM9" => &["PA2 PA3", "PE5 PE6"],
        "TIM12" => &["PC4 PC5", "PB12 PB13", "PB14 PB15"],
        "TIM15" => &["PA2 PA3 - - PB15", "PB14 PB15"],
        "TIM4" => &["PB6 PB7 PB8 PB9", "PD12 PD13 PD14 PD15"],
        _ => &[],
    }
}
pub(crate) fn slot(id: &str, key: &str) -> Option<usize> {
    match (id, key) {
        ("TIM15", "BKIN") => None,
        ("TIM2", "ETR") => Some(0),
        ("TIM1", "ETR") => Some(8),
        _ => ["CH1", "CH2", "CH3", "CH4", "CH1N", "CH2N", "CH3N", "BKIN"]
            .iter()
            .position(|k| *k == key),
    }
}
fn update(s: &V, after: &V) -> Result<V> {
    let id = txt(&s["id"]);
    let prefix = format!("{id}_");
    let mut p = s["params"].clone();
    let before = s["before"].as_object().context("缺少原始引脚")?;
    let pins = after.as_object().context("缺少目标引脚")?;
    let alternatives = groups(id);
    if s["f1"] == true && !alternatives.is_empty() {
        ensure!(
            alternatives
                .iter()
                .any(|layout| pins.iter().all(|(signal, pin)| {
                    let index = slot(id, signal.strip_prefix(&prefix).unwrap_or(""));
                    index.is_none_or(|idx| layout.split_whitespace().nth(idx) == pin.as_str())
                })),
            "{id} 需要使用同一组 AFIO 重映射"
        );
    }
    let has = |name: &str| pins.contains_key(&format!("{prefix}{name}"));
    let changed = |name: &str| has(name) != before.contains_key(&format!("{prefix}{name}"));
    let encoder = !matches!(txt(&p["encoderMode"]), "" | "disable");
    let pwmi = p["ch1Mode"] == "pwmi" || p["ch2Mode"] == "pwmi";
    if changed("BKIN") {
        ensure!(
            matches!(id, "TIM1" | "TIM8" | "TIM15" | "TIM16" | "TIM17"),
            "{id} 不支持刹车输入"
        );
        p["breakEnable"] = json!(has("BKIN"));
    }
    if changed("ETR") {
        ensure!(p["triggerSource"] != "etrf", "请先更换 ETR 触发源");
        ensure!(
            !has("ETR")
                || (matches!(id, "TIM1" | "TIM2" | "TIM3" | "TIM4" | "TIM5" | "TIM8")
                    && p["clockSource"] != "itr"
                    && !encoder
                    && !pwmi),
            "当前模式不支持外部时钟"
        );
        p["clockSource"] = json!(if has("ETR") { "etr" } else { "internal" });
    }
    let mut needed = HashSet::new();
    if encoder || matches!(txt(&p["triggerSource"]), "ti1fp1" | "ti1f_ed") {
        needed.insert("CH1".to_owned());
    }
    if encoder || p["triggerSource"] == "ti2fp2" {
        needed.insert("CH2".to_owned());
    }
    if p["clockSource"] == "etr" || p["triggerSource"] == "etrf" {
        needed.insert("ETR".to_owned());
    }
    if p["breakEnable"] == true {
        needed.insert("BKIN".to_owned());
    }
    for n in 1..=4 {
        let ch = format!("CH{n}");
        let neg = format!("{ch}N");
        let mode = format!("ch{n}Mode");
        let comp = format!("ch{n}Complementary");
        let sel = format!("ch{n}InputSelection");
        if changed(&ch) || changed(&neg) {
            ensure!(
                !has(&neg) || (has(&ch) && matches!(txt(&p[&mode]), "pwm" | "output")),
                "请先配置 {ch} 为 PWM 或输出比较"
            );
            if changed(&neg) {
                p[&comp] = json!(has(&neg))
            }
            if changed(&ch) {
                ensure!(n > 2 || !encoder, "请先关闭编码器模式");
                ensure!(n > 2 || !pwmi, "请先关闭 PWM 输入");
                let indirect = p[&mode] == "input" && !matches!(txt(&p[&sel]), "" | "direct");
                if has(&ch) {
                    ensure!(!indirect, "请先切换为直接输入");
                    if matches!(txt(&p[&mode]), "" | "disable") {
                        p[&mode] = json!("pwm")
                    }
                } else if !indirect {
                    p[&mode] = json!("disable")
                }
            }
        }
        match txt(&p[&mode]) {
            "" | "disable" => (),
            "input" if p[&sel] == "trc" => (),
            "input" if p[&sel] == "indirect" => {
                needed.insert(format!("CH{}", if n % 2 == 1 { n + 1 } else { n - 1 }));
            }
            mode => {
                needed.insert(ch);
                if !matches!(mode, "pwmi" | "input") && p[&comp] == true {
                    needed.insert(neg);
                }
            }
        }
    }
    for name in before.keys().filter(|k| !pins.contains_key(*k)) {
        ensure!(
            !needed.contains(name.strip_prefix(&prefix).unwrap_or("")),
            "{name} 正被触发源或其他通道使用"
        )
    }
    for name in pins.keys().filter(|k| !before.contains_key(*k)) {
        ensure!(
            needed.contains(name.strip_prefix(&prefix).unwrap_or("")),
            "请在定时器参数页配置 {name}"
        )
    }
    Ok(p)
}
pub fn apply(s: &V) -> Result<V> {
    if !s["options"].is_array() {
        return update(s, &s["after"]);
    }
    let mut out = vec![];
    for o in arr(&s["options"]) {
        let mut after = s["before"].clone();
        after[txt(&o["signal"])] = o["pin"].clone();
        out.push(
            update(s, &after)
                .err()
                .map(|e| e.to_string())
                .unwrap_or_default(),
        );
    }
    Ok(json!(out))
}
#[test]
fn remap_and_trigger() -> Result<()> {
    let mut q = json!({"id":"TIM2","f1":true,"before":{},"after":{"TIM2_CH1":"PA0","TIM2_CH2":"PB3"},"params":{}});
    assert!(apply(&q).is_err());
    q["after"]["TIM2_CH2"] = json!("PA1");
    assert_eq!(apply(&q)?["ch1Mode"], "pwm");
    q["before"] = q["after"].clone();
    q["after"] = json!({});
    q["params"]["triggerSource"] = json!("ti1fp1");
    assert!(apply(&q).is_err());
    Ok(())
}
