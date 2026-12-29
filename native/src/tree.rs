use super::*;
use gpui::prelude::FluentBuilder;
pub struct Tree {
    scene: V,
    wires: Option<std::sync::Arc<Image>>,
    pub start: Instant,
    from: f32,
    scale: f32,
}
impl Default for Tree {
    fn default() -> Self {
        Self {
            scene: V::Null,
            wires: None,
            start: Instant::now(),
            from: 1.,
            scale: 1.,
        }
    }
}
impl Tree {
    pub fn load(&mut self, mut scene: V) {
        if let V::String(svg) = scene["svg"].take() {
            self.wires = Some(art::picture(svg.into_bytes()))
        }
        self.scene = scene
    }
    fn current(&self) -> f32 {
        HiCode::tween(self.start, self.from, self.scale)
    }
    pub fn zoom(&mut self, z: f32) {
        self.from = self.current();
        self.start = Instant::now();
        self.scale = if z == 0. {
            1.
        } else {
            (self.scale + z).clamp(0.5, 2.5)
        }
    }
}
fn number(v: &V) -> f32 {
    v.as_f64().unwrap_or_default() as f32
}
fn frequency(name: &str, hz: u64, index: usize) -> Action {
    let (op, payload, path) = match name {
        "HSE" => ("set-hse-frequency", json!({"freqHz":hz}), "/freqHz"),
        "I2S_CKIN" => ("clock-change", json!({"index":index,"value":hz}), "/value"),
        _ => ("target-hclk", json!({"hz":hz}), "/hz"),
    };
    Action::Edit(Edit {
        anchor: Default::default(),
        label: format!("{name} (Hz)"),
        input: hz.to_string(),
        values: vec![],
        op,
        payload,
        path: path.into(),
        is_num: true,
        bounds: Some((
            1,
            if name == "I2S_CKIN" {
                192_000_000
            } else {
                500_000_000
            },
        )),
    })
}
impl HiCode {
    pub fn clock_tree(&self, w: &Window, cx: &mut Cx) -> Div {
        let c = &self.state["clock"];
        let mhz = |k: &str| number(&c[k]) / 1e6;
        let bar = row()
            .px_4()
            .py_2()
            .border_b_1()
            .border_color(rgb(LINE))
            .child(icon("cpu", 18.))
            .child(title(show(&self.state["project"]["deviceName"])).text_size(px(14.)))
            .child(self.button(
                "hclk",
                format!("目标 HCLK  {} MHz", mhz("hclk")),
                true,
                frequency("HCLK", c["hclk"].as_u64().unwrap_or_default(), 0),
                cx,
            ))
            .child(self.button(
                "clock-lock",
                if self.tree.scene["lockedHz"].as_u64().unwrap_or(0) > 0 {
                    "解除锁定"
                } else {
                    "锁定 HCLK"
                },
                self.tree.scene["lockedHz"].as_u64().unwrap_or(0) > 0,
                Action::Request(
                    "clock-lock",
                    json!({"enabled":self.tree.scene["lockedHz"].as_u64().unwrap_or(0)==0}),
                ),
                cx,
            ))
            .child(if self.tree.scene["undoCount"].as_u64().unwrap_or(0) > 0 {
                div().child(self.button(
                    "clock-undo",
                    "撤销参数",
                    false,
                    Action::Request("clock-undo", V::Null),
                    cx,
                ))
            } else {
                note("撤销参数").opacity(0.55)
            })
            .child(self.button(
                "restore",
                "恢复自动计算",
                false,
                Action::Request("set-clock", V::Null),
                cx,
            ))
            .child(self.button(
                "table",
                if self.tab == 0 {
                    "时钟参数"
                } else {
                    "返回时钟树"
                },
                false,
                Action::Tab(1 - self.tab),
                cx,
            ));
        let page = col().gap_0().flex_1().min_h_0().min_w_0().bg(rgb(WHITE));
        if self.tab == 1 {
            return page.child(bar).child(self.clock(cx));
        }
        let fit = ((f32::from(w.viewport_size().width) - 16.) / 1514.).max(0.7);
        let bar = bar
            .child(gap())
            .child(self.button("minus", "", false, Action::Zoom(-0.1), cx))
            .child(self.button(
                "fit",
                format!("{:.0}%", fit * self.tree.scale * 100.),
                false,
                Action::Zoom(0.),
                cx,
            ))
            .child(self.button("plus", "", false, Action::Zoom(0.1), cx));
        let Some(image) = &self.tree.wires else {
            return page.child(bar).child(note("正在载入时钟树…"));
        };
        let scene = &self.tree.scene;
        let s = fit * self.tree.current();
        let mut canvas = div()
            .relative()
            .flex_shrink_0()
            .w(px(1514. * s))
            .h(px(number(&scene["height"]) * s))
            .child(img(image.clone()).absolute().inset_0().size_full());
        for l in arr(&scene["labels"]) {
            canvas = canvas.child(
                div()
                    .absolute()
                    .left(px(number(&l["left"]) * s))
                    .top(px(number(&l["top"]) * s))
                    .whitespace_nowrap()
                    .text_size(px(13. * s))
                    .line_height(px(16. * s))
                    .text_color(rgb(if l["off"] == true {
                        0x93a5bd
                    } else if l["mux"] == true {
                        BLUE
                    } else {
                        0x344e6d
                    }))
                    .child(show(&l["text"])),
            )
        }
        for (i, v) in arr(&scene["controls"]).iter().enumerate() {
            let x = number(&v["left"]) * s;
            let y = number(&v["top"]) * s;
            let kind = txt(&v["kind"]);
            let inactive = v["disabled"] == true || v["off"] == true;
            let id = format!("clock-{i}");
            if kind == "input" {
                let color = if inactive {
                    0xb4c3d5
                } else if v["main"] == true {
                    BLUE
                } else {
                    0x008875
                };
                let dot = div()
                    .absolute()
                    .left(px(x - 7. * s))
                    .top(px(y - 7. * s))
                    .size(px(14. * s))
                    .rounded_full()
                    .bg(rgb(WHITE))
                    .border_color(rgb(color))
                    .border_1()
                    .when(v["checked"] == true, |d| d.border(px(4. * s)));
                if inactive {
                    canvas = canvas.child(dot)
                } else {
                    canvas = canvas.child(
                        dot.id(SharedString::from(id))
                            .cursor_pointer()
                            .hover(|d| d.bg(rgb(TINT)))
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if this.busy.is_none() {
                                    crate::sounds::play(crate::sounds::Cue::Option);
                                }
                                this.act(Action::Request(
                                    "clock-change",
                                    json!({"index":i,"value":null}),
                                ));
                                cx.notify()
                            })),
                    )
                }
                continue;
            }
            let mut field = row()
                .absolute()
                .left(px(x))
                .top(px(y))
                .w(px(number(&v["width"]) * s))
                .h(px(25. * s))
                .rounded(px(5. * s))
                .border_1()
                .border_color(rgb(if inactive {
                    LINE
                } else if v["bad"] == true {
                    0xe05342
                } else {
                    0x83afe1
                }))
                .justify_center()
                .bg(rgb(if inactive { BG } else { WHITE }))
                .text_size(px(13. * s))
                .text_color(rgb(if inactive {
                    MUTED
                } else if v["bad"] == true {
                    0xc63924
                } else {
                    0x0754a9
                }));
            let value = show(&v["text"]);
            if inactive || kind == "output" {
                canvas = canvas.child(field.child(value));
                continue;
            }
            let name = show(&v["name"]);
            let action = if kind == "select" {
                let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
                let save = anchor.clone();
                field = field
                    .on_children_prepainted(move |bounds, _, _| save.set(bounds.last().copied()));
                Action::Edit(Edit {
                    anchor,
                    label: name,
                    input: value.clone(),
                    values: arr(&v["values"]).to_vec(),
                    op: "clock-change",
                    payload: json!({"index":i,"value":value}),
                    path: "/value".into(),
                    is_num: false,
                    bounds: None,
                })
            } else {
                frequency(
                    &name,
                    (value.parse::<f64>().unwrap_or_default() * 1e6).round() as u64,
                    i,
                )
            };
            let btn = self
                .button(id, value, false, action, cx)
                .size_full()
                .px_0()
                .gap_0()
                .text_size(px(13. * s))
                .line_height(px(17. * s))
                .text_color(rgb(0x0754a9));
            canvas = canvas
                .child(field.child(btn.when(kind == "select", |b| b.child(icon("down", 10. * s)))))
        }
        let mut legend = row()
            .bg(rgb(BG))
            .h(px(32.))
            .flex_shrink_0()
            .px_4()
            .border_b_1()
            .border_color(rgb(LINE))
            .child(note(format!("{}  →  SYSCLK", {
                let source = txt(&c["source"]);
                match self.state["clockOverrides"]["sysSource"]
                    .as_str()
                    .unwrap_or(if source == "HSI48" { "HSI48" } else { "PLL" })
                {
                    "PLL" => format!("{source}  →  PLL"),
                    direct => direct.to_owned(),
                }
            })))
            .child(note(format!("{} MHz", mhz("sysclk"))).text_color(rgb(BLUE)));
        for (name, color) in [
            ("主时钟", BLUE),
            ("外设分支", 0x009f87),
            ("备用", 0x93a7c4),
            ("未启用", 0xc4cfde),
        ] {
            legend = legend.child(
                row()
                    .ml_2()
                    .gap_1()
                    .child(div().text_color(rgb(color)).child("⟶"))
                    .child(note(name)),
            );
        }
        page.child(bar)
            .child(legend)
            .child(
                div()
                    .id("clock-scroll")
                    .relative()
                    .child(views::dot_grid())
                    .flex_1()
                    .min_w_0()
                    .min_h_0()
                    .overflow_scroll()
                    .child(canvas),
            )
            .child(
                row()
                    .px_4()
                    .py_2()
                    .border_t_1()
                    .border_color(rgb(LINE))
                    .when(arr(&self.state["diagnostics"]).is_empty(), |s| {
                        s.child(note("✓  时钟配置有效").text_color(rgb(0x008577)))
                    })
                    .child(gap())
                    .child(note(format!(
                        "HCLK {}  ·  PCLK1 {}  ·  PCLK2 {} MHz  ·  Flash {} WS",
                        mhz("hclk"),
                        mhz("pclk1"),
                        mhz("pclk2"),
                        show(&c["flashLatency"])
                    ))),
            )
    }
}
