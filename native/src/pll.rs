//! Exact HCLK search. Never change the live project on an infeasible request.
use crate::txt;
use anyhow::{Context, Result, ensure};
use serde_json::{Value as V, json};
const AHB: [u64; 9] = [1, 2, 4, 8, 16, 64, 128, 256, 512];
const MHZ: u64 = 1_000_000;
struct Clock<'a> {
    id: &'a str,
    source: &'a str,
    ext: f64,
    target: u64,
    max: u64,
    usb: bool,
}
impl Clock<'_> {
    fn f0(&self) -> Option<V> {
        let has = |keys: &[&str]| keys.iter().any(|key| self.id.contains(key));
        let hsi48 = has(&["F071", "F072", "F078", "F042", "F048", "F091", "F098"]);
        let fixed = self.source == "HSI" && !hsi48 && !has(&["F030CC", "F030RC", "F070"]);
        let input = match self.source {
            "HSI" => 8e6,
            "HSI48" => 48e6,
            _ => self.ext,
        };
        for ahb in AHB {
            let sys = self.target * ahb;
            if sys > 48 * MHZ {
                break;
            }
            let goal = if self.usb { 48e6 } else { sys as f64 };
            let mut best = f64::INFINITY;
            let mut plan = (0, 0, 0.);
            for div in 1..=16 {
                if fixed && div != 2 {
                    continue;
                }
                let feed = input / div as f64;
                for mul in 2..=16 {
                    let hz = feed * mul as f64;
                    let cost = (hz - goal).abs()
                        + if (16e6..=48e6).contains(&hz) && (1e6..=24e6).contains(&feed) {
                            0.
                        } else {
                            1e10
                        };
                    if cost < best {
                        plan = (div, mul, hz);
                        best = cost;
                    }
                }
            }
            let (div, mul, hz) = plan;
            if self.usb && (hz - 48e6).abs() > 0.5 {
                continue;
            }
            let sys_source = if (hz - sys as f64).abs() < 0.5 && sys >= 16 * MHZ {
                "PLL"
            } else if sys == 8 * MHZ {
                "HSI"
            } else if sys as f64 == self.ext {
                "HSE"
            } else if sys == 48 * MHZ && hsi48 {
                "HSI48"
            } else {
                continue;
            };
            return Some(
                json!({"source":self.source,"sysSource":sys_source,"xtpre":div,"n":mul,"ahbDiv":ahb,"apb1Div":1,"adcDiv":if self.target>28*MHZ{4}else{2}}),
            );
        }
        None
    }
    fn f1(&self, feed: f64, current: u64, cl: bool) -> Option<V> {
        let value = self.id.contains("F100");
        let max_pre = if self.source == "HSI" {
            1
        } else if cl || value {
            16
        } else {
            2
        };
        let range = if cl {
            3e6..=12e6
        } else if value {
            1e6..=24e6
        } else {
            1e6..=25e6
        };
        for ahb in std::iter::once(current).chain(AHB.into_iter().filter(|d| *d != current)) {
            let sys = self.target.checked_mul(ahb)?;
            if sys > self.max
                || sys < (if cl { 18 } else { 16 }) * MHZ
                || (self.usb && sys != 48 * MHZ && sys != 72 * MHZ)
            {
                continue;
            }
            for pre in 1..=max_pre {
                let input = if self.source == "HSI" {
                    4e6
                } else {
                    feed / pre as f64
                };
                if !range.contains(&input) {
                    continue;
                }
                for n2 in 4..=32 {
                    if if cl {
                        !matches!(n2, 8 | 10 | 12 | 13 | 14 | 16 | 18)
                    } else {
                        n2 % 2 != 0
                    } {
                        continue;
                    }
                    let n = n2 as f64 / 2.;
                    if (input * n - sys as f64).abs() >= 0.001 {
                        continue;
                    }
                    let adc = [2u64, 4, 6, 8]
                        .into_iter()
                        .find(|d| self.target <= 14 * MHZ * d)?;
                    return Some(
                        json!({"sysSource":"PLL","source":self.source,"xtpre":pre,"n":n,"ahbDiv":ahb,"apb1Div":if self.target>36*MHZ{2}else{1},"apb2Div":1,"adcDiv":adc,"usbDiv":if sys==48*MHZ{1.}else{1.5}}),
                    );
                }
            }
        }
        None
    }
    fn connectivity(&self, o: &V, current: u64) -> Option<V> {
        let cl = self.id.contains("F105") || self.id.contains("F107");
        let aux = cl && self.source == "HSE";
        let use2 = aux && o["prediv1Source"] == "PLL2";
        let feed = self.ext
            / o["pll3Prediv2"]
                .as_f64()
                .unwrap_or_else(|| (self.ext / 5e6).ceil().max(1.))
            * o["pll2Mul"].as_f64().unwrap_or(8.);
        if !use2 || (40e6..=74e6).contains(&feed) {
            if let Some(plan) = self.f1(if use2 { feed } else { self.ext }, current, cl) {
                return Some(plan);
            }
        }
        if aux {
            for div in 1..=16 {
                let input = self.ext / div as f64;
                if !(3e6..=5e6).contains(&input) {
                    continue;
                }
                for mul in [8, 9, 10, 11, 12, 13, 14, 16, 20] {
                    let hz = input * mul as f64;
                    if !(40e6..=74e6).contains(&hz) {
                        continue;
                    }
                    if let Some(mut p) = self.f1(hz, 1, true) {
                        p["prediv1Source"] = json!("PLL2");
                        p["pll3Prediv2"] = json!(div);
                        p["pll2Mul"] = json!(mul);
                        return Some(p);
                    }
                }
            }
        }
        None
    }
    fn f4(&self, limit48: bool) -> Option<V> {
        let input = if self.source == "HSI" { 16e6 } else { self.ext };
        let advanced = ["F427", "F429", "F437", "F439"]
            .iter()
            .any(|id| self.id.contains(id));
        let apb = if advanced { 45 } else { 42 };
        let divider = |limit| {
            [1u64, 2, 4, 8, 16]
                .into_iter()
                .find(|d| self.target <= limit * MHZ * d)
        };
        let mut best = None;
        let mut score = f64::INFINITY;
        for ahb in AHB {
            if self.target * ahb > self.max {
                break;
            }
            for p in [2, 4, 6, 8] {
                let vco = (self.target * ahb * p) as f64;
                if !(100e6..=432e6).contains(&vco) {
                    continue;
                }
                let q = if limit48 {
                    (vco / 48e6).ceil()
                } else {
                    (vco / 48e6).round()
                }
                .max(2.);
                let exact = (vco / q - 48e6).abs() < 1.;
                if self.usb && !exact {
                    continue;
                }
                for m in 2..=63 {
                    let feed = input / m as f64;
                    if !(1e6..=2e6).contains(&feed) {
                        continue;
                    }
                    let n = (vco * m as f64 / input).round();
                    if (input * n / m as f64 - vco).abs() > 0.5 || !(50. ..=432.).contains(&n) {
                        continue;
                    }
                    let cost = (if exact { 0. } else { 100. })
                        + (ahb * 4 + p) as f64
                        + (feed - 1e6).abs() / 1e6;
                    if cost < score {
                        score = cost;
                        best = Some(
                            json!({"source":self.source,"sysSource":"PLL","m":m,"n":n,"p":p,"q":q,"ahbDiv":ahb,"apb1Div":divider(apb),"apb2Div":divider(2*apb)}),
                        )
                    }
                }
            }
        }
        best
    }
}
pub fn solve(v: &V) -> Result<V> {
    let hz = v["hz"].as_u64().unwrap_or_default();
    let max = v["max"].as_u64().context("缺少芯片时钟上限")?;
    ensure!(hz > 0 && hz <= max && max <= 180 * MHZ, "HCLK 超出芯片范围");
    let c = Clock {
        id: txt(&v["id"]),
        source: txt(&v["source"]),
        target: hz,
        max,
        ext: v["ext"].as_f64().unwrap_or_default(),
        usb: v["usb"] == true,
    };
    let family = txt(&v["family"]);
    let mut plan = match family {
        "STM32F0" => c.f0(),
        "STM32F1" => c.connectivity(&v["overrides"], v["current"].as_u64().unwrap_or(1)),
        "STM32F4" => c.f4(c.usb || v["limit48"] == true),
        _ => anyhow::bail!("不支持的芯片系列"),
    };
    let hsi = if family == "STM32F1" {
        8 * MHZ
    } else {
        16 * MHZ
    };
    if family != "STM32F0" && plan.is_none() && !c.usb && (hz == hsi || hz as f64 == c.ext) {
        plan = Some(
            json!({"sysSource":if hz==hsi{"HSI"}else{"HSE"},"ahbDiv":1,"apb1Div":1,"apb2Div":1}),
        )
    }
    let err = "当前输入源和 USB 时钟约束下无法精确达到目标 HCLK，已保留原设置。";
    let plan = plan.context(err)?;
    ensure!(plan["sysSource"] != "HSE" || v["hseOff"] != true, err);
    Ok(plan)
}
