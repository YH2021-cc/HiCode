use super::*;

/// Names match the v1 project format, including the separate F0/F1 PREDIV.
pub fn fields(state: &V) -> Vec<(&'static str, &'static str, V, Vec<V>)> {
    let c = &state["clock"];
    let allowed = &state["clockAllowed"];
    let profile = &state["nativeClock"];
    let family = txt(&state["project"]["family"]);
    let f0 = family == "STM32F0";
    let f4 = family == "STM32F4";
    let mut fields = vec![];
    let mut add = |key, label, value: &V, opts: &V| {
        if !value.is_null() && !arr(opts).is_empty() {
            fields.push((key, label, value.clone(), arr(opts).to_vec()))
        }
    };
    add("source", "PLL Source", &c["source"], &profile["sources"]);
    if f4 {
        add("m", "PLL M", &c["pllM"], &allowed["m"]);
        add("n", "PLL N", &c["pllN"], &allowed["n"]);
        add("p", "PLL P", &c["pllP"], &allowed["p"]);
        add("q", "PLL Q", &c["pllQ"], &allowed["q"]);
    } else {
        add(
            "xtpre",
            "PREDIV",
            &c[if f0 { "pllM" } else { "xtpre" }],
            &profile["pre"],
        );
        add("n", "PLL Multiplier", &c["pllN"], &profile["mul"]);
    }
    add(
        "sysSource",
        "System Clock Source",
        &profile["sys"],
        &profile["sysChoices"],
    );
    add("ahbDiv", "AHB Prescaler", &c["ahbDiv"], &allowed["ahb"]);
    add("apb1Div", "APB1 Prescaler", &c["apb1Div"], &allowed["apb1"]);
    if !f0 {
        add("apb2Div", "APB2 Prescaler", &c["apb2Div"], &allowed["apb2"])
    }
    fields
}
pub fn diagram(s: &V) -> Div {
    let c = &s["clock"];
    let node = |name: &str, field: &str| {
        col()
            .flex_1()
            .items_center()
            .justify_center()
            .py_3()
            .bg(rgb(TINT))
            .rounded_lg()
            .child(note(name.to_owned()))
            .child(
                title(format!(
                    "{} MHz",
                    c[field].as_f64().unwrap_or_default() / 1e6
                ))
                .text_size(px(15.))
                .text_color(rgb(BLUE)),
            )
    };
    let arrow = || div().text_color(rgb(BLUE)).text_size(px(18.)).child("→");
    let mut buses = col()
        .flex_1()
        .child(node(&format!("APB1  ÷ {}", c["apb1Div"]), "pclk1"));
    if s["project"]["family"] != "STM32F0" {
        buses = buses.child(node(&format!("APB2  ÷ {}", c["apb2Div"]), "pclk2"))
    }
    let mut graph = row()
        .child(node("SYSCLK", "sysclk"))
        .child(arrow())
        .child(node(&format!("HCLK  ÷ {}", c["ahbDiv"]), "hclk"))
        .child(arrow())
        .child(buses);
    if s["nativeClock"]["sys"] == "PLL" {
        graph = row()
            .child(node(
                &format!("{} · PLL input", txt(&c["source"])),
                "inputHz",
            ))
            .child(arrow())
            .child(graph.w(relative(0.75)));
    }
    card()
        .flex_shrink_0()
        .child(graph)
        .child(branches::outputs(s))
}
