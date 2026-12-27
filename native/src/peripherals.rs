use super::*;

// Only expose electrical properties that the peripheral GPIO initializer can apply.
pub fn fixed_gpio(pin: &V, key: &str, f1: bool) -> Option<&'static str> {
    let signal = txt(&pin["signal"]);
    if signal.starts_with("ETH_") {
        let input = f1 && (signal.starts_with("ETH_RX")
            || signal.starts_with("ETH_CRS")
            || matches!(signal, "ETH_REF_CLK" | "ETH_TX_CLK" | "ETH_COL"));
        return match key {
            "otype" if input => Some("Input"),
            "otype" => Some("Push Pull"),
            "speed" if input => Some("Not applicable"),
            "pull" if f1 && !input => Some("None"),
            _ => None,
        };
    }
    if signal.starts_with("SDIO_") {
        return match key {
            "otype" => Some("Push Pull"),
            "pull" if f1 => Some("None"),
            _ => None,
        };
    }
    if signal.starts_with("TSC_G") {
        return match key {
            "otype" if pin["otype"] == "opendrain" => Some("Open Drain"),
            "otype" => Some("Push Pull"),
            "pull" => Some("None"),
            _ => None,
        };
    }
    if signal == "CEC" {
        return match key {
            "otype" => Some("Open Drain"),
            "pull" if f1 => Some("None"),
            "speed" if f1 => Some("2 MHz"),
            _ => None,
        };
    }
    if (signal.starts_with("DAC") && signal.contains("_OUT"))
        || (signal.starts_with("COMP") && signal.contains("_IN"))
    {
        return Some(match key {
            "pull" => "None",
            "otype" => "Analog",
            _ => "Not applicable",
        });
    }
    if !signal.starts_with("I2C") {
        return None;
    }
    match key {
        "otype" if f1 && signal.ends_with("_SMBA") => Some("Input"),
        "otype" => Some("Open Drain"),
        "pull" if f1 => Some("None"),
        _ => None,
    }
}

// Restrict channel editors to signals that actually appear on this package.
pub fn timer_fields(state: &V, id: &str, params: &V) -> V {
    let mut fields = json!({"prescaler":0,"counterPeriod":0,"autoReloadPreload":false});
    if matches!(id, "TIM6" | "TIM7") {
        return fields;
    }
    fields["clockDivision"] = json!(["1", "2", "4"]);
    fields["onePulse"] = json!(false);
    if matches!(id, "TIM1" | "TIM2" | "TIM3" | "TIM4" | "TIM5" | "TIM8") {
        fields["counterMode"] = json!(["up", "down", "center1", "center2", "center3"]);
    }
    if matches!(id, "TIM1" | "TIM8" | "TIM15" | "TIM16" | "TIM17") {
        fields["repetitionCounter"] = json!(0)
    }
    for n in 1..=4 {
        let signal = format!("{id}_CH{n}");
        if !arr(&state["pins"])
            .iter()
            .any(|pin| arr(&pin["candidates"]).iter().any(|s| s == &signal))
        {
            continue;
        }
        let key = |suffix: &str| format!("ch{n}{suffix}");
        fields[key("Mode")] = json!(["disable", "pwm", "output", "input"]);
        match txt(&params[key("Mode")]) {
            "input" => {
                fields[key("InputFilter")] = json!(0);
                fields[key("InputPrescaler")] = json!(["div1", "div2", "div4", "div8"]);
            }
            "output" | "pwm" => {
                fields[key("Compare")] = json!(["pwm1", "pwm2", "active", "inactive", "toggle"]);
                fields[key("Pulse")] = json!(0);
                fields[key("Preload")] = json!(false);
                fields[key("Polarity")] = json!(["high", "low"]);
                fields[key("FastMode")] = json!(false);
            }
            _ => {}
        }
    }
    fields
}
pub fn group(id: &str, key: &str) -> (u8, &'static str) {
    if id.starts_with("TIM") {
        return match key.get(..3) {
            Some("ch1") => (1, "Channel 1"),
            Some("ch2") => (2, "Channel 2"),
            Some("ch3") => (3, "Channel 3"),
            Some("ch4") => (4, "Channel 4"),
            _ => (0, "Time Base"),
        };
    }
    if id.starts_with("USB")
        && matches!(key, "vid" | "pid" | "product" | "manufacturer" | "maxPower")
    {
        return (1, "Device Descriptor");
    }
    if key.starts_with("alarm") {
        return (2, "Alarm");
    }
    if matches!(key, "flowControl" | "overSampling" | "dataDirection") {
        return (1, "Advanced Parameters");
    }
    (0, "Basic Parameters")
}
pub fn label(key: &str) -> String {
    let mut out = String::new();
    for (i, ch) in key.chars().enumerate() {
        if i > 0 && ch.is_uppercase() {
            out.push(' ')
        }
        if i == 0 {
            out.push(ch.to_ascii_uppercase())
        } else {
            out.push(ch)
        }
    }
    match key {
        "bs1" => "Bit Segment 1".into(),
        "bs2" => "Bit Segment 2".into(),
        "sjw" => "Resynchronization Jump Width".into(),
        "abom" => "Automatic Bus-Off Management".into(),
        "awum" => "Automatic Wake-Up".into(),
        "nart" => "No Automatic Retransmission".into(),
        "ttcm" => "Time Triggered Communication".into(),
        "txfrq" => "Transmit FIFO Priority".into(),
        "rflm" => "Receive FIFO Locked".into(),
        "cpol" => "Clock Polarity".into(),
        "cpha" => "Clock Phase".into(),
        "usbClass" => "USB Class".into(),
        "vid" => "Vendor ID".into(),
        "pid" => "Product ID".into(),
        _ => out,
    }
}
pub fn bounds(state: &V, id: &str, p: &V, key: &str) -> Option<(u64, u64)> {
    let spec = &p["paramSpecs"][key];
    if let Some(max) = spec["max"].as_u64() {
        return Some((spec["min"].as_u64().unwrap_or(0), max));
    }
    let range = match key {
        "prescaler" if id.starts_with("TIM") => (0, 65535),
        "phyAddress" => (0, 31),
        "ownAddress" if id.contains("CEC") => (0, 15),
        "ctph" | "ctpl" if id == "TSC" => (2, 16),
        "pgpsc" if id == "TSC" => (1, 8),
        "mcv" if id == "TSC" => (0, 7),
        "ssd" if id == "TSC" => (0, 127),
        "bs1" => (1, 16),
        "bs2" => (1, 8),
        "sjw" => (1, 4),
        _ if key == "counterPeriod" || key.ends_with("Pulse") => {
            let wide = (id == "TIM2" && state["project"]["family"] == "STM32F0")
                || (matches!(id, "TIM2" | "TIM5") && state["project"]["family"] == "STM32F4");
            (0, if wide { u32::MAX as u64 } else { 65535 })
        }
        "repetitionCounter" => (0, 255),
        _ if key.ends_with("InputFilter") => (0, 15),
        _ => return None,
    };
    Some(range)
}
pub fn metrics(s: &V, id: &str, p: &V) -> Option<Div> {
    let n = |k: &str, def: f64| p[k].as_f64().unwrap_or(def);
    let clk = &s["clock"];
    let apb = clk["pclk1"].as_f64()?;
    let mut stats = vec![];
    if id.starts_with("TIM") && s["clockOverrides"]["timpre"] != true {
        let bus2 = matches!(
            id,
            "TIM1" | "TIM8" | "TIM9" | "TIM10" | "TIM11" | "TIM15" | "TIM16" | "TIM17"
        ) && s["project"]["family"] != "STM32F0";
        let hz = if bus2 { clk["pclk2"].as_f64()? } else { apb };
        let mult = if clk[if bus2 { "apb2Div" } else { "apb1Div" }]
            .as_u64()
            .unwrap_or(1)
            > 1
        {
            2.
        } else {
            1.
        };
        let timer = hz * mult;
        stats.push(("APB Timer Clock", format!("{} MHz", timer / 1e6)));
        if matches!(txt(&p["clockSource"]), "" | "internal")
            && matches!(txt(&p["encoderMode"]), "" | "disable")
        {
            stats.push((
                "Counter Clock",
                format!("{:.2} Hz", timer / (n("prescaler", 0.) + 1.)),
            ));
        }
    } else {
        return None;
    }
    let mut bar = row().flex_shrink_0().p_3().rounded_lg().bg(rgb(TINT));
    for (k, v) in stats {
        bar = bar.child(
            col()
                .flex_1()
                .child(note(k))
                .child(title(v).text_color(rgb(BLUE))),
        )
    }
    Some(bar)
}
#[cfg(test)]
mod tests {
    use super::{bounds, json, timer_fields};
    #[test]
    fn channels_follow_bonded_pins() {
        let s = json!({"pins":[{"candidates":["TIM3_CH2","TIM3_CH3N"]}]});
        let f = timer_fields(&s, "TIM3", &json!({"ch2Mode":"pwm"}));
        assert!(f["ch2Pulse"].is_number());
        assert!(f["ch1Mode"].is_null() && f["ch3Mode"].is_null());
        assert!(timer_fields(&s, "TIM6", &json!({}))["counterMode"].is_null());
    }
    #[test]
    fn period_width() {
        for (family, id, max) in [
            ("STM32F1", "TIM2", 65535),
            ("STM32F0", "TIM2", 4294967295u64),
            ("STM32F4", "TIM5", 4294967295u64),
            ("STM32F4", "TIM3", 65535),
        ] {
            assert_eq!(
                bounds(
                    &json!({"project":{"family":family}}),
                    id,
                    &json!({}),
                    "counterPeriod"
                ),
                Some((0, max))
            )
        }
    }
}
