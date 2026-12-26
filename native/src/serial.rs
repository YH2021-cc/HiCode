use super::*;

struct Tip(String);
impl Render for Tip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        card().max_w(px(320.)).shadow_md().child(self.0.clone())
    }
}

fn hint(key: &str) -> &'static str {
    match key {
        "mode" => "通信模式决定可用参数和所需引脚。",
        "flowControl" => "同时使用 RTS 和 CTS 硬件流控引脚。",
        "baudRate" => "每秒传输的位数，步进按钮每次调整 100。",
        "wordLength" => "字长包含校验位。启用奇偶校验时有效数据位减少一位。",
        "parity" => "选择无校验、偶校验或奇校验。",
        "stopBits" => "每帧末尾的停止位长度。",
        "dataDirection" => "选择接收、发送或双向通信。",
        "overSampling" => "选择每位数据的过采样次数。",
        "oneBitMethod" => "启用后使用单点采样，关闭时使用多数表决。",
        "clockPolarity" => "同步时钟的空闲电平。",
        "clockPhase" => "选择同步数据的采样边沿。",
        "lastBit" => "是否输出最后一位数据对应的时钟脉冲。",
        "address" => "多处理器通信时用于地址匹配的节点地址。",
        "wakeUp" => "选择空闲线或地址标记唤醒。",
        "linBreak" => "设置 LIN 断开符检测长度。",
        "irdaMode" => "选择普通或低功耗红外模式。",
        "receiverTimeout" => "设置接收超时时间，单位为比特周期。",
        "prescaler" => "智能卡时钟预分频值。",
        "guardTime" => "智能卡通信的保护时间。",
        "smartcardNack" => "发生校验错误时发送否定应答。",
        _ => "按当前串口时钟与目标波特率估算的相对误差。",
    }
}

impl HiCode {
    fn serial_card(&self, name: &'static str, rows: &V, cx: &mut Cx) -> Div {
        let mut panel = card().gap_3().min_w_0().flex_shrink_0().child(
            row()
                .pb_3()
                .border_b_1()
                .border_color(rgb(LINE))
                .child(div().w(px(3.)).h(px(16.)).rounded_full().bg(rgb(BLUE)))
                .child(title(name)),
        );
        for f in arr(rows) {
            let key = txt(&f["key"]);
            let label = show(&f["label"]);
            let mut entry = col().gap_1().child(
                row()
                    .gap_1()
                    .child(label.clone())
                    .child(note("ⓘ").text_color(rgb(BLUE)))
                    .id(SharedString::from(format!("help-{label}")))
                    .tooltip({
                        let tip = hint(key);
                        move |_, cx| cx.new(|_| Tip(tip.into())).into()
                    }),
            );
            if key.is_empty() {
                entry = entry.child(
                    row()
                        .h(px(36.))
                        .px_3()
                        .bg(rgb(BG))
                        .rounded_md()
                        .text_color(rgb(if f["bad"] == true { 0xc34334 } else { BLUE }))
                        .child(show(&f["value"])),
                );
            } else {
                let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
                let capture = anchor.clone();
                let values = arr(&f["options"])
                    .iter()
                    .map(|opt| opt["text"].clone())
                    .collect::<Vec<_>>();
                let dropdown = !values.is_empty();
                let value = show(&f["value"]);
                let edit = Edit {
                    anchor,
                    label,
                    input: value.clone(),
                    values,
                    op: "serial-change",
                    payload: json!({"instance":self.id,"key":key,"value":f["value"]}),
                    path: "/value".into(),
                    is_num: !dropdown,
                    bounds: None,
                };
                let mut control = self
                    .button(
                        format!("serial-{key}"),
                        value,
                        false,
                        Action::Edit(edit),
                        cx,
                    )
                    .justify_start()
                    .w_full()
                    .min_w_0()
                    .h(px(36.))
                    .border_1()
                    .border_color(rgb(LINE));
                if dropdown {
                    control = control.child(gap()).child(icon("down", 14.))
                }
                let mut line = row().gap_1().child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .on_children_prepainted(move |bounds, _, _| {
                            capture.set(bounds.last().copied())
                        })
                        .child(control),
                );
                if key == "baudRate" {
                    let mut steps = col().gap_0();
                    for (id, delta, text) in [("inc", 100, "+"), ("dec", -100, "−")] {
                        let next =
                            (f["value"].as_i64().unwrap_or(115200) + delta).clamp(1200, 10500000);
                        steps = steps.child(
                            self.button(
                                format!("baud{id}"),
                                text,
                                false,
                                Action::Request(
                                    "serial-change",
                                    json!({"instance":self.id,"key":key,"value":next}),
                                ),
                                cx,
                            )
                            .w(px(28.))
                            .h(px(18.))
                            .px_0()
                            .bg(rgb(BG))
                            .line_height(px(16.)),
                        )
                    }
                    line = line.child(steps).child(note("Bits/s").ml_1())
                }
                entry = entry.child(line)
            }
            panel = panel.child(entry);
        }
        panel
    }

    pub fn serial_parameters(&self, model: &V, wide: bool, cx: &mut Cx) -> Div {
        let mode = self.serial_card("Mode", &model["mode"], cx);
        let basic = self.serial_card("Basic Parameters", &model["basic"], cx);
        let advanced = self.serial_card("Advanced Parameters", &model["advanced"], cx);
        let mut panel = scroll(format!("serial-{}", self.id)).gap_4();
        if wide {
            let left = col()
                .gap_4()
                .flex_1()
                .min_w_0()
                .child(mode)
                .child(advanced.flex_1());
            let right = col().flex_1().min_w_0().child(basic.flex_1());
            panel = panel.child(
                div()
                    .flex()
                    .gap_4()
                    .flex_shrink_0()
                    .child(left)
                    .child(right),
            )
        } else {
            panel = panel.child(mode).child(basic).child(advanced)
        }
        if !arr(&model["specific"]).is_empty() {
            panel = panel.child(self.serial_card("Mode Parameters", &model["specific"], cx))
        }
        col().flex_1().min_h_0().child(panel)
    }

    pub fn constants(&self, p: &V, cx: &mut Cx) -> Div {
        let constants = arr(&p["constants"]);
        let update = |rows: Vec<V>| json!({"instance":self.id,"patch":{"constants":rows}});
        let mut panel = scroll(format!("constants-{}", self.id))
            .p_4()
            .bg(rgb(WHITE))
            .rounded_lg();
        if constants.is_empty() {
            panel = panel.child(note("No user constants are defined."))
        }
        for (i, r) in constants.iter().enumerate() {
            let mut line = row();
            for (k, label) in [("name", "Name"), ("value", "Value")] {
                let path = format!("/patch/constants/{i}/{k}");
                let edit = Edit {
                    anchor: Default::default(),
                    label: label.into(),
                    input: show(&r[k]),
                    values: vec![],
                    op: "set-peripheral-config",
                    payload: update(constants.to_vec()),
                    path,
                    is_num: false,
                    bounds: None,
                };
                line = line.child(
                    self.button(
                        format!("constant-{k}-{i}"),
                        if txt(&r[k]).is_empty() {
                            label.to_owned()
                        } else {
                            show(&r[k])
                        },
                        false,
                        Action::Edit(edit),
                        cx,
                    )
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .justify_start()
                    .border_1()
                    .border_color(rgb(LINE)),
                )
            }
            let mut next = constants.to_vec();
            next.remove(i);
            panel = panel.child(line.child(self.button(
                format!("forget-constant{i}"),
                "",
                false,
                Action::Request("set-peripheral-config", update(next)),
                cx,
            )))
        }
        let mut next = constants.to_vec();
        next.push(json!({"name":"","value":""}));
        col()
            .flex_1()
            .min_h_0()
            .child(panel.child(row().child(self.button(
                "add-constant",
                "+ Add Constant",
                true,
                Action::Request("set-peripheral-config", update(next)),
                cx,
            ))))
    }
}
