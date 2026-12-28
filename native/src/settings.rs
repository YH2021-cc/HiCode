use super::*;
fn choices(v: V) -> Vec<V> {
    arr(&v).to_vec()
}
impl HiCode {
    pub fn field(
        &self,
        label: &str,
        value: V,
        mut values: Vec<V>,
        op: &'static str,
        payload: V,
        path: &str,
        cx: &mut Cx,
    ) -> Div {
        if value.is_boolean() && values.is_empty() {
            values = vec![json!(true), json!(false)]
        }
        let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
        let field_key = if op == "middleware-edit" {
            show(&payload["key"])
        } else {
            format!("{path}{label}")
        };
        let dropdown = !values.is_empty();
        let edit = Edit {
            anchor: anchor.clone(),
            label: label.to_owned(),
            input: show(&value),
            values,
            op,
            payload,
            path: path.into(),
            is_num: value.is_number(),
            bounds: if op == "set-peripheral" {
                peripherals::bounds(
                    &self.state,
                    &self.id,
                    self.current(),
                    path.rsplit('/').next().unwrap_or(""),
                )
            } else {
                None
            },
        };
        row()
            .on_children_prepainted(move |bounds, _, _| anchor.set(bounds.last().copied()))
            .px_2()
            .h(px(46.))
            .flex_shrink_0()
            .border_b_1()
            .border_color(rgb(LINE))
            .child(
                div()
                    .w(px(if op == "set-label" {
                        72.
                    } else if op == "middleware-edit" {
                        310.
                    } else {
                        210.
                    }))
                    .truncate()
                    .child(label.to_owned()),
            )
            .child(
                self.button(
                    format!("field{field_key}"),
                    show(&value),
                    false,
                    Action::Edit(edit),
                    cx,
                )
                .flex_1()
                .min_w_0()
                .justify_start()
                .border_1()
                .border_color(rgb(LINE))
                .child(gap())
                .child(note(if dropdown { "⌄" } else { "" }).text_color(rgb(BLUE)))
                .overflow_hidden(),
            )
    }
    pub fn dialog(&self, e: &Edit, w: &Window, cx: &mut Cx) -> Div {
        let enter = art::ease(
            self.edit_start.elapsed().as_secs_f32() / 0.17,
            0.,
            0.,
            0.58,
            1.,
        );
        if !e.values.is_empty() {
            let size = w.viewport_size();
            let (vw, vh) = (f32::from(size.width), f32::from(size.height));
            let (x, y, width, height) = e
                .anchor
                .get()
                .map(|b| {
                    (
                        f32::from(b.origin.x),
                        f32::from(b.origin.y),
                        f32::from(b.size.width),
                        f32::from(b.size.height),
                    )
                })
                .unwrap_or((vw - 250., vh * 0.38, 230., 32.));
            let width = width.max(170.).min(vw - 16.);
            let x = x.clamp(8., vw - width - 8.);
            let h = (e.values.len() as f32 * 34. + 12.).min(340.).min(vh - 20.);
            let below = y + height + 5.;
            let y = if below + h <= vh - 6. {
                below
            } else {
                (y - h - 5.).max(6.)
            };
            let mut list = col()
                .gap_0()
                .relative()
                .id("options")
                .overflow_y_scroll()
                .track_scroll(&self.menu_scroll)
                .children(self.dropdown.mark(Some(self.preview as f32 * 34.), false));
            for (i, val) in e.values.iter().enumerate() {
                let selected = show(val) == e.input;
                let mut button = div()
                    .id(("option", i))
                    .flex()
                    .items_center()
                    .rounded_md()
                    .px_3()
                    .flex_shrink_0()
                    .h(px(34.))
                    .cursor_pointer()
                    .text_color(rgb(if selected || i == self.preview {
                        BLUE
                    } else {
                        INK
                    }))
                    .child(show(val))
                    .on_hover(cx.listener(move |this, inside: &bool, _, cx| {
                        if *inside {
                            this.preview = i;
                            cx.notify()
                        }
                    }))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this.busy.is_none() {
                            crate::sounds::play(crate::sounds::Cue::Option);
                        }
                        this.act(Action::Choose(i));
                        cx.notify()
                    }));
                if selected {
                    button = button.child(gap()).child(icon("check", 16.))
                }
                list = list.child(button)
            }
            return div()
                .absolute()
                .inset_0()
                .occlude()
                .child(div().absolute().inset_0().on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, _, _, cx| {
                        this.act(Action::Cancel);
                        cx.notify()
                    }),
                ))
                .child(
                    col()
                        .absolute()
                        .occlude()
                        .left(px(x))
                        .top(px(y - 5. * (1. - enter)))
                        .w(px(width))
                        .h(px(h))
                        .p(px(5.))
                        .bg(rgb(WHITE))
                        .border_1()
                        .border_color(rgb(LINE))
                        .rounded_lg()
                        .shadow_lg()
                        .opacity(enter)
                        .child(list),
                );
        }
        let mut panel = card().w(px(410.)).shadow_lg().child(
            row()
                .child(title(e.label.clone()))
                .child(gap())
                .child(self.button("close", "×", false, Action::Cancel, cx)),
        );
        if let Some((min, max)) = e.bounds {
            panel = panel.child(
                note(format!("允许范围   {min}   –   {max}")).text_color(rgb(
                    if e.input
                        .parse::<u64>()
                        .is_ok_and(|n| (min..=max).contains(&n))
                    {
                        MUTED
                    } else {
                        0xc53b49
                    },
                )),
            )
        }
        if e.values.is_empty() {
            panel = panel
                .child(
                    div()
                        .px_3()
                        .py_2()
                        .bg(rgb(TINT))
                        .rounded_md()
                        .child(format!("{}│", e.input)),
                )
                .child(note("输入数值或文本，Ctrl+A 清空，Ctrl+V 粘贴，Enter 确认"))
                .child(self.primary("commit", "确定", Action::Commit, cx))
        }
        div()
            .absolute()
            .inset_0()
            .occlude()
            .bg(rgba(0x10213d66))
            .flex()
            .items_center()
            .justify_center()
            .child(panel.relative().top(px(6. * (1. - enter))).opacity(enter))
    }
    pub fn params(&self, w: &Window, cx: &mut Cx) -> Div {
        let content = self.parameter_page(w, cx);
        if self.system_gate(&self.id) == Some(false) {
            return content.relative().child(
                div()
                    .absolute()
                    .inset_0()
                    .top(px(80.))
                    .occlude()
                    .bg(rgba(0xf3f7ff55)),
            );
        }
        content
    }
    fn parameter_page(&self, w: &Window, cx: &mut Cx) -> Div {
        let p = self.current();
        let routes = catalog::routes(txt(&self.state["project"]["deviceId"]), &self.id);
        let camera = p["camera"].is_object();
        let banks = arr(&p["memory"]);
        let memory = !banks.is_empty();
        let eth = p["eth"].is_array();
        let sdio = p["sdio"].is_array();
        let touch = p["touch"].is_object();
        let aux = p["auxiliary"].is_array();
        let crc = self.id == "CRC";
        let rtc = self.id == "RTC";
        let watchdog = matches!(self.id.as_str(), "IWDG" | "WWDG");
        let serial = p["kind"] == "serial";
        let dac = p["kind"] == "dac";
        let adc = p["kind"] == "adc";
        let i2c = p["kind"] == "i2c";
        let spi = matches!(txt(&p["kind"]), "spi" | "i2s");
        let timer = p["kind"] == "tim";
        let mut header = row();
        if p["special"].is_array()
            || p["system"].is_array()
            || matches!(self.id.as_str(), "GPIO" | "DMA")
            || camera
            || memory
            || eth
            || sdio
            || touch
            || aux
            || crc
            || rtc
            || watchdog
            || serial
            || adc
            || dac
            || timer
            || spi
            || i2c
            || p["kind"] == "can"
            || self.id == "NVIC"
        {
            header = header
                .child(
                    self.button("pinout", "Pinout", false, Action::Go(Page::Chip), cx)
                        .bg(transparent_black()),
                )
                .child(icon("right", 14.))
                .child(
                    row()
                        .size(px(42.))
                        .rounded_lg()
                        .bg(rgb(TINT))
                        .justify_center()
                        .child(icon("cpu", 22.)),
                )
        }
        header = header
            .child(title(self.id.clone()).text_size(px(21.)))
            .child(
                note(if serial {
                    "Serial Communication".into()
                } else if p["kind"] == "i2s" {
                    "Inter-IC Sound".into()
                } else if eth {
                    "Ethernet MAC".into()
                } else if sdio {
                    "SD / MMC Interface".into()
                } else if touch {
                    "Touch Sensing Controller".into()
                } else if aux {
                    match self.id.as_str() {
                        "IRTIM" => "Infrared Modulation",
                        "COMP1" | "COMP2" => "Analog Comparator",
                        _ => "Consumer Electronics Control",
                    }
                    .into()
                } else if crc {
                    "Cyclic Redundancy Check".into()
                } else if rtc {
                    "Real-Time Clock".into()
                } else if self.id == "IWDG" {
                    "Independent Watchdog".into()
                } else if self.id == "WWDG" {
                    "Window Watchdog".into()
                } else if dac {
                    "Digital-to-Analog Converter".into()
                } else if i2c {
                    "Inter-Integrated Circuit".into()
                } else if spi {
                    "Serial Peripheral Interface".into()
                } else if timer && p["timer"].is_object() {
                    match txt(&p["timer"]["kind"]) {
                        "advanced" => "Advanced Timer",
                        "basic" => "Basic Timer",
                        _ => "General Timer",
                    }
                    .into()
                } else {
                    show(&self.state["project"]["packageName"])
                })
                .bg(rgb(WHITE))
                .px_2()
                .py_1()
                .rounded_md()
                .border_1()
                .border_color(rgb(LINE)),
            )
            .child(gap());
        if self.system_gate(&self.id) == Some(false)
            || ((p["special"].is_array() || p["system"].is_array())
                && self.id != "RCC"
                && self.id != "EXTI"
                && p["active"] != true)
        {
            header = header.child(note("Disabled · Enable in the sidebar"));
        }
        header = header.child(self.primary("done", "Done", Action::Go(Page::Chip), cx));
        let mut body = col()
            .flex_1()
            .min_w_0()
            .min_h_0()
            .p_5()
            .gap_4()
            .child(header);
        if matches!(self.id.as_str(), "FreeRTOS" | "LVGL") {
            if self.state["project"]["middlewareConfig"][self.id.to_lowercase()]["enabled"] != true
            {
                return body.child(card().child(note("请先使用左侧开关启用中间件。")));
            }
            let pages = arr(&self.state["nativeMiddleware"]);
            if pages.is_empty() {
                return body.child(note("正在读取配置…"));
            }
            return body.child(self.property_view(pages, "middleware-edit", cx));
        }
        if self.id == "GPIO" {
            return body.child(self.memory_view.arrive(self.memory_gpio(cx)));
        }
        if p["system"].is_array() && (self.id != "RCC" || arr(&p["system"]).len() == 1) {
            return body.child(self.memory_view.arrive(self.system_settings(p, None, cx)));
        }
        if self.id == "NVIC" {
            return body.child(self.vectors(None, cx));
        }
        if self.id == "DMA" {
            return body.child(self.dma_overview(cx));
        }
        let dma = !routes.is_empty() || !arr(&p["dma"]).is_empty();
        let mut sections = vec![(0, "Parameter Settings")];
        if touch {
            sections.push((5, "Touch Channels"));
        }
        if rtc {
            sections = vec![(0, "Clock & Time"), (5, "Alarms")];
            if self.state["project"]["family"] != "STM32F1" {
                sections.push((6, "Wakeup / Timestamp"));
            }
            sections.push((7, "Output & Calibration"));
        }
        if camera || serial || adc || dac || p["kind"] == "i2s" {
            sections.push((4, "User Constants"))
        }
        if !crc && self.id != "IWDG" && self.id != "IRTIM" {
            sections.push((1, "NVIC Settings"));
        }
        if !crc
            && !rtc
            && !watchdog
            && !serial
            && !adc
            && !dac
            && !timer
            && !spi
            && !i2c
            && !sdio
            && !camera
        {
            sections.push((2, "GPIO Settings"))
        }
        if dma || camera {
            sections.push((3, "DMA Settings"))
        }
        if camera || serial || adc || dac || timer || spi || i2c || sdio {
            sections.push((2, "GPIO Settings"))
        }
        if memory {
            body =
                body.child(self.memory_strip(banks, f32::from(w.viewport_size().width) - 270., cx));
            sections = vec![(0, "Parameter Settings"), (2, "GPIO Settings")];
        }
        if p["special"].is_array() {
            sections = vec![(0, "Parameter Settings")];
            if !arr(&p["irqs"]).is_empty() {
                sections.push((1, "NVIC Settings"));
            }
            if dma {
                sections.push((3, "DMA Settings"));
            }
        }
        let pane = sections.get(self.tab).map(|t| t.0).unwrap_or(0);
        let available = f32::from(w.viewport_size().width) - 270.;
        let reset_below = serial && available < sections.len() as f32 * 134. + 178.;
        let tab_width = ((available - if serial && !reset_below { 178. } else { 12. })
            / sections.len() as f32)
            .clamp(126., 155.);
        let offset = Self::tween(self.tab_start, self.tab_from, self.tab as f32);
        let mut tabs = row()
            .relative()
            .gap_0()
            .bg(rgb(WHITE))
            .p_1()
            .rounded_lg()
            .flex_1()
            .min_w_0()
            .id("parameter-tabs")
            .overflow_x_scroll()
            .child(
                div()
                    .absolute()
                    .top(px(4.))
                    .left(px(4. + offset * tab_width))
                    .h(px(34.))
                    .w(px(tab_width))
                    .rounded_md()
                    .bg(rgb(TINT)),
            );
        for (i, (_, label)) in sections.iter().enumerate() {
            tabs = tabs.child(
                self.button(
                    format!("param{i}"),
                    *label,
                    self.tab == i,
                    Action::Tab(i),
                    cx,
                )
                .w(px(tab_width))
                .px_1()
                .text_size(px(if tab_width < 140. { 12. } else { 13. }))
                .bg(transparent_black()),
            )
        }
        if self.id == "RCC" && p["system"].is_array() {
            return body.child(self.system_settings(p, Some(row().child(tabs)), cx));
        }
        if serial && p["active"] == true {
            let reset = self
                .button(
                    "serial-reset",
                    "Reset Configuration",
                    false,
                    Action::Request("serial-change", json!({"instance":self.id,"key":"reset"})),
                    cx,
                )
                .border_1()
                .border_color(rgb(LINE));
            body = if reset_below {
                body.child(row().child(tabs))
                    .child(row().child(gap()).child(reset))
            } else {
                body.child(row().child(tabs).child(reset))
            };
            if pane == 0 {
                return body.child(self.communication_parameters(
                    &p["serial"],
                    "serial-change",
                    available > 690.,
                    cx,
                ));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        } else {
            if !memory || !txt(&banks[self.section.0.min(banks.len() - 1)]["id"]).contains("SDRAM")
            {
                body = body.child(row().child(tabs))
            }
        }
        if p["special"].is_array() && pane == 0 {
            return body.child(self.memory_view.arrive(self.extra_parameters(p, cx)));
        }
        if memory {
            let bank = &banks[self.section.0.min(banks.len() - 1)];
            body = body.child(card().p_3().child(self.parameter_field(
                &bank["bank"],
                "memory-change",
                None,
                cx,
            )));
            if pane == 2 {
                return body.child(self.memory_view.arrive(self.memory_gpio(cx)));
            }
            return body.child(self.memory_view.arrive(self.parameter_columns(
                &bank["groups"],
                "memory-change",
                self.section.0,
                available > 690.,
                cx,
            )));
        }
        if camera {
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
            if matches!(pane, 0 | 2) {
                return body.child(self.memory_view.arrive(self.camera_settings(
                    &p["camera"],
                    pane,
                    available > 690.,
                    cx,
                )));
            }
        }
        if touch && matches!(pane, 0 | 5) {
            let page = if pane == 0 { "settings" } else { "channels" };
            return body.child(self.parameter_columns(
                &p["touch"][page],
                "tsc-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if eth && pane == 0 {
            return body.child(self.parameter_columns(
                &p["eth"],
                "eth-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if sdio && pane == 0 {
            return body.child(self.parameter_columns(
                &p["sdio"],
                "sdio-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if aux && pane == 0 {
            return body.child(self.parameter_columns(
                &p["auxiliary"],
                "aux-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if crc && p["crc"].is_array() {
            return body.child(self.parameter_columns(
                &p["crc"],
                "crc-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if rtc && pane != 1 && p["rtc"].is_object() {
            return body.child(self.parameter_columns(
                &p["rtc"][pane.to_string()],
                "rtc-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if watchdog && pane == 0 && p["watchdog"].is_object() {
            return body.child(self.watchdog_parameters(&p["watchdog"], available > 690., cx));
        }
        if dac && p["dac"].is_object() {
            if pane == 0 {
                let m = &p["dac"];
                let mut list = scroll(format!("dac-{}", self.id)).gap_4();
                let group = |key: &str, title, cx: &mut Cx| {
                    (!arr(&m[key]).is_empty())
                        .then(|| self.parameter_group(title, &m[key], "dac-change", cx))
                };
                let first = group("out1", "Channel 1 · PA4", cx);
                let second = group("out2", "Channel 2 · PA5", cx);
                let mut common = group("common", "Trigger & Routing", cx);
                if available > 690. {
                    // Keep the channel positions stable, using the shorter
                    // column for routing when only one output is active.
                    let mut left = col().flex_1().min_w_0().gap_4().children(first);
                    let mut right = col().flex_1().min_w_0().gap_4().children(second);
                    if arr(&m["out2"]).len() <= 1 {
                        right = right.children(common.take());
                    } else if arr(&m["out1"]).len() <= 1 {
                        left = left.children(common.take());
                    }
                    list = list.child(
                        div()
                            .flex()
                            .gap_4()
                            .flex_shrink_0()
                            .child(left)
                            .child(right),
                    );
                } else {
                    list = list.children(first).children(second);
                }
                list = list.children(common);
                return body.child(col().flex_1().min_h_0().child(list));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        }
        if i2c && p["i2c"].is_object() && pane == 0 {
            return body.child(self.communication_parameters(
                &p["i2c"],
                "i2c-change",
                available > 690.,
                cx,
            ));
        }
        if spi && p["spi"].is_object() {
            if pane == 0 {
                return body.child(self.communication_parameters(
                    &p["spi"],
                    "spi-change",
                    available > 690.,
                    cx,
                ));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        }
        if timer && p["timer"].is_object() && pane == 0 {
            return body.child(self.timer_parameters(p, available, cx));
        }
        if adc && p["active"] == true {
            if pane == 0 {
                return body.child(self.adc_parameters(&p["adc"], available + 40. >= 760., cx));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        }
        let mut content = scroll(format!("props{}{}", self.id, self.tab))
            .p_4()
            .bg(rgb(WHITE))
            .rounded_lg();
        let mode = if p["active"] != true {
            json!("Enabled")
        } else {
            p["mode"].as_str().map_or(json!("Enabled"), |s| json!(s))
        };
        if pane == 0 && self.id == "RCC" {
            for (key, label, value, opts) in branches::rcc(&self.state) {
                content = content.child(self.field(
                    label,
                    value.clone(),
                    opts,
                    "set-rcc",
                    json!({(key):value}),
                    &format!("/{key}"),
                    cx,
                ))
            }
        } else if pane == 0 {
            if p["active"] != true {
                content = content.child(note("请先使用左侧开关启用外设。"));
                return body.child(content);
            }
            if p["can"].is_object() {
                return body.child(self.can_parameters(&p["can"], available + 40. >= 760., cx));
            }
            let pages = arr(&self.state["nativeUsb"][&self.id]);
            if !pages.is_empty() {
                return body.child(self.property_view(pages, "usb-edit", cx));
            }
            if !arr(&p["modes"]).is_empty() {
                content = content.child(self.field(
                    "Mode",
                    mode.clone(),
                    choices(p["modes"].clone()),
                    "set-peripheral",
                    json!({"instance":self.id,"mode":mode,"params":p["params"]}),
                    "/mode",
                    cx,
                ))
            }
            let params = &p["params"];
            if let Some(bar) = peripherals::metrics(&self.state, &self.id, params) {
                content = content.child(bar)
            }
            let mut defaults = if self.id.starts_with("TIM") {
                peripherals::timer_fields(&self.state, &self.id, params)
            } else {
                json!({})
            };
            if let Some(specs) = p["paramSpecs"].as_object() {
                for (k, s) in specs {
                    defaults[k] = if s["values"].is_array() {
                        s["values"].clone()
                    } else {
                        s["default"].clone()
                    }
                }
            }
            if let Some(params) = p["params"].as_object() {
                for (k, v) in params {
                    if defaults[k].is_null()
                        && !self.id.starts_with("TIM")
                        && !k.starts_with("filter")
                    {
                        defaults[k] = v.clone()
                    }
                }
            }
            let mut groups = std::collections::BTreeMap::new();
            for (key, def) in defaults.as_object().unwrap() {
                let (order, label) = peripherals::group(&self.id, key);
                groups
                    .entry((order, label))
                    .or_insert_with(Vec::new)
                    .push((key, def));
            }
            for ((_, label), mut entries) in groups {
                let key = format!("{}:{label}", self.id);
                let open = !self.folded.contains(&key);
                content = content.child(
                    self.button(format!("fold{key}"), label, false, Action::Fold(key), cx)
                        .justify_start()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(gap())
                        .child(
                            note(if open { "−" } else { "+" })
                                .text_size(px(19.))
                                .text_color(rgb(BLUE)),
                        )
                        .bg(rgb(BG)),
                );
                if !open {
                    continue;
                }
                entries.sort_by_key(|(k, _)| {
                    !k.ends_with("Mode") && *k != "prescaler" && *k != "filterEnabled"
                });
                for (key, def) in entries {
                    let value = if !p["params"][key].is_null() {
                        &p["params"][key]
                    } else if !p["paramSpecs"][key]["default"].is_null() {
                        &p["paramSpecs"][key]["default"]
                    } else if def.is_array() {
                        &def[0]
                    } else {
                        def
                    };
                    if value.is_null() || value.is_object() || value.is_array() {
                        continue;
                    }
                    let mut patch = json!({});
                    patch[key] = value.clone();
                    content = content.child(self.field(
                        &peripherals::label(key),
                        value.clone(),
                        choices(def.clone()),
                        "set-peripheral",
                        json!({"instance":self.id,"mode":mode,"params":patch}),
                        &format!("/params/{key}"),
                        cx,
                    ))
                }
            }
            if defaults.as_object().unwrap().is_empty() {
                content = content.child(note("此实例的专用参数暂未迁移，请在原版中编辑。"))
            }
        } else if pane == 1 {
            return body.child(self.vectors(Some(&self.id), cx));
        } else if pane == 2 {
            for pin in arr(&self.state["pins"]).iter().filter(|v| {
                !v["signal"].is_null()
                    && (self.id == "GPIO"
                        || (dac && v["label"] == "DAC_EXTI9")
                        || owns_signal(&self.id, txt(&v["signal"])))
            }) {
                let name = txt(&pin["name"]);
                content = content.child(title(format!("{name}  ·  {}", txt(&pin["signal"]))));
                for (key, opts) in [
                    ("pull", json!(["none", "up", "down"])),
                    ("otype", json!(["pushpull", "opendrain"])),
                    ("speed", json!(["low", "medium", "high"])),
                ] {
                    if let Some(fixed) = peripherals::fixed_gpio(
                        pin,
                        key,
                        self.state["project"]["family"] == "STM32F1",
                    ) {
                        content = content.child(
                            row()
                                .px_2()
                                .h(px(46.))
                                .child(peripherals::label(key))
                                .child(gap())
                                .child(note(fixed)),
                        );
                        continue;
                    }
                    let val = pin[key].clone();
                    content = content.child(self.field(
                        &format!("{name} · {key}"),
                        val.clone(),
                        choices(opts),
                        "set-pin-attrs",
                        json!({"pin":name,"patch":{(key):val}}),
                        &format!("/patch/{key}"),
                        cx,
                    ))
                }
            }
        } else {
            for (i, d) in arr(&p["dma"]).iter().enumerate() {
                let req = txt(&d["request"]);
                let mut remaining = arr(&p["dma"]).to_vec();
                remaining.remove(i);
                content = content.child(
                    row()
                        .child(title(format!("{req} · {}", txt(&d["stream"]))))
                        .child(gap())
                        .child(self.button(
                            format!("remove-dma{i}"),
                            "Remove",
                            false,
                            Action::Request(
                                "set-peripheral-config",
                                json!({"instance":self.id,"patch":{"dma":remaining}}),
                            ),
                            cx,
                        )),
                );
                let mut fields = vec![
                    ("priority", json!(["low", "medium", "high", "veryhigh"])),
                    ("mode", json!(["normal", "circular"])),
                    ("memInc", json!([true, false])),
                    ("periphInc", json!([false, true])),
                ];
                if sdio || camera {
                    fields.retain(|(key, _)| *key != "periphInc");
                    if sdio && txt(&d["stream"]).contains("Stream") {
                        fields[1].1 = json!(["normal", "circular", "peripheral"]);
                    }
                    content = content.child(note("Peripheral / Memory · Word (32-bit)"));
                } else if !req.starts_with("DCMI") {
                    for name in ["memDataWidth", "periphDataWidth"] {
                        fields.push((name, json!(["byte", "halfword", "word"])));
                    }
                }
                if txt(&d["stream"]).contains("Stream") {
                    fields.push(("useFifo", json!([false, true])));
                    if d["useFifo"] == true {
                        fields.push((
                            "fifoThreshold",
                            json!(["full", "threeQuarter", "half", "quarter"]),
                        ));
                        for key in ["periphBurst", "memBurst"] {
                            fields.push((key, json!(["single", "inc4", "inc8", "inc16"])))
                        }
                    }
                }
                for (key, values) in fields {
                    let mut rows = p["dma"].clone();
                    if rows[i][key].is_null() {
                        rows[i][key] = values[0].clone()
                    }
                    content = content.child(self.field(
                        &format!("{req} · {}", peripherals::label(key)),
                        rows[i][key].clone(),
                        choices(values),
                        "set-peripheral-config",
                        json!({"instance":self.id,"patch":{"dma":rows}}),
                        &format!("/patch/dma/{i}/{key}"),
                        cx,
                    ))
                }
            }
            if arr(&p["dma"]).is_empty() {
                content = content.child(note("No DMA request assigned"))
            }
            if p["active"] == true {
                content = content.child(title("Add DMA Request"));
                for route in catalog::available(&self.state, p, routes) {
                    let mut rows = arr(&p["dma"]).to_vec();
                    let label = format!(
                        "＋   {}    →    {}",
                        txt(&route["request"]),
                        txt(&route["stream"])
                    );
                    rows.push(route);
                    content = content.child(
                        self.button(
                            label.clone(),
                            label,
                            false,
                            Action::Request(
                                "set-peripheral-config",
                                json!({"instance":self.id,"patch":{"dma":rows}}),
                            ),
                            cx,
                        )
                        .justify_start(),
                    )
                }
            }
        }
        body.child(content)
    }
    pub fn clock(&self, cx: &mut Cx) -> Div {
        let c = &self.state["clock"];
        let mut panel = scroll("clock")
            .p_5()
            .child(
                row()
                    .child(title("时钟配置"))
                    .child(gap())
                    .child(self.button(
                        "resetClock",
                        "恢复自动计算",
                        false,
                        Action::Request("set-clock", V::Null),
                        cx,
                    )),
            )
            .child(clock::diagram(&self.state));
        let mut target = card().child(title("Clock Targets")).child(self.field(
            "Target HCLK (Hz)",
            c["hclk"].clone(),
            vec![],
            "target-hclk",
            json!({"hz":c["hclk"]}),
            "/hz",
            cx,
        ));
        if self.state["rcc"]["hse"] != "off" {
            target = target.child(self.field(
                "HSE (Hz)",
                c["hseHz"].clone(),
                vec![],
                "set-hse-frequency",
                json!({"freqHz":c["hseHz"]}),
                "/freqHz",
                cx,
            ))
        }
        for d in arr(&self.state["diagnostics"]) {
            if txt(&d["code"]).contains("CLOCK") || txt(&d["code"]).contains("PLL") {
                target = target.child(note(show(&d["message"])).text_color(rgb(0xb95618)))
            }
        }
        let fields = clock::fields(&self.state);
        let mut overrides = self.state["clockOverrides"].clone();
        for (key, _, v, _) in &fields {
            overrides[*key] = v.clone()
        }
        let mut pll = card().child(title("System Clock & Buses"));
        let mut sinks = card().child(title("Peripheral Clocks"));
        let rtc = &self.state["objectConfigs"]["RTC"];
        if !txt(&rtc["mode"]).is_empty() && rtc["mode"] != "Disabled" {
            let profile = &self.state["nativeClock"];
            let opts = if profile["lsePin"] == true {
                json!(["lse", "lsi", "hse"])
            } else {
                json!(["lsi", "hse"])
            };
            sinks=sinks.child(self.field("RTC Source",profile["rtcSource"].clone(),choices(opts),"set-peripheral",
              json!({"instance":"RTC","mode":rtc["mode"],"params":{"clockSource":profile["rtcSource"]}}),"/params/clockSource",cx))
        }
        for (is_branch, items) in [(false, fields), (true, branches::fields(&self.state))] {
            for (key, label, value, opts) in items {
                let mut patch = overrides.clone();
                patch[key] = value.clone();
                let field = self.field(
                    label,
                    value,
                    opts,
                    "set-clock",
                    patch,
                    &format!("/{key}"),
                    cx,
                );
                if is_branch {
                    sinks = sinks.child(field)
                } else {
                    pll = pll.child(field)
                }
            }
        }
        let mut rcc = card().child(title("Oscillators & Clock Output"));
        for (key, label, value, opts) in branches::rcc(&self.state) {
            rcc = rcc.child(self.field(
                label,
                value.clone(),
                opts,
                "set-rcc",
                json!({(key):value}),
                &format!("/{key}"),
                cx,
            ))
        }
        panel = panel.child(
            row()
                .items_start()
                .flex_shrink_0()
                .child(col().flex_1().min_w_0().child(target).child(pll))
                .child(col().flex_1().min_w_0().child(sinks).child(rcc)),
        );
        col().flex_1().min_h_0().child(panel)
    }
    pub fn code(&self, cx: &mut Cx) -> Div {
        let p = &self.state["project"];
        let mut root = col().flex_1().min_h_0().p_5().child(
            row()
                .child(self.button("config", "工程信息", self.tab == 0, Action::Tab(0), cx))
                .child(self.button("files", "工程结构与代码", self.tab == 1, Action::Tab(1), cx))
                .child(gap())
                .child(self.primary(
                    "generate",
                    "生成代码",
                    Action::Request("generate", V::Null),
                    cx,
                )),
        );
        if self.tab == 0 {
            let mut settings = card()
                .child(title(show(&p["name"])))
                .child(note(show(&p["path"])));
            for (k, opts) in [
                ("name", json!([])),
                ("sdkPath", json!([])),
                ("heapSize", json!([])),
                ("stackSize", json!([])),
                ("sdkCopyAll", json!([])),
                ("toolchain", json!(["mdk", "cmake-gcc"])),
                ("sdkMode", json!(["copy", "reference"])),
                ("structure", json!(["current", "legacy"])),
            ] {
                let value = p[k].clone();
                settings = settings.child(self.field(
                    k,
                    value.clone(),
                    choices(opts),
                    "update-project",
                    json!({(k):value}),
                    &format!("/{k}"),
                    cx,
                ))
            }
            for k in [
                "keepUserCode",
                "backupGenerated",
                "peripheralPair",
                "deleteUnused",
            ] {
                let v = &p["codegenFlags"][k];
                settings = settings.child(self.field(
                    k,
                    v.clone(),
                    vec![],
                    "update-project",
                    json!({"codegenFlags":{(k):v}}),
                    &format!("/codegenFlags/{k}"),
                    cx,
                ))
            }
            for k in ["freertos", "lvgl"] {
                let v = p["middlewareConfig"][k]["enabled"] == true;
                settings = settings.child(self.field(
                    k,
                    json!(v),
                    vec![],
                    "update-project",
                    json!({"middleware":{(k):{"enabled":v}}}),
                    &format!("/middleware/{k}/enabled"),
                    cx,
                ))
            }
            root = root.child(scroll("options").child(settings))
        } else {
            let mut files = scroll("tree").max_w(px(320.));
            for (i, f) in self.files.iter().enumerate() {
                files = files.child(
                    self.button(
                        format!("file{i}"),
                        show(&f["path"]),
                        i == self.file,
                        Action::File(i),
                        cx,
                    )
                    .justify_start()
                    .truncate(),
                )
            }
            let text = self
                .files
                .get(self.file)
                .map(|v| show(&v["content"]))
                .unwrap_or_default();
            root = root.child(
                div().flex().gap_3().min_h_0().flex_1().child(files).child(
                    scroll(format!("code{}", self.file))
                        .bg(rgb(WHITE))
                        .p_4()
                        .child(div().font_family("Consolas").child(text)),
                ),
            )
        }
        root
    }
}
