use super::*;

pub(super) fn hint(key: &str) -> &'static str {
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
    pub fn communication_parameters(
        &self,
        model: &V,
        op: &'static str,
        wide: bool,
        cx: &mut Cx,
    ) -> Div {
        if op == "spi-change" && model["mode"][0]["key"] == "spiMode" {
            let mut fields: Vec<V> = ["mode", "basic", "advanced"]
                .iter()
                .flat_map(|k| arr(&model[*k]))
                .cloned()
                .collect();
            if self.state["project"]["family"] != "STM32F0"
                && !fields.iter().any(|f| f["key"] == "ssOutput")
            {
                fields.push(json!({"key":"ssOutput","label":"NSS Output","disabled":true,"value":"Disabled","hint":"仅硬件 NSS 主机模式可用。"}));
            }
            for f in &mut fields {
                if f["label"] == "Actual Baud Rate" {
                    if let Some(rate) = txt(&f["value"])
                        .strip_suffix(" MBits/s")
                        .and_then(|v| v.parse::<u32>().ok())
                    {
                        f["value"] = json!(format!("{rate}.0 MBits/s"));
                    }
                }
                if f["key"] == "crc" {
                    f["label"] = json!("CRC Enable");
                }
            }
            order_fields(
                &mut fields,
                &[
                    "spiMode",
                    "oneWireRx",
                    "dataSize",
                    "cpol",
                    "cpha",
                    "nss",
                    "baudRatePrescaler",
                    "",
                    "firstBit",
                    "crc",
                    "crcPolynomial",
                    "tiMode",
                    "ssOutput",
                ],
            );
            let panel = self.field_card("SPI Configuration", &fields, op, wide, cx);
            return self.control_enter(
                col()
                    .flex_1()
                    .min_h_0()
                    .child(scroll(format!("spi-{}", self.id)).child(panel)),
            );
        }
        if op == "i2c-change" {
            let mut mode = arr(&model["mode"]).to_vec();
            let mut master = mode.split_off(mode.len().min(1));
            if let Some(f) = mode.first_mut() {
                f["label"] = json!("I2C Mode");
            }
            let calculated = master
                .iter()
                .position(|f| {
                    matches!(
                        txt(&f["label"]),
                        "Calculated Clock Speed" | "Timing Register"
                    )
                })
                .map(|i| master.remove(i));
            let mut slave = arr(&model["basic"]).to_vec();
            slave.extend_from_slice(arr(&model["advanced"]));
            for field in &mut slave {
                let label = match txt(&field["key"]) {
                    "addressingMode" => "Primary Address Length selection",
                    "ownAddress1" => "Primary slave address",
                    "generalCall" => "General Call address detection",
                    _ => continue,
                };
                field["label"] = json!(label);
            }
            order_fields(
                &mut slave,
                &[
                    "noStretch",
                    "addressingMode",
                    "dualAddress",
                    "ownAddress1",
                    "ownAddress2",
                    "generalCall",
                ],
            );
            let first = self.field_card("I2C Configuration", &mode, op, false, cx);
            let mut list = scroll(format!("i2c-{}", self.id)).gap_4();
            if master.is_empty() {
                list = list.child(first);
            } else {
                let second = self.field_card("Master Features", &master, op, false, cx);
                if wide {
                    list = list.child(
                        div()
                            .flex()
                            .gap_4()
                            .flex_shrink_0()
                            .child(first.flex_1())
                            .child(second.flex_1()),
                    );
                } else {
                    list = list.child(first).child(second);
                }
            }
            if self.state["project"]["family"] == "STM32F0" {
                if let Some(field) = calculated {
                    slave.insert(0, field);
                }
                list = list.child(self.spl_options(&slave, op, wide, cx));
                return self.control_enter(col().flex_1().min_h_0().child(list));
            }
            if !slave.is_empty() {
                list = list.child(self.field_card("Slave Features", &slave, op, wide, cx));
            }
            if let Some(field) = calculated {
                list = list.child(self.parameter_field(&field, op, None, cx).flex_shrink_0());
            }
            return self.control_enter(col().flex_1().min_h_0().child(list));
        }
        let mode = self.parameter_group("Mode", &model["mode"], op, cx);
        let basic = self.parameter_group("Basic Parameters", &model["basic"], op, cx);
        let advanced = self.parameter_group("Advanced Parameters", &model["advanced"], op, cx);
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
            panel = panel.child(self.parameter_group("Mode Parameters", &model["specific"], op, cx))
        }
        self.control_enter(col().flex_1().min_h_0().child(panel))
    }

    pub fn constants(&self, p: &V, cx: &mut Cx) -> Div {
        let constants = arr(&p["constants"]);
        let update = |rows: Vec<V>| json!({"instance":self.id,"patch":{"constants":rows}});
        let mut panel = scroll(format!("constants-{}", self.id)).p_4().gap_3();
        let draft = matches!(txt(&p["kind"]), "adc" | "dac");
        if draft {
            panel = panel
                .bg(rgb(WHITE))
                .rounded_lg()
                .border_1()
                .border_color(rgb(LINE))
                .flex_grow(0.)
                .flex_basis(px(34. + (constants.len() + 1) as f32 * 46.));
        } else if constants.is_empty() {
            panel = panel.child(note("No user constants are defined."));
        }
        for (i, r) in constants
            .iter()
            .chain(draft.then_some(&self.constant_draft))
            .enumerate()
        {
            let adding = i == constants.len();
            let mut line = row().flex_shrink_0();
            for (key, label) in [("name", "Name"), ("value", "Value")] {
                let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
                let edit = Edit {
                    anchor: anchor.clone(),
                    label: label.into(),
                    input: show(&r[key]),
                    values: vec![],
                    op: if adding {
                        "constant-draft"
                    } else {
                        "set-peripheral-config"
                    },
                    payload: update(constants.to_vec()),
                    path: if adding {
                        key.into()
                    } else {
                        format!("/patch/constants/{i}/{key}")
                    },
                    is_num: false,
                    bounds: None,
                };
                let empty = txt(&r[key]).is_empty();
                line = line.child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .on_children_prepainted(move |b, _, _| anchor.set(b.last().copied()))
                        .child(
                            self.button(
                                format!("constant-{key}-{i}"),
                                if empty {
                                    label.to_owned()
                                } else {
                                    show(&r[key])
                                },
                                false,
                                Action::Edit(edit),
                                cx,
                            )
                            .w_full()
                            .truncate()
                            .justify_start()
                            .text_color(rgb(if empty { MUTED } else { INK }))
                            .border_1()
                            .border_color(rgb(LINE)),
                        ),
                );
            }
            let mut next = constants.to_vec();
            if adding && txt(&r["name"]).trim().is_empty() {
                line = line.child(
                    note("Add")
                        .px_3()
                        .py_2()
                        .rounded_md()
                        .border_1()
                        .border_color(rgb(LINE))
                        .opacity(0.6),
                );
            } else {
                if adding {
                    next.push(r.clone());
                } else {
                    next.remove(i);
                }
                line = line.child(
                    self.button(
                        if adding {
                            "add-constant".to_owned()
                        } else {
                            format!("forget-constant{i}")
                        },
                        if adding { "Add" } else { "" },
                        false,
                        Action::Request("set-peripheral-config", update(next)),
                        cx,
                    )
                    .border_1()
                    .border_color(rgb(LINE)),
                );
            }
            panel = panel.child(line);
        }
        if draft {
            return self.control_enter(col().flex_1().min_h_0().child(panel));
        }
        let mut next = constants.to_vec();
        next.push(json!({"name":"","value":""}));
        self.control_enter(
            col().flex_1().min_h_0().child(
                panel.child(
                    row().child(
                        self.button(
                            "add-constant",
                            "Add Constant",
                            false,
                            Action::Request("set-peripheral-config", update(next)),
                            cx,
                        )
                        .bg(rgb(WHITE))
                        .border_1()
                        .border_color(rgb(LINE))
                        .px_4(),
                    ),
                ),
            ),
        )
    }
}

fn order_fields(fields: &mut [V], order: &[&str]) {
    fields.sort_by_key(|f| {
        order
            .iter()
            .position(|k| *k == txt(&f["key"]))
            .unwrap_or(order.len())
    });
}
