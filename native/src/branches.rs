use super::*;
type Field = (&'static str, &'static str, V, Vec<V>);
fn active(s: &V, id: &str) -> bool {
    if let Some(p) = arr(&s["peripherals"]).iter().find(|p| p["instance"] == id) {
        return p["active"] == true;
    }
    !matches!(txt(&s["objectConfigs"][id]["mode"]), "" | "Disabled")
}
fn range(min: u32, max: u32) -> V {
    V::Array((min..=max).map(|n| json!(n)).collect())
}
pub fn fields(s: &V) -> Vec<Field> {
    let profile = &s["nativeClock"];
    let b = &profile["branches"];
    let c = &s["clock"];
    let o = &s["clockOverrides"];
    let mut fields = Vec::new();
    let mut add = |key: &'static str, label: &'static str, default: V, opts: V| {
        let value = if !o[key].is_null() {
            o[key].clone()
        } else {
            default
        };
        fields.push((key, label, value, arr(&opts).to_vec()))
    };
    add("tickDiv", "SysTick Prescaler", json!(1), json!([1, 8]));
    match txt(&s["project"]["family"]) {
        "STM32F0" => {
            if b["usb"] == true && b["hsi48"] == true {
                add(
                    "usbSource",
                    "USB Source",
                    profile["usbSource"].clone(),
                    json!(["pll", "hsi48"]),
                )
            }
            if b["adc"] == true {
                add(
                    "adcSource",
                    "ADC Source",
                    json!("hsi14"),
                    json!(["hsi14", "pclk"]),
                );
                if o["adcSource"] == "pclk" {
                    add(
                        "adcDiv",
                        "ADC Prescaler",
                        c["adcDiv"].clone(),
                        json!([2, 4]),
                    )
                }
            }
            if b["i2c"] == true {
                add(
                    "i2c1Source",
                    "I2C1 Source",
                    json!("hsi"),
                    json!(["hsi", "sysclk"]),
                )
            }
            let lse = profile["lsePin"] == true;
            if b["cec"] == true && lse {
                add(
                    "cecSource",
                    "HDMI CEC Source",
                    json!("hsi"),
                    json!(["hsi", "lse"]),
                )
            }
            for (port, key, label) in [
                ("USART1", "usart1Source", "USART1 Source"),
                ("USART2", "usart2Source", "USART2 Source"),
                ("USART3", "usart3Source", "USART3 Source"),
            ] {
                if arr(&b["serial"])
                    .iter()
                    .any(|p| p["name"] == port && p["on"] == true)
                {
                    add(
                        key,
                        label,
                        json!("pclk"),
                        if lse {
                            json!(["pclk", "sysclk", "hsi", "lse"])
                        } else {
                            json!(["pclk", "sysclk", "hsi"])
                        },
                    )
                }
            }
        }
        "STM32F1" => {
            if ["ADC", "ADC1", "ADC2", "ADC3"]
                .iter()
                .any(|id| active(s, id))
            {
                add(
                    "adcDiv",
                    "ADC Prescaler",
                    c["adcDiv"].clone(),
                    json!([2, 4, 6, 8]),
                )
            }
            if b["usb"] == true && (active(s, "USB") || active(s, "USB_OTG_FS")) {
                add(
                    "usbDiv",
                    "USB Prescaler",
                    c["usbDiv"].clone(),
                    json!([1, 1.5]),
                )
            }
            if b["cl"] == true && c["source"] == "HSE" {
                add(
                    "prediv1Source",
                    "PREDIV1 Source",
                    json!("HSE"),
                    json!(["HSE", "PLL2"]),
                );
                for (port, key, label) in [
                    ("I2S2", "i2s2Source", "I2S2 Source"),
                    ("I2S3", "i2s3Source", "I2S3 Source"),
                ] {
                    if active(s, port) {
                        add(key, label, json!("sysclk"), json!(["sysclk", "pll3"]))
                    }
                }
                let mco = txt(&s["rcc"]["mco"]);
                let pll2 = o["prediv1Source"] == "PLL2" || mco == "pll2";
                let pll3 = mco.starts_with("pll3")
                    || (active(s, "I2S2") && o["i2s2Source"] == "pll3")
                    || (active(s, "I2S3") && o["i2s3Source"] == "pll3");
                if pll2 || pll3 {
                    add(
                        "pll3Prediv2",
                        "PREDIV2",
                        json!(c["hseHz"].as_u64().unwrap_or(8000000).div_ceil(5000000)),
                        range(1, 16),
                    )
                }
                let mul = json!([8, 9, 10, 11, 12, 13, 14, 16, 20]);
                if pll2 {
                    add("pll2Mul", "PLL2 Multiplier", json!(8), mul.clone())
                }
                if pll3 {
                    add("pll3Mul", "PLL3 Multiplier", json!(16), mul)
                }
            }
        }
        "STM32F4" => {
            let mut select = |key: &'static str, label: &'static str, opts: V| {
                add(key, label, b[key].clone(), opts)
            };
            if active(s, "RTC") && profile["rtcSource"] == "hse" {
                select("rtcDiv", "RTC HSE Prescaler", range(2, 31))
            }
            if b["i2s"] == true {
                select("i2sSource", "I2S Source", json!(["plli2s", "external"]))
            }
            if b["sai"] == true {
                for (key, label) in [("saiA", "SAI Block A"), ("saiB", "SAI Block B")] {
                    if b["saiKey"] == key {
                        select(key, label, json!(["plli2s", "pllsai", "external"]))
                    }
                }
            }
            if b["external"] == true {
                select("externalHz", "I2S_CKIN (Hz)", V::Null)
            }
            if b["useI2s"] == true {
                select("i2sN", "PLLI2S N", range(50, 432));
                if b["i2s"] == true && b["i2sSource"] == "plli2s" || b["mco2"] == "plli2s" {
                    select("i2sR", "PLLI2S R", range(2, 7))
                }
                if b["sai"] == true && b["saiSource"] == "plli2s" {
                    select("i2sQ", "PLLI2S Q", range(2, 15));
                    select("i2sDiv", "PLLI2S DivQ", range(1, 32))
                }
            }
            if b["useSai"] == true {
                select("saiN", "PLLSAI N", range(50, 432));
                if b["sai"] == true && b["saiSource"] == "pllsai" {
                    select("saiQ", "PLLSAI Q", range(2, 15));
                    select("saiDiv", "PLLSAI DivQ", range(1, 32))
                }
                if b["lcd"] == true {
                    select("saiR", "PLLSAI R", range(2, 7));
                    select("lcdDiv", "LTDC Prescaler", json!([2, 4, 8, 16]))
                }
            }
        }
        _ => {}
    }
    fields
}
pub fn rcc(s: &V) -> Vec<Field> {
    let b = &s["nativeClock"]["branches"];
    let r = &s["rcc"];
    let family = txt(&s["project"]["family"]);
    let mut rows = Vec::new();
    let mut add = |key: &'static str, label: &'static str, default: V, opts: V| {
        rows.push((
            key,
            label,
            if r[key].is_null() {
                default
            } else {
                r[key].clone()
            },
            arr(&opts).to_vec(),
        ))
    };
    let pin = |sig: &str| {
        arr(&s["pins"])
            .iter()
            .any(|p| arr(&p["candidates"]).iter().any(|v| v == sig))
    };
    add(
        "hse",
        "High Speed Clock",
        json!("off"),
        json!(["off", "on", "bypass"]),
    );
    if s["nativeClock"]["lsePin"] == true || r["lse"] == true {
        add("lse", "Low Speed Clock", json!(false), V::Null);
        if r["lse"] == true {
            add("lseBypass", "LSE Bypass", json!(false), V::Null)
        }
    }
    add("lsi", "LSI", json!(false), V::Null);
    if r["hse"] != "off" {
        add("css", "Clock Security System", json!(false), V::Null)
    }
    let f4 = family == "STM32F4";
    if pin(if f4 { "RCC_MCO_1" } else { "RCC_MCO" }) || (!r["mco"].is_null() && r["mco"] != "none")
    {
        let mut options = if f4 {
            vec!["none", "hsi", "hse", "pll", "lse"]
        } else {
            vec!["none", "sysclk", "hsi", "hse", "pll"]
        };
        if b["cl"] == true {
            options.extend(["pll2", "pll3", "pll3div2", "xt1"])
        }
        if family == "STM32F0" {
            options.extend(["lsi", "hsi14"]);
            if b["hsi48"] == true {
                options.push("hsi48")
            }
            if s["nativeClock"]["lsePin"] == true {
                options.push("lse")
            }
        }
        add("mco", "MCO Source", json!("none"), json!(options));
        if !r["mco"].is_null() && r["mco"] != "none" {
            if f4 {
                add("mcoDiv", "MCO1 Prescaler", json!(1), range(1, 5))
            }
            if family == "STM32F0" && b["mcoDiv"] == true {
                add(
                    "mcoDiv",
                    "MCO Prescaler",
                    json!(1),
                    json!([1, 2, 4, 8, 16, 32, 64, 128]),
                );
                if r["mco"] == "pll" {
                    add("mcoPllDiv", "MCO PLL Divider", json!(2), json!([1, 2]))
                }
            }
        }
    }
    if f4 && pin("RCC_MCO_2") {
        add(
            "mco2",
            "MCO2 Source",
            json!("none"),
            json!(["none", "sysclk", "plli2s", "hse", "pll"]),
        );
        if b["mco2"] != "none" {
            add("mco2Div", "MCO2 Prescaler", json!(1), range(1, 5))
        }
    }
    rows
}
pub fn rates(s: &V) -> Vec<(String, f64)> {
    let c = &s["clock"];
    let o = &s["clockOverrides"];
    let profile = &s["nativeClock"];
    let b = &profile["branches"];
    let f = txt(&s["project"]["family"]);
    let hz = |k: &str| c[k].as_f64().unwrap_or_default();
    let apb = hz("pclk1");
    let mut rates = vec![];
    let mut push = |name: &str, rate: f64| rates.push((name.to_string(), rate));
    push("SysTick", hz("hclk") / o["tickDiv"].as_f64().unwrap_or(1.));
    push(
        "APB1 Timer",
        apb * if hz("apb1Div") == 1. { 1. } else { 2. },
    );
    if f != "STM32F0" {
        push(
            "APB2 Timer",
            hz("pclk2") * if hz("apb2Div") == 1. { 1. } else { 2. },
        )
    }
    if active(s, "RTC") {
        push(
            "RTC",
            match txt(&profile["rtcSource"]) {
                "hse" => {
                    hz("hseHz")
                        / match f {
                            "STM32F4" => b["rtcDiv"].as_f64().unwrap_or(8.),
                            "STM32F0" => 32.,
                            _ => 128.,
                        }
                }
                "lsi" if f == "STM32F4" => 32000.,
                "lsi" => 40000.,
                _ => 32768.,
            },
        )
    }
    if active(s, "IWDG") {
        push("IWDG", if f == "STM32F4" { 32000. } else { 40000. })
    }
    let pll = hz("inputHz") * hz("pllN");
    match f {
        "STM32F0" => {
            if b["usb"] == true {
                push(
                    "USB",
                    if profile["usbSource"] == "hsi48" {
                        48e6
                    } else {
                        pll
                    },
                )
            }
            if b["adc"] == true {
                push(
                    "ADC",
                    if o["adcSource"] == "pclk" {
                        apb / hz("adcDiv")
                    } else {
                        14e6
                    },
                )
            }
            if b["i2c"] == true {
                push(
                    "I2C1",
                    if o["i2c1Source"] == "sysclk" {
                        hz("sysclk")
                    } else {
                        8e6
                    },
                )
            }
            for port in arr(&b["serial"]) {
                if port["on"] == true {
                    push(
                        txt(&port["name"]),
                        match txt(&port["source"]) {
                            "hsi" => 8e6,
                            "lse" => 32768.,
                            "sysclk" => hz("sysclk"),
                            _ => apb,
                        },
                    )
                }
            }
        }
        "STM32F1" => {
            if active(s, "USB") || active(s, "USB_OTG_FS") {
                push("USB", pll / hz("usbDiv"))
            }
            if ["ADC", "ADC1", "ADC2", "ADC3"].iter().any(|k| active(s, k)) {
                push("ADC", hz("pclk2") / hz("adcDiv"))
            }
            for (id, key) in [("I2S2", "i2s2Hz"), ("I2S3", "i2s3Hz")] {
                if active(s, id) {
                    push(id, hz(key))
                }
            }
        }
        "STM32F4" => {
            if b["usb"] == true || b["sdio"] == true || b["rng"] == true {
                push("PLL Q", pll / hz("pllM") / hz("pllQ"))
            }
            for (key, label, freq) in [("i2s", "I2S", "i2sHz"), ("lcd", "LTDC", "lcdHz")] {
                if b[key] == true {
                    push(label, b[freq].as_f64().unwrap_or_default())
                }
            }
            if b["sai"] == true {
                for (key, label) in [("saiA", "SAI A"), ("saiB", "SAI B")] {
                    if b["saiKey"] == key {
                        push(label, b["saiHz"][txt(&b[key])].as_f64().unwrap_or_default())
                    }
                }
            }
        }
        _ => {}
    }
    rates
}
pub fn outputs(s: &V) -> Div {
    let mut panel = col();
    for chunk in rates(s).chunks(5) {
        let mut line = row();
        for (label, hz) in chunk {
            let value = if *hz >= 1e6 {
                format!("{:.3} MHz", hz / 1e6)
            } else {
                format!("{:.3} kHz", hz / 1e3)
            };
            let bad = match label.as_str() {
                "USB" => (*hz - 48e6).abs() > 1.,
                "PLL Q" if s["nativeClock"]["branches"]["usb"] == true => (*hz - 48e6).abs() > 1.,
                "PLL Q" => *hz > 48e6,
                "ADC" => *hz > 14e6,
                _ => !hz.is_finite() || *hz <= 0.,
            };
            line = line.child(
                col()
                    .flex_1()
                    .rounded_md()
                    .bg(rgb(if bad { 0xfff1e9 } else { BG }))
                    .px_3()
                    .py_2()
                    .child(note(label.clone()))
                    .child(
                        div()
                            .text_color(rgb(if bad { 0xaf4514 } else { INK }))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(value),
                    ),
            )
        }
        panel = panel.child(line)
    }
    panel
}
#[cfg(test)]
mod tests {
    use super::{V, fields, json};
    fn keys(s: &V) -> Vec<&'static str> {
        fields(s).into_iter().map(|f| f.0).collect()
    }
    #[test]
    fn f4_aux_clock_visibility() {
        let mut s = json!({"project":{"family":"STM32F4"},"nativeClock":{"branches":{"lcd":true,"useSai":true,"sai":false}}});
        let k = keys(&s);
        assert!(k.contains(&"lcdDiv") && k.contains(&"saiN") && k.contains(&"saiR"));
        assert!(!k.contains(&"saiQ") && !k.contains(&"i2sR"));
        s["nativeClock"]["branches"] =
            json!({"sai":true,"saiKey":"saiA","saiSource":"pllsai","saiA":"pllsai","saiB":"external","external":true,"useSai":true});
        let k = keys(&s);
        assert!(k.contains(&"saiDiv") && k.contains(&"saiQ") && k.contains(&"externalHz"));
        assert!(!k.contains(&"lcdDiv"));
        assert!(k.contains(&"saiA") && !k.contains(&"saiB"));
    }
    #[test]
    fn connectivity_line_pll_sources() {
        let mut s = json!({"project":{"family":"STM32F1"},"nativeClock":{"branches":{"cl":true}},"clock":{"source":"HSE"},"clockOverrides":{"prediv1Source":"PLL2","i2s2Source":"pll3"},"peripherals":[{"instance":"I2S2","active":false}]});
        let k = keys(&s);
        assert!(k.contains(&"pll2Mul") && k.contains(&"pll3Prediv2") && !k.contains(&"pll3Mul"));
        s["peripherals"][0]["active"] = json!(true);
        assert!(keys(&s).contains(&"pll3Mul"));
        s["nativeClock"]["branches"]["cl"] = json!(false);
        assert!(!keys(&s).contains(&"pll2Mul"));
    }
}
