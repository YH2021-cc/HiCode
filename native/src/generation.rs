//! Shared SPL and middleware outputs for the portable GPUI engine.
use crate::{arr, txt};
use anyhow::{Context, Result, ensure};
use serde_json::{Value as V, json};
use std::collections::HashSet;

fn width(v: &V) -> &'static str {
    match txt(v) {
        "word" => "Word",
        "halfword" => "HalfWord",
        _ => "Byte",
    }
}
fn burst(v: &V) -> &'static str {
    match txt(v) {
        "inc4" => "INC4",
        "inc8" => "INC8",
        "inc16" => "INC16",
        _ => "Single",
    }
}
fn enabled(v: &V) -> &'static str {
    if v == true { "Enable" } else { "Disable" }
}
fn memory(rows: &[V], family: &str) -> Result<V> {
    let f4 = family.starts_with("STM32F4");
    let driver = if f4 {
        "stm32f4xx"
    } else if family.starts_with("STM32F1") {
        "stm32f10x"
    } else {
        "stm32f0xx"
    };
    let mut header = String::from(
        "#ifndef STL_DMA_MEMORY_H\n#define STL_DMA_MEMORY_H\n#include <stdint.h>\n\n/* Starts an asynchronous transfer. Count is in source items, not bytes.\n * Keep both buffers valid and wait for completion before reusing the DMA slot. */\n",
    );
    let mut source = format!("\n#include \"{driver}_dma.h\"\n#include \"{driver}_rcc.h\"\n");
    let mut used = HashSet::new();
    for (i, r) in rows.iter().enumerate() {
        let (dma, index) = txt(&r["stream"])
            .split_once(' ')
            .context("无效的内存复制 DMA 通道")?;
        ensure!(
            if f4 {
                dma == "DMA2" && (0..8).any(|n| index == format!("Stream{n}"))
            } else {
                matches!(dma, "DMA1" | "DMA2") && (1..8).any(|n| index == format!("Channel{n}"))
            },
            "无效的内存复制 DMA 通道"
        );
        ensure!(
            used.insert((dma, index)) && r["doubleBuffer"] != true,
            "内存复制 DMA 通道冲突或双缓冲无效"
        );
        let slot = format!("{dma}_{index}");
        let bus = if f4 { "AHB1" } else { "AHB" };
        let mem = if f4 { "Memory0" } else { "Memory" };
        let priority = match txt(&r["priority"]) {
            "medium" => "Medium",
            "high" => "High",
            "veryhigh" => "VeryHigh",
            _ => "Low",
        };
        let threshold = match txt(&r["fifoThreshold"]) {
            "quarter" => "1QuarterFull",
            "half" => "HalfFull",
            "threeQuarter" => "3QuartersFull",
            _ => "Full",
        };
        let sig = format!("void STL_{slot}_Copy(void *dst, const void *src, uint16_t count)");
        header += &format!("{sig};\n");
        let wait = if f4 {
            format!("while (DMA_GetCmdStatus({slot}) != DISABLE) {{}}")
        } else {
            String::new()
        };
        let config = if f4 {
            format!(
                "d.DMA_Channel = DMA_Channel_0;\n    d.DMA_DIR = DMA_DIR_MemoryToMemory;\n    d.DMA_FIFOMode = DMA_FIFOMode_Enable;\n    d.DMA_FIFOThreshold = DMA_FIFOThreshold_{threshold};\n    d.DMA_PeripheralBurst = DMA_PeripheralBurst_{};\n    d.DMA_MemoryBurst = DMA_MemoryBurst_{};",
                burst(&r["periphBurst"]),
                burst(&r["memBurst"])
            )
        } else {
            "d.DMA_DIR = DMA_DIR_PeripheralSRC;\n    d.DMA_M2M = DMA_M2M_Enable;".into()
        };
        if i > 0 {
            source.push('\n');
        }
        source += &format!(
            "
{sig}
{{
    DMA_InitTypeDef d;
    if (!dst || !src || !count) return;
    RCC_{bus}PeriphClockCmd(RCC_{bus}Periph_{dma}, ENABLE);
    DMA_DeInit({slot});
    {wait}
    DMA_StructInit(&d);
    d.DMA_PeripheralBaseAddr = (uint32_t)src;
    d.DMA_{mem}BaseAddr = (uint32_t)dst;
    d.DMA_BufferSize = count;
    d.DMA_PeripheralInc = DMA_PeripheralInc_{};
    d.DMA_MemoryInc = DMA_MemoryInc_{};
    d.DMA_PeripheralDataSize = DMA_PeripheralDataSize_{};
    d.DMA_MemoryDataSize = DMA_MemoryDataSize_{};
    d.DMA_Priority = DMA_Priority_{priority};
    {config}
    DMA_Init({slot}, &d);
    DMA_Cmd({slot}, ENABLE);
}}
",
            enabled(&r["periphInc"]),
            enabled(&r["memInc"]),
            width(&r["periphDataWidth"]),
            width(&r["memDataWidth"])
        );
    }
    header += "\n#endif\n";
    Ok(json!({"header":header,"source":source}))
}
fn lv_conf(template: &str, options: &V) -> String {
    let lines: Vec<_> = template.lines().collect();
    let start = lines.iter().position(|s| s.trim() == "#ifndef LV_CONF_H");
    let end = lines.iter().rposition(|s| {
        s.trim()
            .strip_prefix("#endif")
            .is_some_and(|s| s.trim_start().starts_with("/*LV_CONF_H*/"))
    });
    let body = match (start, end) {
        (Some(a), Some(b)) if a < b => lines[a..=b].join("\n"),
        _ => template.trim().to_string(),
    };
    let mut out = String::new();
    for line in body.split('\n') {
        let mut output = line.to_owned();
        if let Some(tail) = line
            .trim_start()
            .strip_prefix('#')
            .and_then(|s| s.trim_start().strip_prefix("define"))
            .filter(|s| s.starts_with(char::is_whitespace))
        {
            let words = tail.trim_start();
            let name = words.split_whitespace().next().unwrap_or("");
            if name == "LV_GPU_DMA2D_CMSIS_INCLUDE"
                && matches!(
                    options["LV_USE_GPU_STM32_DMA2D"]
                        .to_string()
                        .trim_matches('"'),
                    "true" | "1"
                )
            {
                output = "#define LV_GPU_DMA2D_CMSIS_INCLUDE \"stm32f4xx.h\"".into();
            } else if words.len() > name.len() {
                if matches!(name, "LV_BUILD_DEMOS" | "LV_BUILD_EXAMPLES")
                    || name.starts_with("LV_DEMO_")
                    || name.starts_with("LV_USE_DEMO_")
                {
                    continue;
                }
                let fs = name == "LV_USE_FILESYSTEM" || name.starts_with("LV_USE_FS_");
                if fs || options.get(name).is_some() {
                    let value = match &options[name] {
                        V::Bool(true) => "1".into(),
                        V::Number(n) => format!("{}", n.as_f64().unwrap_or_default().trunc()),
                        V::String(s)
                            if name.starts_with("LV_FS_")
                                && name.ends_with("_LETTER")
                                && s.trim().len() == 1
                                && s.trim().as_bytes()[0].is_ascii_alphabetic() =>
                        {
                            format!("'{}'", s.trim())
                        }
                        V::String(s) => s.to_owned(),
                        _ => "0".into(),
                    };
                    let prefix = &line[..line.len() - words.len()];
                    output = format!("{prefix}{name} {value}");
                    if let Some((_, tail)) = words.split_once("/*") {
                        if let Some((note, _)) = tail.split_once("*/") {
                            output += &format!(" /*{note}*/")
                        }
                    }
                }
            }
        }
        if output.is_empty() && out.ends_with("\n\n") {
            continue;
        }
        out += &output;
        out.push('\n');
    }
    format!("{}\n", out.trim_end())
}
pub fn generate(p: &V) -> Result<V> {
    let mut out = json!({});
    let rows = arr(&p["dmaMemory"]);
    if !rows.is_empty() {
        out["memory"] = memory(rows, txt(&p["family"]))?;
    }
    if let Some(template) = p["lvglTemplate"].as_str().filter(|s| !s.is_empty()) {
        out["lvConf"] = json!(lv_conf(template, &p["lvglOptions"]));
    }
    if let Some(fr) = p["freertos"].as_object() {
        let rate = fr
            .get("tickRate")
            .map_or(Some(1000.), V::as_f64)
            .unwrap_or_default();
        let hclk = p["clock"]["hclk"].as_f64().context("缺少 HCLK")?;
        ensure!(
            rate.fract() == 0. && (1. ..=1000000.).contains(&rate),
            "FreeRTOS Tick Rate 必须是 1 到 1000000 Hz 的整数。"
        );
        ensure!(
            rate * 2. <= hclk,
            "FreeRTOS 时基每个 Tick 至少需要两个 HCLK 周期，请降低 Tick Rate 或提高 HCLK。"
        );
        let timer = fr
            .get("tickSource")
            .and_then(V::as_str)
            .unwrap_or("systick");
        if timer == "systick" {
            ensure!(
                (hclk / rate).floor() <= 16777216.,
                "FreeRTOS 时基超出 SysTick 的 24 位重装范围，请提高 Tick Rate 或改用定时器。"
            );
        } else {
            let apb2 = p["tickBus"] == "APB2" && p["family"] != "STM32F0";
            let bus = &p["clock"];
            let pclk = bus[if apb2 { "pclk2" } else { "pclk1" }]
                .as_f64()
                .context("缺少 PCLK")?;
            let divider = bus[if apb2 { "apb2Div" } else { "apb1Div" }]
                .as_f64()
                .unwrap_or(1.);
            let hz = pclk * if divider > 1. { 2. } else { 1. };
            ensure!(
                rate * 2. <= hz,
                "{timer} 时钟过低，请降低 FreeRTOS Tick Rate 或调整 APB 分频。"
            );
            let mut prescaler = 0u32;
            let mut ticks = (hz / rate).round();
            while ticks > 65536. {
                prescaler += 1;
                ensure!(prescaler <= 65535, "FreeRTOS 分频超出范围");
                ticks = (hz / ((prescaler + 1) as f64 * rate)).round();
            }
            out["tick"] = json!({"prescaler":prescaler,"ticks":ticks.max(2.) as u32});
        }
        out["tickChecked"] = json!(true);
    }
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn middleware() -> Result<()> {
        let mut p = json!({"family":"STM32F0","freertos":{"tickSource":"TIM1","tickRate":1},"tickBus":"APB2","clock":{"hclk":48000000,"pclk1":12000000,"apb1Div":4}});
        assert_eq!(
            generate(&p)?["tick"],
            json!({"prescaler":366,"ticks":65395})
        );
        p["freertos"]["tickSource"] = json!("systick");
        assert!(generate(&p).is_err());
        p["freertos"]["tickRate"] = json!(1000);
        assert_eq!(generate(&p)?["tickChecked"], true);
        assert_eq!(
            lv_conf(
                "#if 0\r\n#ifndef LV_CONF_H\r\n#define LV_DEMO_A 1\n#define LV_FS_FATFS_LETTER 'A'\n#define LV_USE_FS_FATFS 1 /* x */\n#endif /*LV_CONF_H*/\n#endif",
                &json!({"LV_FS_FATFS_LETTER":"D"})
            ),
            "#ifndef LV_CONF_H\n#define LV_FS_FATFS_LETTER 'D'\n#define LV_USE_FS_FATFS 0 /* x */\n#endif /*LV_CONF_H*/\n"
        );
        Ok(())
    }
}
