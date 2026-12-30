use super::controls::parameter_card;
use super::*;

fn cells(items: &[String]) -> Div {
    if items.len() != 8 {
        return items.iter().fold(row().w_full().gap_0().px_2(), |r, s| {
            r.child(div().flex_1().min_w_0().pr_1().truncate().child(s.clone()))
        });
    }
    // Match the original GPIO grid: two fixed ends and six fractional tracks.
    let tracks = [1.1, 0.8, 1.1, 1.45, 0.9, 0.9];
    items
        .iter()
        .enumerate()
        .fold(row().w_full().px(px(10.)), |r, (i, s)| {
            let cell = div().min_w_0().truncate();
            let cell = match i {
                0 => cell.w(px(72.)).flex_shrink_0(),
                7 => cell.w(px(58.)).flex_shrink_0().text_center(),
                _ => cell.flex_1().flex_grow(tracks[i - 1]),
            };
            r.child(cell.child(s.clone()))
        })
}

impl HiCode {
    pub fn camera_settings(&self, model: &V, pane: usize, wide: bool, cx: &mut Cx) -> Div {
        let mut panel = col().gap_3().flex_shrink_0().child(
            parameter_card(
                if pane == 2 {
                    "GPIO Settings"
                } else {
                    "Parameter Settings"
                },
                "DCMI",
            )
            .child(note(if pane == 2 {
                "DCMI 实际使用引脚".to_owned()
            } else {
                show(&model["messages"][0])
            })),
        );
        if pane == 2 {
            let mut table = parameter_card("DCMI GPIO", "按当前模式显示实际使用的信号").child(
                cells(&["Signal", "Pin", "Mode", "AF", "Status"].map(str::to_owned))
                    .bg(rgb(BG))
                    .h(px(34.)),
            );
            for signal in arr(&model["signals"]) {
                let p = arr(&self.state["pins"])
                    .iter()
                    .find(|p| p["signal"] == *signal)
                    .unwrap_or(&V::Null);
                table = table.child(
                    cells(&[
                        show(signal),
                        show(&p["name"]),
                        show(&p["mode"]).to_uppercase(),
                        show(&p["af"]),
                        if p.is_null() { "未分配" } else { "OK" }.into(),
                    ])
                    .h(px(34.))
                    .border_b_1()
                    .border_color(rgb(LINE)),
                );
            }
            panel = panel.child(table);
        } else {
            for chunk in arr(&model["metrics"]).chunks(if wide { 4 } else { 2 }) {
                let mut line = row();
                for entry in chunk {
                    line = line.child(
                        card()
                            .flex_1()
                            .min_w_0()
                            .gap_1()
                            .p_3()
                            .child(note(show(&entry[0])))
                            .child(
                                div()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(show(&entry[1])),
                            ),
                    );
                }
                panel = panel.child(line);
            }
            for g in arr(&model["groups"]) {
                let mut group = parameter_card(show(&g["title"]), txt(&g["detail"]));
                let cols = if wide && arr(&g["fields"]).len() > 1 {
                    2
                } else {
                    1
                };
                for pair in arr(&g["fields"]).chunks(cols) {
                    let mut line = row().gap_4();
                    for field in pair {
                        line = line.child(
                            self.parameter_field(field, "memory-change", None, cx)
                                .min_w_0()
                                .flex_1(),
                        );
                    }
                    if pair.len() < cols {
                        line = line.child(gap());
                    }
                    group = group.child(line);
                }
                panel = panel.child(group);
            }
            panel = panel.child(note(format!("说明  {}", txt(&model["messages"][1]))).p_2());
        }
        col()
            .flex_1()
            .min_h_0()
            .child(scroll(format!("camera-{pane}")).child(panel))
    }

    pub fn memory_strip(&self, banks: &[V], width: f32, cx: &mut Cx) -> Div {
        let item = ((width - 8.) / banks.len() as f32).clamp(112., 147.);
        let (index, from, start) = self.section;
        let offset = Self::tween(start, from, index as f32);
        let mut strip = row()
            .relative()
            .gap_0()
            .p_1()
            .bg(rgb(WHITE))
            .rounded_lg()
            .id("bank-strip")
            .overflow_x_scroll()
            .min_w_0()
            .w_full()
            .child(
                div()
                    .absolute()
                    .top(px(4.))
                    .left(px(4. + offset * item))
                    .h(px(34.))
                    .w(px(item))
                    .rounded_md()
                    .bg(rgb(TINT)),
            );
        for (i, bank) in banks.iter().enumerate() {
            strip = strip.child(
                self.button(
                    format!("bank-{i}"),
                    show(&bank["label"]),
                    i == index,
                    Action::Section(i),
                    cx,
                )
                .w(px(item))
                .px_1()
                .text_size(px(12.))
                .bg(transparent_black()),
            );
        }
        row().min_w_0().flex_shrink_0().child(strip)
    }

    pub fn memory_gpio(&self, cx: &mut Cx) -> Div {
        const ROW: f32 = 33.;
        const GROUP: f32 = 31.;
        const HEAD: f32 = 32.;
        let group = self.memory_view.group;
        let f1 = self.state["project"]["family"] == "STM32F1";
        let mut groups: Vec<(&str, Vec<&V>)> = Vec::new();
        let mut count = 0;
        for pin in arr(&self.state["pins"]) {
            let signal = txt(&pin["signal"]);
            let linked = owns_signal(&self.id, signal)
                || (self.id == "DAC" && pin["label"] == "DAC_EXTI9")
                || (self.id == "ETH" && pin["label"] == "ETH_PHY_RESET");
            if signal.is_empty() || (self.id != "GPIO" && !linked) {
                continue;
            }
            let name = if group == 2 {
                ""
            } else {
                signal.split('_').next().unwrap_or(signal)
            };
            if let Some((_, items)) = groups.iter_mut().find(|(k, _)| *k == name) {
                items.push(pin);
            } else {
                groups.push((name, vec![pin]));
            }
            count += 1;
        }
        let group_count = groups.len();
        let mut list = scroll("external-memory-pins").gap_0();
        for (name, pins) in groups {
            let key = format!("gpio:{}:{name}", self.id);
            let (open, t) = if group == 0 {
                self.group_state(&key)
            } else {
                (true, 1.)
            };
            if group != 2 {
                list = list.child(
                    self.button(
                        key.clone(),
                        format!("{}  {}", if open { "⌄" } else { "›" }, name),
                        false,
                        Action::Group(key),
                        cx,
                    )
                    .justify_start()
                    .h(px(GROUP))
                    .rounded_none()
                    .border_t_1()
                    .border_color(rgb(LINE))
                    .text_size(px(11.5))
                    .child(gap())
                    .child(note(pins.len().to_string()))
                    .bg(rgb(BG))
                    .w_full()
                    .flex_shrink_0(),
                );
            }
            let mut rows = col()
                .gap_0()
                .h(px(t * ROW * pins.len() as f32))
                .overflow_hidden()
                .flex_shrink_0();
            for p in pins {
                let name = show(&p["name"]);
                rows = rows.child(
                    self.button(
                        format!("memory-pin-{name}"),
                        "",
                        self.memory_view.pin == name,
                        Action::MemoryPin(name.clone()),
                        cx,
                    )
                    .px_0()
                    .w_full()
                    .h(px(ROW))
                    .rounded_none()
                    .border_t_1()
                    .border_color(rgb(LINE))
                    .flex_shrink_0()
                    .text_size(px(11.5))
                    .child(cells(&[
                        name,
                        show(&p["signal"]),
                        describe("init", p, f1),
                        describe(mode_key(p), p, f1),
                        describe("pull", p, f1),
                        describe("speed", p, f1),
                        txt(&p["label"]).into(),
                        "☑".into(),
                    ])),
                );
            }
            list = list.child(rows);
        }
        let table_height = (count as f32 * ROW
            + if group == 2 {
                0.
            } else {
                group_count as f32 * GROUP
            })
            + HEAD
            + 2.;
        col()
            .gap(px(22.))
            .min_h_0()
            .flex_1()
            .child(
                row()
                    .flex_shrink_0()
                    .child(div().child(self.field(
                        "GPIO Settings",
                        json!(GROUPS[group]),
                        arr(&json!(GROUPS)).to_vec(),
                        "memory-group",
                        json!({}),
                        "",
                        cx,
                    )))
                    .child(note(format!(
                        "{} {}",
                        count,
                        if count == 1 { "pin" } else { "pins" }
                    ))),
            )
            .child(
                div()
                    .id("gpio-columns")
                    .overflow_x_scroll()
                    .min_h_0()
                    .h(px(table_height))
                    .child(
                        col()
                            .min_w(px(860.))
                            .w_full()
                            .h_full()
                            .gap_0()
                            .min_h_0()
                            .bg(rgb(WHITE))
                            .border_1()
                            .border_color(rgb(LINE))
                            .rounded_lg()
                            .overflow_hidden()
                            .child(
                                cells(
                                    &[
                                        "Pin Name",
                                        "Signal on Pin",
                                        "GPIO output level",
                                        "GPIO mode",
                                        "GPIO Pull-up/Pull-down",
                                        "Maximum output speed",
                                        "User Label",
                                        "Modified",
                                    ]
                                    .map(str::to_owned),
                                )
                                .h(px(HEAD))
                                .flex_shrink_0()
                                .text_size(px(11.5))
                                .bg(rgb(BG)),
                            )
                            .child(list),
                    ),
            )
    }

    pub fn memory_dialog(&self, cx: &mut Cx) -> Option<Div> {
        let view = &self.memory_view;
        let p = arr(&self.state["pins"])
            .iter()
            .find(|p| p["name"] == view.pin)?;
        let f1 = self.state["project"]["family"] == "STM32F1";
        let mut edits = card().shadow_lg().w(px(560.)).gap_2().child(
            row()
                .child(title(view.pin.clone()))
                .child(note(show(&p["signal"])))
                .child(gap())
                .child(self.button(
                    "memory-close",
                    "×",
                    false,
                    Action::MemoryPin(String::new()),
                    cx,
                )),
        );
        for (key, label) in [
            ("init", "GPIO output level"),
            (mode_key(p), "GPIO mode"),
            ("pull", "GPIO Pull-up/Pull-down"),
            ("speed", "Maximum output speed"),
        ] {
            if key == "pull" {
                edits = edits.child(
                    row()
                        .px_2()
                        .h(px(36.))
                        .child(div().w(px(210.)).child("5V Tolerant"))
                        .child(note(match p["ft"].as_bool() {
                            Some(true) => "Yes",
                            Some(false) => "No",
                            _ => "Unknown",
                        })),
                );
            }
            if p["mode"] == "analog" && matches!(key, "pull" | "speed") {
                continue;
            }
            if peripherals::fixed_gpio(p, key, f1).is_some()
                || key == "mode"
                || (key == "init" && p["mode"] != "gpio-out")
            {
                edits = edits.child(
                    row()
                        .px_2()
                        .h(px(36.))
                        .child(div().w(px(210.)).child(label))
                        .child(note(describe(key, p, f1))),
                );
                continue;
            }
            let choices = options(key, f1);
            edits = edits.child(self.field(
                label,
                json!(describe(key, p, f1)),
                choices.iter().map(|(_, label)| json!(label)).collect(),
                "memory-attr",
                json!({"pin":view.pin,"key":key}),
                key,
                cx,
            ));
        }
        edits = edits.child(self.field(
            "User Label",
            json!(txt(&p["label"])),
            vec![],
            "set-label",
            json!({"pin":view.pin,"label":""}),
            "/label",
            cx,
        ));
        let k = art::ease(view.start.elapsed().as_secs_f32() / 0.17, 0., 0., 0.58, 1.);
        let t = if view.closing { 1. - k } else { k };
        Some(
            div()
                .absolute()
                .inset_0()
                .occlude()
                .bg(rgba(0x10213d66))
                .flex()
                .items_center()
                .justify_center()
                .opacity(t)
                .child(edits.w(px(560. * (0.985 + t * 0.015)))),
        )
    }
}

pub const GROUPS: [&str; 3] = ["Group By Peripherals", "Expand Peripherals", "Show All"];

pub struct View {
    pub pin: String,
    pub group: usize,
    pub arrival: Instant,
    pub start: Instant,
    pub closing: bool,
}
impl Default for View {
    fn default() -> Self {
        Self {
            pin: String::new(),
            group: 0,
            arrival: Instant::now(),
            start: Instant::now(),
            closing: false,
        }
    }
}
impl View {
    pub fn select(&mut self, pin: String) {
        self.closing = pin.is_empty();
        if !self.closing {
            self.pin = pin;
        }
        self.start = Instant::now();
    }
    pub fn arrive(&self, pane: Div) -> Div {
        let t = art::ease(
            self.arrival.elapsed().as_secs_f32() / 0.21,
            0.,
            0.,
            0.58,
            1.,
        );
        pane.relative().top(px(5. * (1. - t))).opacity(t)
    }
    pub fn moving(&mut self) -> bool {
        if self.arrival.elapsed().as_millis() < 225 {
            return true;
        }
        if self.pin.is_empty() {
            return false;
        }
        if self.start.elapsed().as_millis() < 195 {
            return true;
        }
        if self.closing {
            self.pin.clear();
            self.closing = false;
        }
        false
    }
}
pub fn options(key: &str, f1: bool) -> &'static [(&'static str, &'static str)] {
    match key {
        "init" => &[("low", "Low"), ("high", "High")],
        "output" => &[
            ("pushpull", "Output Push Pull"),
            ("opendrain", "Output Open Drain"),
        ],
        "exti" => &[
            (
                "interrupt:rising",
                "External Interrupt Mode with Rising edge trigger detection",
            ),
            (
                "interrupt:falling",
                "External Interrupt Mode with Falling edge trigger detection",
            ),
            (
                "interrupt:both",
                "External Interrupt Mode with Rising/Falling edge trigger detection",
            ),
            (
                "event:rising",
                "External Event Mode with Rising edge trigger detection",
            ),
            (
                "event:falling",
                "External Event Mode with Falling edge trigger detection",
            ),
            (
                "event:both",
                "External Event Mode with Rising/Falling edge trigger detection",
            ),
        ],
        "otype" => &[
            ("pushpull", "Alternate Function Push Pull"),
            ("opendrain", "Alternate Function Open Drain"),
        ],
        "speed" if f1 => &[
            ("low", "Low (2 MHz)"),
            ("medium", "Medium (10 MHz)"),
            ("high", "High (50 MHz)"),
        ],
        "speed" => &[
            ("low", "Low (2 MHz)"),
            ("medium", "Medium (25 MHz)"),
            ("high", "High (50 MHz)"),
            ("veryhigh", "Very High (100 MHz)"),
        ],
        _ => &[
            ("none", "No pull-up and no pull-down"),
            ("up", "Pull-up"),
            ("down", "Pull-down"),
        ],
    }
}
fn mode_key(p: &V) -> &'static str {
    if p["extiMode"].is_string() {
        return "exti";
    }
    match txt(&p["mode"]) {
        "af" => "otype",
        "gpio-out" => "output",
        _ => "mode",
    }
}
fn describe(key: &str, p: &V, f1: bool) -> String {
    if let Some(fixed) = peripherals::fixed_gpio(p, key, f1) {
        return match (key, fixed) {
            ("otype", "Open Drain") => "Alternate Function Open Drain",
            ("otype", "Push Pull") => "Alternate Function Push Pull",
            ("pull", "None") => "No pull-up and no pull-down",
            _ => fixed,
        }
        .into();
    }
    let value = match key {
        "mode" => {
            return match txt(&p["mode"]) {
                "analog" => "Analog",
                "gpio-in" => "Input",
                _ => "Reset_State",
            }
            .into();
        }
        "init" if p["mode"] != "gpio-out" => return "n/a".into(),
        "pull" | "speed" if p["mode"] == "analog" => return "n/a".into(),
        "init" => p["init"].as_str().unwrap_or("high").into(),
        "exti" => format!(
            "{}:{}",
            txt(&p["extiMode"]),
            p["extiEdge"].as_str().unwrap_or("rising")
        ),
        "output" | "otype" => p["otype"].as_str().unwrap_or("pushpull").into(),
        _ => show(&p[key]),
    };
    options(key, f1)
        .iter()
        .find(|(v, _)| *v == value)
        .map(|(_, label)| label.to_string())
        .unwrap_or(value)
}
