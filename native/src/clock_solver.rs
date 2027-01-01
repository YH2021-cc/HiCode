//! Pack clock specifications and project overrides use Hz throughout.
use crate::{arr, txt};
use anyhow::{Result, bail};
use serde_json::{Value as V, json};
fn num(v: &V, default: f64) -> f64 {
    v.as_f64().unwrap_or(default)
}
fn val<'a>(v: &'a V, d: &'a str) -> &'a str {
    v.as_str().unwrap_or(d)
}
fn hz(v: f64) -> String {
    if v >= 1e6 {
        if v % 1e6 == 0. {
            format!("{} MHz", v / 1e6)
        } else {
            format!("{:.3} MHz", v / 1e6)
        }
    } else if v >= 1000. {
        format!("{} kHz", (v / 1000.).round())
    } else {
        format!("{v} Hz")
    }
}
fn diag(d: &mut Vec<V>, code: &str, msg: &str) {
    let severity = if matches!(code, "CLOCK_APPROXIMATED" | "CLOCK_USB_INEXACT") {
        "warning"
    } else {
        "error"
    };
    d.push(json!({"severity":severity,"code":code,"message":msg}));
}
fn choices(v: &V, from: i32, to: i32) -> Vec<f64> {
    if let Some(n) = v.as_f64() {
        vec![n]
    } else {
        (from..=to).map(f64::from).collect()
    }
}
fn buses(a: f64, b: f64, c: f64) -> bool {
    let apb = [1., 2., 4., 8., 16.];
    (apb.contains(&a) || [64., 128., 256., 512.].contains(&a))
        && apb.contains(&b)
        && apb.contains(&c)
}
struct Clock<'a> {
    spec: &'a V,
    opts: &'a V,
    o: &'a V,
    id: String,
    src: &'a str,
    sys: &'a str,
    target: f64,
    hse: f64,
}
pub fn solve(p: &V) -> Result<V> {
    let opts = &p["opts"];
    let spec = &p["spec"];
    let o = &opts["overrides"];
    let c = Clock {
        spec,
        opts,
        o,
        id: txt(&opts["deviceId"]).to_ascii_uppercase(),
        src: val(&o["source"], "HSE"),
        sys: txt(&o["sysSource"]),
        target: num(&opts["targetHz"], 168e6),
        hse: num(&opts["hseHz"], 8e6),
    };
    Ok(match txt(&spec["solver"]) {
        "stm32f0-pll" => c.f0(),
        "stm32f1-pll" => c.f1(),
        "stm32f4-pll" => c.f4(),
        _ => bail!("未知时钟类型"),
    })
}
impl Clock<'_> {
    fn has(&self, ids: &[&str]) -> bool {
        ids.iter().any(|s| self.id.contains(s))
    }
    fn node(&self, id: &str) -> &V {
        arr(&self.spec["nodes"])
            .iter()
            .find(|n| n["id"] == id)
            .unwrap_or(&V::Null)
    }
    fn hsi(&self, d: f64) -> f64 {
        arr(&self.spec["sources"])
            .iter()
            .find(|s| s["id"] == "HSI")
            .and_then(|s| s["freq"].as_f64())
            .unwrap_or(d)
    }
    fn f0(&self) -> V {
        let o = self.o;
        let source = self.src;
        let hsi48 = self.id.is_empty()
            || self.has(&["F071", "F072", "F078", "F042", "F048", "F091", "F098"]);
        let fixed = source == "HSI" && !hsi48 && !self.has(&["F030CC", "F030RC", "F070"]);
        let sys = val(
            &o["sysSource"],
            if source == "HSI48" { "HSI48" } else { "PLL" },
        );
        let usb = val(
            &o["usbSource"],
            if source == "HSI48" { "hsi48" } else { "pll" },
        );
        let base = match source {
            "HSI" => 8e6,
            "HSI48" => 48e6,
            _ => self.hse,
        };
        let divs = if fixed {
            vec![2.]
        } else {
            choices(&o["xtpre"], 1, 16)
        };
        let muls = choices(&o["n"], 2, 16);
        let (mut best, mut m, mut n, mut pll) = (f64::INFINITY, divs[0], muls[0], 0.);
        for div in divs {
            let input = base / div;
            for &mul in &muls {
                let out = input * mul;
                let cost = (out - self.target.min(48e6)).abs()
                    + if (16e6..=48e6).contains(&out) && (1e6..=24e6).contains(&input) {
                        0.
                    } else {
                        1e10
                    };
                if cost < best {
                    (best, m, n, pll) = (cost, div, mul, out);
                }
            }
        }
        let input = base / m;
        let clk = match sys {
            "PLL" => pll,
            "HSI" => 8e6,
            "HSI48" => 48e6,
            _ => self.hse,
        };
        let a = num(&o["ahbDiv"], 1.);
        let b = num(&o["apb1Div"], 1.);
        let h = clk / a;
        let p = h / b;
        let adc = num(&o["adcDiv"], if p > 28e6 { 4. } else { 2. });
        let mut d = vec![];
        let mut invalid = |msg: &str| diag(&mut d, "CLOCK_F0_INVALID", msg);
        if !hsi48 && (source == "HSI48" || sys == "HSI48" || usb == "hsi48") {
            invalid("当前型号不支持 HSI48")
        }
        if !buses(a, b, 1.)
            || m.fract() != 0.
            || n.fract() != 0.
            || !(1. ..=16.).contains(&m)
            || !(2. ..=16.).contains(&n)
        {
            invalid("时钟倍频或分频值无效")
        }
        if clk > 48e6 || clk <= 0. {
            invalid("SYSCLK 应大于 0 且不超过 48 MHz")
        }
        if sys == "PLL" && (pll < 16e6 || !(1e6..=24e6).contains(&input)) {
            invalid("PLL 输入应为 1–24 MHz，输出应为 16–48 MHz")
        }
        if self.sys.is_empty() && num(&o["n"], 0.) == 0. && (clk - self.target).abs() > 0.5 {
            diag(&mut d, "CLOCK_APPROXIMATED", "当前配置不能精确达到目标频率")
        }
        json!({"diagnostics":d,"solution":{"source":source,"inputHz":input,"pll":{"m":m,"n":n,"p":1,"q":0},"xtpre":m,"vcoInHz":input,"vcoOutHz":pll,"sysclk":clk,"hclk":h,"pclk1":p,"pclk2":h,"usbHz":(usb=="hsi48"||(pll-48e6).abs()<0.5).then_some(48000000),"usbSource":usb,"adcHz":if o["adcSource"]=="pclk"{p/adc}else{14e6},"adcDiv":adc,"ahbDiv":a,"apb1Div":b,"apb2Div":1,"flashLatency":u8::from(h>24e6)}})
    }
    fn f1(&self) -> V {
        let o = self.o;
        let hse = self.hse;
        let hsi = self.hsi(8e6);
        let mco = txt(&self.opts["mco"]);
        let cl = self.has(&["F105", "F107"]);
        let value = self.has(&["F100"]);
        let max = num(&self.node("SYSCLK")["max"], 72e6).min(num(&self.opts["deviceMax"], 72e6));
        let max1 = num(&self.node("APB1")["max"], 36e6);
        let max2 = num(&self.node("APB2")["max"], 72e6);
        let aux = [8., 9., 10., 11., 12., 13., 14., 16., 20.];
        let pll2 = cl && o["prediv1Source"] == "PLL2" && self.src == "HSE";
        let pre2 = num(
            &o["pll3Prediv2"],
            if cl { (hse / 5e6).ceil().max(1.) } else { 1. },
        );
        let mul2 = num(&o["pll2Mul"], 8.);
        let ext = if pll2 { hse / pre2 * mul2 } else { hse };
        let mut d = vec![];
        let mut invalid = |msg: &str| diag(&mut d, "CLOCK_F1_INVALID", msg);
        let aux_ok = |v: f64| (3e6..=5e6).contains(&(hse / pre2)) && (40e6..=74e6).contains(&v);
        if (pll2 || mco == "pll2") && (!aux.contains(&mul2) || !aux_ok(hse / pre2 * mul2)) {
            invalid("PLL2 输入须在 3–5 MHz，输出须在 40–74 MHz")
        }
        let pres = choices(&V::Null, 1, if cl || value { 16 } else { 2 });
        let muls = if cl {
            vec![4., 5., 6., 6.5, 7., 8., 9.]
        } else {
            choices(&V::Null, 2, 16)
        };
        let mut pre = num(&o["xtpre"], 1.);
        let mut n = num(&o["n"], muls[0]);
        if !pres.contains(&pre) || !muls.contains(&n) || self.src == "HSI48" {
            invalid("当前器件不支持所选 PLL 参数")
        }
        let feed = |p: f64| if self.src == "HSI" { hsi / 2. } else { ext / p };
        let range = if cl {
            3e6..=12e6
        } else if value {
            1e6..=24e6
        } else {
            1e6..=25e6
        };
        if o["n"].is_null() {
            let mut best = -1.;
            for p in if self.src == "HSI" {
                vec![1.]
            } else if num(&o["xtpre"], 0.) != 0. {
                vec![pre]
            } else {
                pres
            } {
                let input = feed(p);
                if !range.contains(&input) {
                    continue;
                }
                for &mul in &muls {
                    let v = input * mul;
                    if v <= self.target.min(max) + 0.5 && v > best {
                        (pre, n, best) = (p, mul, v)
                    }
                }
            }
        }
        let input = feed(pre);
        let pll = input * n;
        let clk = match self.sys {
            "HSI" => hsi,
            "HSE" => hse,
            _ => pll,
        };
        if pll < (if cl { 18e6 } else { 16e6 }) {
            invalid("PLL 输出低于器件下限")
        }
        if !range.contains(&input) {
            invalid("PLL 输入超出范围")
        }
        if pll > max && pll != clk {
            invalid("PLL 输出超过器件上限")
        }
        let div = |key: &str, default: f64| num(&o[key], default).trunc().max(1.);
        let a = div("ahbDiv", 1.);
        let h = clk / a;
        let b = div("apb1Div", if h > max1 { 2. } else { 1. });
        let c = div("apb2Div", 1.);
        if !buses(a, b, c) {
            invalid("不支持的总线分频")
        }
        let adc = num(&o["adcDiv"], 6.);
        let usb = num(&o["usbDiv"], if (pll - 48e6).abs() < 1. { 1. } else { 1.5 });
        let usb_hz = ((pll / usb - 48e6).abs() < 1.).then_some(48000000);
        let pre3 = pre2.trunc().clamp(1., 16.);
        let mul3 = num(&o["pll3Mul"], 16.);
        let bad = !aux.contains(&mul3);
        let mul3 = if bad { 16. } else { mul3 };
        let vco = hse / pre3 * mul3;
        let s2 = val(&o["i2s2Source"], "sysclk");
        let s3 = val(&o["i2s3Source"], "sysclk");
        let i2s = s2 == "pll3" || s3 == "pll3";
        if (i2s || mco.starts_with("pll3")) && !aux_ok(vco) {
            diag(
                &mut d,
                "CLOCK_PLL3_VCO",
                "PLL3 输入须在 3–5 MHz，输出须在 40–74 MHz",
            )
        }
        if self.src != "HSE" && i2s {
            diag(
                &mut d,
                "CLOCK_PLL3_HSI",
                "PLL3 只能由 HSE 作为输入，I2S 时钟源不能选择 PLL3",
            )
        }
        if bad {
            diag(
                &mut d,
                "CLOCK_PLL3_MUL",
                "PLL3 倍频只能是 8、9、10、11、12、13、14、16 或 20",
            )
        }
        for (key, name, f, limit) in [
            ("CLOCK_OVER_MAX", "SYSCLK", clk, max),
            ("CLOCK_APB1_OVER_MAX", "APB1", h / b, max1),
            ("CLOCK_APB2_OVER_MAX", "APB2", h / c, max2),
        ] {
            if f > limit {
                diag(
                    &mut d,
                    key,
                    &format!(
                        "{name} {} 超过{}最大 {}",
                        hz(f),
                        if name == "SYSCLK" { " F1 " } else { "" },
                        hz(limit)
                    ),
                )
            }
        }
        if clk != self.target && self.sys.is_empty() {
            diag(
                &mut d,
                "CLOCK_APPROXIMATED",
                &format!("F1 PLL 无法精确达到 {}，使用 {}", hz(self.target), hz(clk)),
            )
        }
        if usb_hz.is_none() && self.id.is_empty() {
            diag(
                &mut d,
                "CLOCK_USB_INEXACT",
                "当前 SYSCLK 无法得到精确 48 MHz USB 时钟",
            )
        }
        json!({"diagnostics":d,"solution":{"source":self.src,"inputHz":input,"pll":{"m":1,"n":n,"p":1,"q":0},"vcoInHz":input,"vcoOutHz":pll,"xtpre":pre,"adcDiv":adc,"usbDiv":usb,"adcHz":h/c/adc,"sysclk":clk,"hclk":h,"pclk1":h/b,"pclk2":h/c,"usbHz":usb_hz,"ahbDiv":a,"apb1Div":b,"apb2Div":c,"flashLatency":if clk<=24e6{0}else if clk<=48e6{1}else{2},"pll3":{"prediv2":pre3,"mul":mul3,"vcoHz":vco,"i2sHz":vco*2.},"i2s2Source":s2,"i2s3Source":s3,"i2s2Hz":if s2=="pll3"{vco*2.}else{clk},"i2s3Hz":if s3=="pll3"{vco*2.}else{clk}}})
    }
    fn f4(&self) -> V {
        let o = self.o;
        let hsi = self.hsi(16e6);
        let mut d = vec![];
        let nodes = [self.node("AHB"), self.node("APB1"), self.node("APB2")];
        if nodes.iter().any(|n| n.is_null())
            || !arr(&self.spec["nodes"]).iter().any(|n| n["type"] == "pll")
        {
            diag(
                &mut d,
                "CLOCK_SPEC_INVALID",
                "时钟描述缺少 PLL/AHB/APB 节点",
            );
            return json!({"diagnostics":d});
        }
        let high = self.has(&["F427", "F429", "F437", "F439"]);
        let cap = if high {
            180e6
        } else if self.has(&["F401"]) {
            84e6
        } else {
            168e6
        };
        let max = num(&self.node("SYSCLK")["max"], 168e6)
            .min(num(&self.opts["deviceMax"], cap))
            .min(cap);
        let limits = [
            num(&nodes[0]["max"], max).min(max),
            if high { 45e6 } else { 42e6 },
            if high { 90e6 } else { 84e6 },
        ];
        let divs = nodes.map(|node| {
            if node["div"].is_array() {
                arr(&node["div"])
                    .iter()
                    .filter_map(V::as_f64)
                    .collect::<Vec<_>>()
            } else {
                vec![1.]
            }
        });
        let smallest = |i: usize, f: f64| {
            divs[i]
                .iter()
                .copied()
                .filter(|v| f / v <= limits[i] + 0.5)
                .min_by(f64::total_cmp)
        };
        let manual = o.as_object().is_some_and(|m| !m.is_empty());
        let mut base = ("HSE", 8., 336., 2., 7.);
        if !manual || ["m", "n", "p", "q"].iter().any(|k| num(&o[*k], 0.) == 0.) {
            let mut best = None;
            for (src, base_hz) in [("HSE", self.hse), ("HSI", hsi)] {
                for m in 2..=63 {
                    let input = base_hz / m as f64;
                    if !(1e6..=2e6).contains(&input) {
                        continue;
                    }
                    for n in 50..=432 {
                        let out = input * n as f64;
                        if !(100e6..=432e6).contains(&out) {
                            continue;
                        }
                        for p in [2, 4, 6, 8] {
                            let clk = out / p as f64;
                            if clk > max || (clk - self.target).abs() > 0.5 {
                                continue;
                            }
                            let Some(a) = smallest(0, clk) else { continue };
                            if smallest(1, clk / a).is_none() || smallest(2, clk / a).is_none() {
                                continue;
                            }
                            let err = |q: i32| (out / q as f64 - 48e6).abs();
                            let q = (2..=15).min_by(|&a, &b| err(a).total_cmp(&err(b))).unwrap();
                            let score = (
                                src != "HSE",
                                err(q) >= 1.,
                                (input - 1e6).abs() >= 1.,
                                (out - 336e6).abs() >= 1.,
                                p != 2,
                                m,
                            );
                            if best.is_none_or(|s| score < s) {
                                best = Some(score);
                                base = (src, m as f64, n as f64, p as f64, q as f64);
                            }
                        }
                    }
                }
            }
            if best.is_none() && !manual {
                diag(
                    &mut d,
                    "CLOCK_UNSOLVABLE",
                    &format!(
                        "无法在约束内达到目标频率 {}，请检查 HSE 频率或目标值",
                        hz(self.target)
                    ),
                );
                return json!({"diagnostics":d});
            }
        }
        let source = if manual { self.src } else { base.0 };
        let raw = if source == "HSI" { hsi } else { self.hse };
        let m = num(&o["m"], base.1);
        let n = num(&o["n"], base.2);
        let p = num(&o["p"], base.3);
        let q = num(&o["q"], base.4);
        let input = raw / m;
        let out = input * n;
        let clk = match self.sys {
            "HSI" => hsi,
            "HSE" => self.hse,
            _ => out / p,
        };
        let keys = ["ahbDiv", "apb1Div", "apb2Div"];
        let div = |i: usize, f: f64| num(&o[keys[i]], smallest(i, f).unwrap_or(1.));
        let a = div(0, clk);
        let h = clk / a;
        let b = div(1, h);
        let c = div(2, h);
        if manual {
            if [m, n, p, q].iter().any(|v| v.fract() != 0.)
                || !(2. ..=63.).contains(&m)
                || !(50. ..=432.).contains(&n)
                || ![2., 4., 6., 8.].contains(&p)
                || !(2. ..=15.).contains(&q)
                || (0..3).any(|i| !divs[i].contains(&num(&o[keys[i]], 1.)))
            {
                diag(&mut d, "CLOCK_F4_DIV", "PLL 或总线分频参数超出允许范围")
            }
            if !(1e6..=2e6).contains(&input) {
                diag(
                    &mut d,
                    "CLOCK_VCO_IN",
                    &format!("PLL 输入 {} 超出 1–2 MHz 范围", hz(input)),
                )
            }
            if !(100e6..=432e6).contains(&out) {
                diag(
                    &mut d,
                    "CLOCK_VCO_OUT",
                    &format!("VCO 输出 {} 超出 100–432 MHz 范围", hz(out)),
                )
            }
            for (code, name, v, limit) in [
                ("CLOCK_OVER_MAX", "SYSCLK", clk, max),
                ("CLOCK_AHB_OVER", "HCLK", h, limits[0]),
                ("CLOCK_APB1_OVER", "APB1", h / b, limits[1]),
                ("CLOCK_APB2_OVER", "APB2", h / c, limits[2]),
            ] {
                if v > limit {
                    diag(
                        &mut d,
                        code,
                        &format!("{name} {} 超过上限 {}", hz(v), hz(limit)),
                    )
                }
            }
        }
        let usb = ((out / q - 48e6).abs() < 1.).then_some(out / q);
        if usb.is_none() {
            let msg = if manual {
                format!("VCO/{q} = {}，无法得到精确 48 MHz USB 时钟", hz(out / q))
            } else {
                "当前 PLL 配置无法得到精确 48 MHz USB 时钟".to_string()
            };
            diag(&mut d, "CLOCK_USB_INEXACT", &msg)
        }
        let table = arr(&self.spec["flashLatencyTable"]);
        let latency = table
            .iter()
            .filter(|r| h <= num(&r["maxHz"], 0.))
            .min_by_key(|r| r["maxHz"].as_u64())
            .or_else(|| table.last())
            .and_then(|r| r["ws"].as_u64())
            .unwrap_or(5);
        json!({"diagnostics":d,"solution":{"source":source,"inputHz":raw,"pll":{"m":m,"n":n,"p":p,"q":q},"vcoInHz":input,"vcoOutHz":out,"sysclk":clk,"hclk":h,"pclk1":h/b,"pclk2":h/c,"usbHz":usb,"ahbDiv":a,"apb1Div":b,"apb2Div":c,"flashLatency":latency}})
    }
}
fn opt(v: &V, d: f64) -> f64 {
    v.as_f64().or_else(|| v.as_str()?.parse().ok()).unwrap_or(d)
}
pub fn branches(v: &V) -> Result<V> {
    let o = &v["o"];
    let r = &v["rcc"];
    let id = txt(&v["id"]).to_ascii_uppercase();
    let has = |keys: &[&str]| keys.iter().any(|s| id.contains(s));
    let active = |name: &str| arr(&v["active"]).iter().any(|a| a == name);
    if id.contains("STM32F0") {
        let die448 = has(&["F071", "F072", "F078"]);
        let high = has(&["F091", "F098"]);
        let hsi48 = die448 || high || has(&["F042", "F048"]);
        let prediv = hsi48 || has(&["F030CC", "F030RC", "F070"]);
        let mco_div = !has(&["F051", "F058", "F030C8", "F030R8"]);
        let usb = has(&["F042", "F048", "F070", "F072", "F078"]) && active("USB");
        let usarts = if high {
            3
        } else if die448 {
            2
        } else {
            1
        };
        let rtc = active("RTC");
        let rtc_src = val(&v["rtc"], "lse");
        let wd = active("IWDG");
        let cec = active("HDMI_CEC") || active("CEC");
        let adc = active("ADC") || active("ADC1");
        let mco = txt(&r["mco"]);
        let source = val(&o["source"], "HSE");
        let sys = val(
            &o["sysSource"],
            if source == "HSI48" { "HSI48" } else { "PLL" },
        );
        let usb_src = val(
            &o["usbSource"],
            if source == "HSI48" { "hsi48" } else { "pll" },
        );
        let pll = sys == "PLL" || (usb && usb_src == "pll") || mco == "pll";
        let mut lse = r["lse"] == true
            || mco == "lse"
            || (rtc && rtc_src == "lse")
            || (cec && o["cecSource"] == "lse");
        let mut serial = vec![];
        for n in 1..=usarts {
            let key = format!("usart{n}Source");
            let name = format!("USART{n}");
            let on = active(&name);
            let src = val(&o[&key], "pclk");
            lse |= on && src == "lse";
            serial.push(json!({"name":name,"key":key,"source":src,"on":on}));
        }
        return Ok(
            json!({"hsi48":hsi48,"prediv":prediv,"mcoDiv":mco_div,"usarts":usarts,"rtc":rtc,"rtcSrc":rtc_src,"wd":wd,"cec":cec,"adc":adc,"usb":usb,"serial":serial,"pll":pll,"i2c":active("I2C1"),"i2s":active("I2S1")||active("I2S2"),
 "hse":sys=="HSE"||(pll&&source=="HSE")||mco=="hse"||(rtc&&rtc_src=="hse")||r["css"]==true,
 "use48":sys=="HSI48"||(pll&&source=="HSI48")||(usb&&usb_src=="hsi48")||mco=="hsi48",
 "lse":lse,"lsi":r["lsi"]==true||wd||mco=="lsi"||(rtc&&rtc_src=="lsi"),"hsi14":(adc&&o["adcSource"]!="pclk")||mco=="hsi14"}),
        );
    }
    if !id.contains("STM32F4") {
        bail!("不支持该分支时钟")
    }
    let small = has(&["F401"]);
    let advanced = has(&["F427", "F429", "F437", "F439"]);
    let lcd = has(&["F429", "F439"]) && active("LTDC");
    let sai = advanced && active("SAI1");
    let i2s = active("I2S2") || active("I2S3");
    let input = num(&v["input"], 0.);
    let params = &v["sai"];
    let i_src = val(&o["i2sSource"], "plli2s");
    let a = val(&o["saiA"], "plli2s");
    let b = val(&o["saiB"], "plli2s");
    let key = if params["block"] == "B" {
        "saiB"
    } else {
        "saiA"
    };
    let src = if key == "saiB" { b } else { a };
    let i_div = num(&o["i2sDiv"], opt(&params["saiDiv"], 1.));
    let mut i_n = num(&o["i2sN"], opt(&params["pllN"], 192.));
    let i_r = num(&o["i2sR"], opt(&params["pllR"], 2.));
    let mut i_q = num(&o["i2sQ"], opt(&params["pllQ"], 4.));
    if sai
        && src == "plli2s"
        && params["master"] != false
        && params["autoPll"] != false
        && o["i2sN"].is_null()
        && o["i2sQ"].is_null()
    {
        let scale = opt(&params["mclkDiv"], 1.) * 2.;
        let target = opt(&params["audioFreq"], 48000.)
            * 256.
            * (if scale == 0. { 1. } else { scale })
            * i_div;
        let mut best = f64::INFINITY;
        for q in 2..=15 {
            let q = q as f64;
            let n = (target * q / input).round();
            let freq = n * input;
            let err = (freq / q - target).abs();
            if (50. ..=432.).contains(&n) && (100e6..=432e6).contains(&freq) && err < best {
                (best, i_n, i_q) = (err, n, q)
            }
        }
    }
    let mut n = num(&o["saiN"], 192.);
    let mut rr = num(&o["saiR"], 4.);
    let q = num(&o["saiQ"], 4.);
    let div = num(&o["saiDiv"], 1.);
    let mut lcd_div = num(&o["lcdDiv"], 8.);
    if lcd && ["saiN", "saiR", "lcdDiv"].iter().all(|k| o[*k].is_null()) {
        let target = opt(&v["display"]["pixelClockHz"], 33e6);
        let mut best = f64::INFINITY;
        for scale in [2., 4., 8., 16.] {
            for mult in 2..=7 {
                let mult = mult as f64;
                let cand = if sai && src == "pllsai" {
                    n
                } else {
                    (target * mult * scale / input)
                        .round()
                        .min((432e6 / input).floor())
                        .max((100e6 / input).ceil())
                };
                let err = (cand * input / mult / scale - target).abs();
                if (50. ..=432.).contains(&cand) && err < best {
                    (best, n, rr, lcd_div) = (err, cand, mult, scale);
                }
            }
        }
    }
    let ext = num(&o["externalHz"], 12288000.);
    let iv = input * i_n;
    let sv = input * n;
    let mut result = json!({"small":small,"advanced":advanced,"lcd":lcd,"max":if small{84e6}else if advanced{180e6}else{168e6},"apb1":if advanced{45e6}else{42e6},"apb2":if advanced{90e6}else{84e6},
 "i2s":i2s,"sai":sai,"useI2s":(i2s&&i_src=="plli2s")||r["mco2"]=="plli2s"||(sai&&src=="plli2s"),
 "useSai":lcd||(sai&&src=="pllsai"),"external":(i2s&&i_src=="external")||(sai&&src=="external"),
 "i2sSource":i_src,"saiKey":key,"saiSource":src,"saiA":a,"saiB":b,"i2sN":i_n,"i2sR":i_r,"i2sQ":i_q,"i2sDiv":i_div});
    result.as_object_mut().unwrap().extend(json!({"saiN":n,"saiQ":q,"saiR":rr,"saiDiv":div,"lcdDiv":lcd_div,"externalHz":ext,"i2sVco":iv,"saiVco":sv,"rtcDiv":num(&o["rtcDiv"],8.),
 "i2sHz":if i_src=="external"{ext}else{iv/i_r},"saiHz":{"external":ext,"plli2s":iv/i_q/i_div,"pllsai":sv/q/div},"lcdHz":sv/rr/lcd_div,
 "mco2":val(&r["mco2"],"none"),"mco2Div":num(&r["mco2Div"],1.),"usb":active("USB_OTG_FS")||active("USB_OTG_HS")||active("USB"),"sdio":active("SDIO"),"rng":active("RNG")}).as_object().unwrap().clone());
    Ok(result)
}
