use super::controls::parameter_card;
use super::*;

impl HiCode {
    // These switches lock the editor only. They never erase routes or disable an IRQ.
    pub fn system_gate(&self, id: &str) -> Option<bool> {
        let active = match id {
            "RCC" => true,
            "GPIO" => arr(&self.state["pins"]).iter().any(|p| {
                p["extiMode"].is_string()
                    || !txt(&p["signal"]).is_empty()
                        && !["SYS_", "RCC_", "DEBUG_", "Debug_"]
                            .iter()
                            .any(|k| txt(&p["signal"]).starts_with(k))
            }),
            "EXTI" => arr(&self.state["pins"])
                .iter()
                .any(|p| p["extiMode"].is_string()),
            "DMA" => {
                !arr(&self.state["dmaMemory"]).is_empty()
                    || arr(&self.state["peripherals"])
                        .iter()
                        .any(|p| !arr(&p["dma"]).is_empty())
            }
            "NVIC" => {
                self.state["sys"]["systick"]["enabled"] == true
                    || arr(&self.state["nativeVectors"])
                        .iter()
                        .any(|r| r["core"] != true && (r["enabled"] == true || r["forced"] == true))
                    || arr(&self.state["pins"])
                        .iter()
                        .any(|p| p["extiMode"] == "interrupt")
                    || arr(&self.state["peripherals"])
                        .iter()
                        .any(|p| arr(&p["irqs"]).iter().any(|i| i["enabled"] == true))
            }
            _ => return None,
        };
        Some(self.system_gates.get(id).copied().unwrap_or(active))
    }
    pub fn system_request(&mut self, payload: V) {
        if payload["instance"] == "Debug" {
            self.debug_confirm = Some((payload, Instant::now()));
        } else {
            self.send("system-change", payload);
        }
    }

    pub fn debug_dialog(&self, start: Instant, cx: &mut Cx) -> Div {
        let t = art::ease(start.elapsed().as_secs_f32() / 0.17, 0., 0., 0.58, 1.);
        div().absolute().inset_0().occlude().bg(rgba(0x10213d66)).flex().items_center().justify_center().opacity(t)
            .child(card().w(px(470.*(0.985+t*0.015))).gap_4().shadow_lg()
            .child(title("切换调试接口？"))
            .child("切换后会释放当前调试引脚并重新分配新接口所需引脚。PA13/PA14 被释放后 SWD 将失效。")
            .child(row().child(gap()).child(self.button("debug-cancel","取消",false,Action::ConfirmDebug(false),cx))
            .child(self.primary("debug-confirm","确认切换",Action::ConfirmDebug(true),cx))))
    }

    fn system_row(&self, field: &V, cx: &mut Cx) -> Div {
        if field["pin"].is_string() {
            return row()
                .min_h(px(41.))
                .flex_shrink_0()
                .border_t_1()
                .border_color(rgb(LINE))
                .gap(px(10.))
                .px_3()
                .child(
                    div()
                        .w(relative(0.18))
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(show(&field["pin"])),
                )
                .child(div().w(relative(0.35)).child(show(&field["signal"])))
                .child(
                    div()
                        .flex_1()
                        .when(field["conflict"] == true, |s| s.text_color(rgb(0xc53b49)))
                        .child(show(&field["status"])),
                );
        }
        let label = txt(&field["label"]);
        if label.is_empty() {
            return note(show(&field["value"])).py_2();
        }
        let mut line = row()
            .w_full()
            .flex_shrink_0()
            .min_h(px(48.))
            .border_b_1()
            .border_color(rgb(LINE));
        if self.id == "RCC" {
            line = line.px_3().hover(|s| s.bg(rgb(0xf5f8fd)));
            line = line.child(controls::system_label(field).flex_1().min_w_0());
        } else {
            line = line.child(controls::system_label(field).w(relative(0.38)).pr_2());
        }
        if field["toggle"] == true {
            let on = field["value"] == "Enabled";
            let elapsed = self
                .switching
                .as_ref()
                .filter(|(k, _)| k == label && self.busy.is_none())
                .map_or(1., |(_, start)| start.elapsed().as_secs_f32());
            let pos = art::switch(elapsed.min(0.32));
            let thumb = if on { pos } else { 1. - pos };
            let fade = art::ease(elapsed / 0.24, 0.25, 0.1, 0.25, 1.);
            let color = art::mix(0xd5dfee, BLUE, if on { fade } else { 1. - fade });
            let track = div()
                .rounded_full()
                .w(px(32.))
                .h(px(18.))
                .bg(rgb(color))
                .child(
                    div()
                        .relative()
                        .top(px(2.))
                        .left(px(2. + 14. * thumb))
                        .size(px(14.))
                        .rounded_full()
                        .shadow_sm()
                        .bg(rgb(WHITE)),
                );
            if txt(&field["key"]).is_empty() {
                return line.child(track.opacity(0.5));
            }
            let request = json!({"instance":self.id,"key":label,"stack":label,"value":if on{"Disabled"}else{"Enabled"}});
            return line.child(
                self.button(
                    format!("toggle:{label}"),
                    "",
                    false,
                    Action::Request("system-change", request),
                    cx,
                )
                .px_0()
                .gap_0()
                .child(track),
            );
        }
        line.child(
            self.parameter_field(field, "system-change", None, cx)
                .when(self.id == "RCC", |s| {
                    s.w(relative(0.42)).min_w(px(200.)).flex_shrink_0()
                })
                .when(self.id != "RCC", |s| s.flex_1().min_w_0()),
        )
    }

    pub fn extra_parameters(&self, p: &V, cx: &mut Cx) -> Div {
        let fields = arr(&p["special"]);
        let mut panel = card().gap_1().flex_shrink_0();
        if self.id == "LTDC" {
            let hz = self.state["nativeClock"]["branches"]["lcdHz"]
                .as_f64()
                .unwrap_or_default();
            panel = panel.child(note(format!("Actual Pixel Clock  ·  {:.3} MHz", hz / 1e6)));
        }
        if fields.is_empty() {
            panel = panel.child(note("No additional parameters."));
        } else {
            for f in fields {
                panel = panel.child(self.system_row(f, cx));
            }
        }
        col()
            .flex_1()
            .min_h_0()
            .child(scroll(format!("extra-{}", self.id)).child(panel))
    }

    pub fn system_settings(&self, p: &V, mut tabs: Option<Div>, cx: &mut Cx) -> Div {
        let model = &p["system"];
        let mut content = col().gap_3().flex_shrink_0().min_w_0();
        match self.id.as_str() {
            "RCC" => {
                for (index, g) in arr(&model[self.tab]).iter().enumerate() {
                    let name = show(&g["title"]);
                    let key = format!("rcc:{name}");
                    let fold = g["foldable"] == true;
                    let (opened, progress) = if fold {
                        self.group_state(&key)
                    } else {
                        (true, 1.)
                    };
                    let mut panel = if fold {
                        card().gap_1().child(
                            self.button(key.clone(), name, false, Action::Group(key), cx)
                                .justify_start()
                                .font_weight(FontWeight::SEMIBOLD)
                                .px_1()
                                .child(gap())
                                .child(
                                    note(if opened { "−" } else { "+" })
                                        .text_color(rgb(BLUE))
                                        .mr_2()
                                        .text_size(px(18.)),
                                ),
                        )
                    } else {
                        parameter_card(name, "").gap_1()
                    };
                    let mut rows = col().gap_0().flex_shrink_0();
                    for f in arr(&g["fields"]) {
                        rows = rows.child(self.system_row(f, cx));
                    }
                    if fold {
                        rows = rows
                            .h(px(progress * 48. * arr(&g["fields"]).len() as f32))
                            .overflow_hidden()
                            .opacity(progress);
                    }
                    panel = panel.child(rows);
                    content = content.child(if index == 0 {
                        panel
                    } else {
                        self.memory_view.arrive(panel)
                    });
                    if index == 0 {
                        if let Some(tabs) = tabs.take() {
                            content = content.child(title("Configuration")).child(tabs);
                        }
                    }
                }
            }
            "EXTI" => {
                let bus = if self.state["project"]["family"] == "STM32F1" {
                    "AFIO"
                } else {
                    "SYSCFG"
                };
                let mut panel = parameter_card("External Interrupts", "System Core").child(note(
                    format!("{bus} 将 EXTI0–15 映射到 GPIO。每条线只能选择一个引脚。"),
                ));
                let mut head = row()
                    .h(px(34.))
                    .bg(rgb(BG))
                    .rounded_md()
                    .px_2()
                    .child(note("EXTI Line").w(px(82.)));
                for label in ["GPIO Pin", "Mode", "Trigger"] {
                    head = head.child(note(label).flex_1());
                }
                panel = panel.child(head);
                for (index, fields) in arr(model).iter().enumerate() {
                    let mut line = row().h(px(40.)).px_2().flex_shrink_0().child(
                        div()
                            .w(px(82.))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(format!("EXTI{index}")),
                    );
                    for f in arr(fields) {
                        line = line.child(
                            self.parameter_field(f, "system-change", None, cx)
                                .min_w_0()
                                .flex_1(),
                        );
                    }
                    panel = panel.child(line);
                }
                content = content.child(panel);
            }
            _ => {
                let mut panel = parameter_card(self.id.clone(), "System Core");
                if self.id == "Debug" {
                    panel = panel.child(note("切换调试接口会自动释放旧引脚，分配新接口所需引脚。"));
                }
                for f in arr(model) {
                    panel = panel.child(self.system_row(f, cx));
                }
                if self.id == "Debug" {
                    let pins = arr(&self.state["pins"])
                        .iter()
                        .filter(|p| owns_signal("Debug", txt(&p["signal"])))
                        .map(|p| format!("{} · {}", txt(&p["name"]), txt(&p["signal"])))
                        .collect::<Vec<_>>();
                    if !pins.is_empty() {
                        panel = panel.child(note(pins.join("     ")));
                    }
                }
                content = content.child(panel);
            }
        }
        col()
            .flex_1()
            .min_h_0()
            .child(scroll(format!("system-{}", self.id)).child(content))
    }
}
