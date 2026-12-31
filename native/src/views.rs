use super::*;
impl HiCode {
    pub fn open(&self, d: &V) -> Action {
        let short = txt(&d["id"]).split('/').next_back().unwrap_or("");
        let file = workspace()
            .join(short)
            .join(format!("{}.mgproj", short.to_ascii_lowercase()));
        if file.exists() {
            Action::Request("open-recent", json!({"path":file}))
        } else {
            Action::Request(
                "open-device",
                json!({"packId":d["packId"],"deviceId":d["id"],"initializePins":true}),
            )
        }
    }
    pub fn home(&self, w: &Window, cx: &mut Cx) -> Div {
        let mut cards = row().gap_4().my(px(21.)).flex_shrink_0();
        for prefix in [
            "STM32F072CBT",
            "STM32F103C8T",
            "STM32F407VET",
            "STM32F429ZIT",
        ] {
            if let Some(d) = arr(&self.info["devices"])
                .iter()
                .find(|d| txt(&d["name"]).starts_with(prefix))
            {
                let key = format!("common{prefix}");
                let hover = self.hover_progress(&key);
                cards = cards.child(
                    self.button(key, "", false, self.open(d), cx)
                        .flex_1()
                        .min_w_0()
                        .h(px(155.))
                        .flex_col()
                        .gap_0()
                        .items_start()
                        .justify_center()
                        .px(px(22.))
                        .rounded(px(14.))
                        .border_1()
                        .border_color(rgb(art::mix(LINE, 0xaec6ff, hover)))
                        .child(
                            div()
                                .size(px(42.))
                                .rounded_lg()
                                .bg(rgb(TINT))
                                .flex()
                                .items_center()
                                .justify_center()
                                .child(icon("cpu", 24.)),
                        )
                        .child(
                            title(show(&d["name"]))
                                .mt(px(19.))
                                .mb(px(6.))
                                .text_size(px(16.)),
                        )
                        .child(note(format!(
                            "{}　·　{} KB Flash",
                            txt(&d["packages"][0]),
                            d["flashKB"]
                        ))),
                )
            }
        }
        let compact = f32::from(w.viewport_size().width) < 980.;
        let mut content = col()
            .gap_0()
            .w_full()
            .max_w(px(1120.))
            .flex_shrink_0()
            .px(px(if compact { 16. } else { 38. }))
            .my(px(f32::from(w.viewport_size().height) * 0.06));
        let hero = row()
            .h(px(288.))
            .flex_shrink_0()
            .pl(px(if compact { 24. } else { 52. }))
            .pr(px(if compact { 24. } else { 62. }))
            .rounded(px(19.))
            .border_1()
            .border_color(rgb(0xe0e7f3))
            .bg(linear_gradient(
                115.,
                linear_color_stop(rgb(WHITE), 0.2),
                linear_color_stop(rgb(0xe5edff), 1.),
            ))
            .child(
                col()
                    .gap_0()
                    .w(px(350.))
                    .child(
                        note("HiCode　 /　 STM32")
                            .text_size(px(14.))
                            .text_color(rgb(BLUE))
                            .font_weight(FontWeight::SEMIBOLD),
                    )
                    .child(
                        title("新建工程")
                            .mt(px(17.))
                            .text_size(px(38.))
                            .font_weight(FontWeight::BOLD),
                    )
                    .child(
                        note("从芯片选型、引脚和时钟配置，到生成标准库工程。")
                            .mt_3()
                            .mb_5()
                            .text_size(px(15.)),
                    )
                    .child(
                        self.primary("choose", "选择芯片", Action::Go(Page::Devices), cx)
                            .w(px(152.))
                            .text_size(px(15.))
                            .h(px(40.)),
                    ),
            )
            .child(gap())
            .child(
                img(engine::root().join("native/target/mini.svg"))
                    .size(px(266.))
                    .mr_8(),
            );
        content = content
            .child(hero)
            .child(
                row()
                    .mt(px(36.))
                    .child(title("常用芯片").text_size(px(20.)))
                    .child(gap())
                    .child(
                        self.button(
                            "home-packs",
                            "器件包管理",
                            false,
                            Action::Library(packages::Event::Open),
                            cx,
                        )
                        .bg(transparent_black()),
                    ),
            )
            .child(cards)
            .child(title("最近项目").text_size(px(20.)).mb_2());
        if self.recents.is_empty() {
            content = content.child(note("还没有项目，选择芯片开始创建。"))
        }
        for (i, path) in self.recents.iter().enumerate() {
            let name = path
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            let chip = path
                .parent()
                .and_then(|p| p.file_name())
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            content = content.child(
                row()
                    .py_1()
                    .border_b_1()
                    .border_color(rgb(LINE))
                    .child(
                        self.button(
                            format!("recent{i}"),
                            name,
                            false,
                            Action::Request("open-recent", json!({"path":path})),
                            cx,
                        )
                        .flex_1()
                        .justify_start()
                        .bg(transparent_black())
                        .child(gap())
                        .child(note(chip)),
                    )
                    .child(
                        self.button(format!("forget{i}"), "", false, Action::Forget(i), cx)
                            .bg(transparent_black())
                            .w(px(32.))
                            .px_0()
                            .gap_0(),
                    ),
            )
        }
        col()
            .flex_1()
            .min_h_0()
            .bg(rgb(0xf5f8fd))
            .child(scroll("home-scroll").items_center().child(content))
    }
    pub fn match_pins(&self) -> Vec<(String, String)> {
        let q = self.pin_query.trim().to_ascii_uppercase();
        if q.is_empty() {
            return Vec::new();
        }
        let mut hits = Vec::new();
        for p in arr(&self.state["pins"]) {
            let name = txt(&p["name"]);
            let matches = |s: &str| s.to_uppercase().contains(&q);
            let assigned = txt(&p["signal"]);
            let matched = arr(&p["candidates"]).iter().map(txt).find(|s| matches(s));
            if matches(name) || matches(txt(&p["label"])) || matches(assigned) || matched.is_some()
            {
                let label = if matches(assigned) {
                    assigned
                } else {
                    matched.unwrap_or(assigned)
                };
                hits.push((name.to_owned(), label.to_owned()));
            }
        }
        hits.sort_by_key(|(name, label)| (name != &q, label != &q, !name.starts_with(&q)));
        hits
    }
    pub fn chip(&self, w: &Window, cx: &mut Cx) -> Div {
        let mut side = scroll("peripherals").gap_1().pl_3().pr_5();
        let mut groups = std::collections::BTreeMap::<(u8, &str, &str), Vec<&V>>::new();
        let mut stacks = vec![];
        for id in ["FreeRTOS", "LVGL"] {
            stacks.push(json!({"instance":id,"middleware":true,"active":self.state["project"]["middlewareConfig"][id.to_lowercase()]["enabled"]}))
        }
        if self.state["project"]["family"] != "STM32F0" {
            if let Some(controller) = arr(&self.state["peripherals"]).iter().find(|p| {
                p["active"] == true
                    && matches!(txt(&p["instance"]), "USB" | "USB_OTG_FS" | "USB_OTG_HS")
            }) {
                let id = txt(&controller["instance"]);
                let params = &self.state["objectConfigs"][id]["params"];
                let role = txt(&params["usbRole"]);
                for (name, allowed) in [
                    ("USB_DEVICE", role != "host"),
                    ("USB_HOST", matches!(role, "host" | "otg")),
                ] {
                    if allowed {
                        stacks.push(json!({"instance":name,"controller":id,"active":params["stackEnabled"]!=false}))
                    }
                }
            }
        }
        let dma = json!({"instance":"DMA"});
        let nvic = json!({"instance":"NVIC"});
        for p in arr(&self.state["peripherals"])
            .iter()
            .filter(|p| p["instance"] != "NVIC" && p["instance"] != "DMA")
            .chain([&dma, &nvic])
            .chain(stacks.iter())
        {
            let id = txt(&p["instance"]);
            let group = if p["middleware"] == true || p["controller"].is_string() {
                (6, "中间件", "layers")
            } else if ["TIM", "RTC", "LPTIM"].iter().any(|s| id.starts_with(s)) {
                (3, "定时器", "clock")
            } else if ["ADC", "DAC", "COMP", "TSC", "TOUCH"]
                .iter()
                .any(|s| id.starts_with(s))
            {
                (2, "模拟外设", "wave")
            } else if ["I2S", "SAI", "DCMI", "IRTIM"]
                .iter()
                .any(|s| id.starts_with(s))
            {
                (4, "多媒体", "layers")
            } else if matches!(id, "CRC" | "RNG" | "HASH" | "CRYP") {
                (7, "计算", "grid")
            } else if matches!(id, "LTDC" | "DMA2D") {
                (8, "显示", "layers")
            } else if matches!(id, "SysTick" | "EXTI") {
                (5, "系统时基与中断", "clock")
            } else if [
                "USART", "UART", "I2C", "FMPI2C", "SPI", "CAN", "CEC", "ETH", "HDMI", "USB",
                "SDIO", "FSMC", "FMC", "SPDIF",
            ]
            .iter()
            .any(|s| id.starts_with(s))
            {
                (1, "通信接口", "link")
            } else {
                (0, "内核与系统", "cpu")
            };
            if id.to_uppercase().contains(&self.query.to_uppercase())
                || (id == "Debug" && "SYS".contains(&self.query.to_uppercase()))
                || group.1.contains(&self.query)
            {
                groups.entry(group).or_default().push(p)
            }
        }
        let mut y = 0.;
        let mut marker = None;
        let mut items = Vec::new();
        for ((_, g, symbol), mut ps) in groups {
            let order = ["RCC", "Debug", "GPIO", "IWDG", "WWDG", "DMA", "NVIC"];
            ps.sort_by_key(|p| {
                order
                    .iter()
                    .position(|id| p["instance"] == *id)
                    .unwrap_or(order.len())
            });
            let (open, t) = self.group_state(g);
            let header = self
                .button(format!("group-{g}"), "", false, Action::Group(g.into()), cx)
                .px_1()
                .gap_2()
                .w_full()
                .justify_start()
                .font_weight(FontWeight::SEMIBOLD)
                .child(icon(symbol, 17.))
                .child(g)
                .child(gap())
                .child(note(ps.len().to_string()))
                .child(icon(if open { "down" } else { "right" }, 14.));
            items.push(div().flex_shrink_0().child(header));
            y += 38.;
            if t == 0. {
                continue;
            }
            let height = ps.len() as f32 * 38. - 4.;
            let mut section = col()
                .gap_1()
                .overflow_hidden()
                .flex_shrink_0()
                .h(px(height * t));
            for (i, p) in ps.into_iter().enumerate() {
                let id = txt(&p["instance"]);
                let on = self.system_gate(id).unwrap_or(p["active"] == true);
                let t = self
                    .switching
                    .as_ref()
                    .filter(|(name, _)| name == id)
                    .map(|(_, start)| (start.elapsed().as_secs_f32() / 0.32).min(1.))
                    .unwrap_or(1.);
                let k = 1. - art::switch(t * 0.32);
                let track = art::ease(t * 0.32 / 0.24, 0.25, 0.1, 0.25, 1.);
                let track = if on { track } else { 1. - track };
                let thumb = if on { 1. - k } else { k };
                let mode = if on {
                    V::Null
                } else {
                    json!(p["modes"][0].as_str().unwrap_or("Enabled"))
                };
                let mut item = row().gap_0().flex_shrink_0().rounded_md().child(
                    self.button(
                        format!("per{id}"),
                        if id == "Debug" {
                            "SYS".to_owned()
                        } else {
                            id.to_string()
                        },
                        self.id == id,
                        if p["middleware"] == true {
                            Action::Middleware(id.into())
                        } else if p["controller"].is_string() {
                            Action::UsbStack(show(&p["controller"]), id == "USB_HOST")
                        } else {
                            Action::Select(id.into())
                        },
                        cx,
                    )
                    .justify_start()
                    .pl(px(35.))
                    .when(self.id == id, |s| s.font_weight(FontWeight::SEMIBOLD))
                    .bg(transparent_black())
                    .flex_1()
                    .truncate(),
                );
                {
                    let action = if self.system_gate(id).is_some() {
                        Action::Gate(id.to_owned(), !on)
                    } else if id == "Debug" || id == "SysTick" {
                        let (key, value) = if id == "Debug" {
                            ("debug", json!(if on { "No Debug" } else { "Serial Wire" }))
                        } else {
                            ("enabled", json!(!on))
                        };
                        Action::Request(
                            "system-change",
                            json!({"instance":id,"key":key,"value":value,"sidebar":true,"on":!on}),
                        )
                    } else if p["middleware"] == true {
                        Action::Request(
                            "middleware-toggle",
                            json!({"id":id,"value":!on,"stack":id}),
                        )
                    } else if p["controller"].is_string() {
                        Action::Request(
                            "usb-edit",
                            json!({"id":p["controller"],"key":"stack","value":if on{"Disabled"}else{"Enabled"},"stack":id}),
                        )
                    } else {
                        Action::Request("set-peripheral", json!({"instance":id,"mode":mode}))
                    };
                    item = item.child(
                        self.button(format!("toggle{id}"), "", false, action, cx)
                            .bg(transparent_black())
                            .w(px(40.))
                            .px_0()
                            .gap_0()
                            .child(
                                div()
                                    .rounded_full()
                                    .w(px(29.))
                                    .h(px(17.))
                                    .bg(rgb(art::mix(0xd5dfee, BLUE, track)))
                                    .child(
                                        div()
                                            .relative()
                                            .top(px(2.))
                                            .left(px(2. + 12. * thumb))
                                            .size(px(13.))
                                            .rounded_full()
                                            .bg(rgb(WHITE))
                                            .shadow_sm(),
                                    ),
                            ),
                    )
                }
                if self.id == id && t == 1. {
                    marker = Some(y + i as f32 * 38.)
                }
                section = section.child(item);
            }
            y += height * t + 4.;
            items.push(section);
        }
        side = side
            .relative()
            .children(self.rail.mark(marker, true))
            .children(items);
        let left = col()
            .w(px(pin_widths(w).0))
            .gap_0()
            .h_full()
            .flex_shrink_0()
            .bg(rgb(WHITE))
            .border_r_1()
            .border_color(rgb(LINE))
            .child(
                row()
                    .px_5()
                    .h(px(58.))
                    .flex_shrink_0()
                    .border_b_1()
                    .border_color(rgb(LINE))
                    .child(title("外设配置").text_size(px(15.))),
            )
            .child(
                self.textbox(Target::Search, "搜索外设", cx)
                    .mx_4()
                    .my_3()
                    .flex_shrink_0(),
            )
            .child(side);
        let body = div().flex().flex_1().min_h_0().child(left);
        if self.page == Page::Params {
            return body.child(self.params(w, cx));
        }
        let pins = arr(&self.state["packagePins"]);
        let list = self.list;
        let target = if list { 76. } else { 0. };
        let tabs = row()
            .relative()
            .gap_0()
            .p(px(3.))
            .rounded_lg()
            .bg(rgb(0xf0f4fa))
            .child(
                div()
                    .absolute()
                    .top(px(3.))
                    .left(px(3. + self.list_rail.position(Some(target)).unwrap()))
                    .w(px(76.))
                    .h(px(30.))
                    .rounded_md()
                    .bg(rgb(WHITE))
                    .shadow_sm(),
            )
            .child(
                self.button("package-view", "封装", false, Action::List(false), cx)
                    .w(px(76.))
                    .h(px(30.))
                    .text_color(rgb(if list { MUTED } else { BLUE })),
            )
            .child(
                self.button("list", "列表", false, Action::List(true), cx)
                    .w(px(76.))
                    .h(px(30.))
                    .text_color(rgb(if list { BLUE } else { MUTED })),
            );
        let (left_width, right_width) = pin_widths(w);
        let center_width = f32::from(w.viewport_size().width) - left_width - right_width;
        let toolbar = row()
            .h(px(58.))
            .flex_shrink_0()
            .border_b_1()
            .border_color(rgb(LINE))
            .px(px(if center_width < 490. { 8. } else { 20. }))
            .bg(rgb(WHITE))
            .child(tabs)
            .child(gap())
            .child(
                self.textbox(Target::Pin, "搜索引脚或信号", cx)
                    .w(px((center_width - 274.).clamp(122., 224.))),
            )
            .child(self.button("undo", "", false, Action::Request("undo-pin", V::Null), cx));
        let mut stage = col().relative().gap_0().flex_1().min_w_0().child(toolbar);
        let mut popup = None;
        if !self.pin_query.trim().is_empty() {
            let hits = self.match_pins();
            let mut found = scroll("signal-search")
                .track_scroll(&self.pin_scroll)
                .gap_0()
                .bg(rgb(WHITE))
                .px_2();
            for (idx, (name, label)) in hits.iter().enumerate() {
                found = found.child(
                    self.button(
                        format!("match-{name}"),
                        name.clone(),
                        self.pin_index == idx,
                        Action::Pin(name.clone()),
                        cx,
                    )
                    .justify_start()
                    .child(note(label.clone()))
                    .flex_shrink_0(),
                );
            }
            if hits.is_empty() {
                found = found.child(note("没有匹配的引脚或信号").p_2());
            }
            let t = 1. - (1. - (self.pin_start.elapsed().as_secs_f32() / 0.18).min(1.)).powi(3);
            popup = Some(
                col()
                    .absolute()
                    .top(px(45. + 6. * t))
                    .right(px(72.))
                    .w(px(260.))
                    .opacity(t)
                    .occlude()
                    .rounded_lg()
                    .bg(rgb(WHITE))
                    .shadow_lg()
                    .border_1()
                    .border_color(rgb(LINE))
                    .overflow_hidden()
                    .h(px(36. * hits.len().clamp(1, 4) as f32 + 4.))
                    .child(found),
            );
        }
        let enter = art::ease(
            (self.content_start.elapsed().as_secs_f32() / 0.22).min(1.),
            0.,
            0.,
            0.58,
            1.,
        );
        let signals: HashMap<_, _> = arr(&self.state["pins"])
            .iter()
            .map(|p| (txt(&p["name"]), txt(&p["signal"])))
            .collect();
        if list {
            let mut rows = scroll("pins").p_3().gap_1();
            for (i, p) in pins.iter().enumerate() {
                let name = txt(&p["name"]);
                rows = rows.child(
                    self.button(
                        format!("pad{i}"),
                        name.to_owned(),
                        name == self.pin,
                        Action::Pin(name.to_owned()),
                        cx,
                    )
                    .justify_start()
                    .child(gap())
                    .child(note(signals.get(name).copied().unwrap_or("").to_owned()))
                    .child(div().w(px(40.)))
                    .child(show(&p["number"])),
                )
            }
            stage = stage.child(rows.relative().top(px(5. * (1. - enter))).opacity(enter));
        } else {
            let mut legend = row()
                .absolute()
                .bottom(px(16.))
                .left(px(18.))
                .bg(rgb(WHITE))
                .border_1()
                .border_color(rgb(LINE))
                .h(px(36.))
                .rounded_lg()
                .px_3()
                .shadow_sm();
            for (label, color) in [
                ("未分配", 0xe4ebf4),
                ("电源", 0xffdcab),
                ("系统", 0xe3ddff),
                ("已分配", 0xb9efdf),
                ("选中", BLUE),
            ] {
                legend = legend.child(
                    row()
                        .gap_1()
                        .child(div().size(px(11.)).rounded_sm().bg(rgb(color)))
                        .child(note(label)),
                );
            }
            let zoom = row()
                .absolute()
                .bottom(px(16.))
                .right(px(18.))
                .gap_0()
                .bg(rgb(WHITE))
                .border_1()
                .border_color(rgb(LINE))
                .rounded_lg()
                .shadow_sm()
                .child(
                    self.button("minus", "", false, Action::Zoom(-0.15), cx)
                        .w(px(35.)),
                )
                .child(
                    self.button(
                        "fit",
                        format!("{:.0}%", self.zoom * 100.),
                        false,
                        Action::Zoom(0.),
                        cx,
                    )
                    .w(px(64.)),
                )
                .child(
                    self.button("plus", "", false, Action::Zoom(0.15), cx)
                        .w(px(35.)),
                );
            let zoom = zoom.child(
                self.button("reset-zoom", "", false, Action::Zoom(0.), cx)
                    .w(px(36.))
                    .child(icon("fit", 16.)),
            );
            stage = stage.child(
                div()
                    .relative()
                    .flex_1()
                    .min_h_0()
                    .child(dot_grid())
                    .child(
                        div()
                            .id("diagram")
                            .relative()
                            .top(px(5. * (1. - enter)))
                            .opacity(enter)
                            .size_full()
                            .flex_1()
                            .min_h_0()
                            .overflow_scroll()
                            .child(self.package(w, cx)),
                    )
                    .when(f32::from(w.viewport_size().width) > 1090., |s| {
                        s.child(legend)
                    })
                    .child(zoom),
            )
        }
        if let Some(popup) = popup {
            stage = stage.child(popup)
        }
        let mut right = col()
            .h_full()
            .w(px(pin_widths(w).1))
            .flex_shrink_0()
            .bg(rgb(WHITE))
            .border_l_1()
            .border_color(rgb(LINE))
            .gap_0()
            .child(
                row()
                    .h(px(58.))
                    .px_5()
                    .flex_shrink_0()
                    .border_b_1()
                    .border_color(rgb(LINE))
                    .child(title("引脚配置").text_size(px(15.)))
                    .child(gap())
                    .children(
                        pins.iter()
                            .find(|p| p["name"] == self.pin)
                            .map(|p| note(format!("PIN    {}", show(&p["number"])))),
                    ),
            );
        let mut props = scroll("pin-props").p_5().track_scroll(&self.props_scroll);
        if let Some(p) = arr(&self.state["pins"])
            .iter()
            .find(|p| p["name"] == self.pin)
        {
            props = props.child(
                row()
                    .child(
                        div()
                            .size(px(42.))
                            .bg(rgb(TINT))
                            .rounded_lg()
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(icon("pin", 20.)),
                    )
                    .child(
                        col()
                            .gap_0()
                            .child(title(self.pin.clone()).text_size(px(20.)))
                            .child(note(if p["signal"].is_string() {
                                show(&p["signal"])
                            } else {
                                "未分配".into()
                            })),
                    )
                    .child(gap())
                    .when(p["signal"].is_string(), |s| {
                        s.child(
                            self.button(
                                "reset",
                                "复位",
                                false,
                                Action::Request("assign", json!({"pin":self.pin,"signal":null})),
                                cx,
                            )
                            .border_1()
                            .border_color(rgb(LINE))
                            .px_2()
                            .h(px(28.)),
                        )
                    }),
            );
            let mut tabs = row()
                .relative()
                .gap_0()
                .flex_shrink_0()
                .border_b_1()
                .border_color(rgb(LINE));
            for (i, label) in ["功能选择", "电气参数"].into_iter().enumerate() {
                tabs = tabs.child(
                    self.button(format!("pin-tab{i}"), label, false, Action::PinTab(i), cx)
                        .w(px(84.))
                        .text_color(rgb(if i == self.pin_tab { BLUE } else { INK })),
                )
            }
            props = props.child(
                tabs.child(
                    div()
                        .absolute()
                        .left(px(10.
                            + 84.
                                * Self::tween(
                                    self.pin_tab_start,
                                    self.pin_from,
                                    self.pin_tab as f32,
                                )))
                        .bottom_0()
                        .w(px(64.))
                        .h(px(2.))
                        .bg(rgb(BLUE)),
                ),
            );
            if self.pin_tab == 1 {
                if p["signal"].is_null() {
                    props = props.child(note("请先分配引脚功能"))
                } else {
                    for (key, label, opts) in [
                        ("pull", "Pull-up / Pull-down", json!(["none", "up", "down"])),
                        ("otype", "Output Type", json!(["pushpull", "opendrain"])),
                        (
                            "speed",
                            "GPIO Speed",
                            if self.state["project"]["family"] == "STM32F4" {
                                json!(["low", "medium", "high", "veryhigh"])
                            } else {
                                json!(["low", "medium", "high"])
                            },
                        ),
                        ("init", "初始电平", json!(["low", "high"])),
                    ] {
                        if key == "init" && p["signal"] != "GPIO_Output" {
                            continue;
                        }
                        if let Some(fixed) = peripherals::fixed_gpio(
                            p,
                            key,
                            self.state["project"]["family"] == "STM32F1",
                        ) {
                            props = props.child(note(label)).child(
                                row()
                                    .px_2()
                                    .h(px(32.))
                                    .rounded_md()
                                    .bg(rgb(BG))
                                    .child(fixed),
                            );
                            continue;
                        }
                        let value = if p[key].is_null() {
                            opts[0].clone()
                        } else {
                            p[key].clone()
                        };
                        let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
                        let capture = anchor.clone();
                        let edit = Edit {
                            anchor,
                            label: label.into(),
                            input: show(&value),
                            values: arr(&opts).to_vec(),
                            op: "set-pin-attrs",
                            payload: json!({"pin":self.pin,"patch":{(key):value}}),
                            path: format!("/patch/{key}"),
                            is_num: false,
                            bounds: None,
                        };
                        props = props.child(note(label)).child(
                            div()
                                .w_full()
                                .on_children_prepainted(move |bounds, _, _| {
                                    capture.set(bounds.last().copied())
                                })
                                .child(
                                    self.button(
                                        format!("pin-{key}"),
                                        show(&value),
                                        false,
                                        Action::Edit(edit),
                                        cx,
                                    )
                                    .border_1()
                                    .border_color(rgb(LINE))
                                    .justify_start()
                                    .child(gap())
                                    .w_full()
                                    .child(icon("down", 14.)),
                                ),
                        )
                    }
                }
                let exti = arr(&self.state["pins"]).iter().find(|candidate| {
                    candidate["index"] == p["index"] && candidate["extiMode"].is_string()
                });
                let label = format!("EXTI {}", show(&p["index"]));
                props = props.child(note(label.clone()));
                if let Some(used) = exti.filter(|q| q["name"] != p["name"]) {
                    props = props.child(note(format!(
                        "{} 已占用，前往 EXTI 切换引脚。",
                        show(&used["name"])
                    )));
                } else if p["signal"].is_null()
                    || (p["signal"] == "GPIO_Input" && p["label"] != "DAC_EXTI9")
                {
                    let input = match txt(&p["extiMode"]) {
                        "interrupt" => "中断",
                        "event" => "事件",
                        _ => "禁用",
                    };
                    let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
                    let capture = anchor.clone();
                    let edit = Edit {
                        anchor,
                        label,
                        input: input.into(),
                        values: vec![json!("禁用"), json!("中断"), json!("事件")],
                        op: "pin-exti",
                        payload: json!({"pin":self.pin,"line":p["index"],"edge":p["extiEdge"].as_str().unwrap_or("rising"),"fromPin":true}),
                        path: String::new(),
                        is_num: false,
                        bounds: None,
                    };
                    props = props.child(
                        div()
                            .w_full()
                            .on_children_prepainted(move |bounds, _, _| {
                                capture.set(bounds.last().copied())
                            })
                            .child(
                                self.button("pin-exti", input, false, Action::Edit(edit), cx)
                                    .w_full()
                                    .border_1()
                                    .border_color(rgb(LINE))
                                    .justify_start()
                                    .child(gap())
                                    .child(icon("down", 14.)),
                            ),
                    );
                } else {
                    props = props.child(note("引脚已占用"));
                }
                if p["signal"].is_string() {
                    props = props.child(self.field(
                        "用户标签",
                        json!(txt(&p["label"])),
                        vec![],
                        "set-label",
                        json!({"pin":self.pin,"label":""}),
                        "/label",
                        cx,
                    ));
                }
            } else {
                props = props.child(note("引脚功能").mt_2());
                let mut candidates = arr(&p["candidates"]).to_vec();
                candidates.sort_by_key(|v| !txt(v).starts_with("GPIO_"));
                let selected = candidates
                    .iter()
                    .position(|v| v == &p["signal"])
                    .map(|i| i as f32 * 37.);
                let mut options = col()
                    .gap(px(3.))
                    .relative()
                    .flex_shrink_0()
                    .children(self.signals.mark(selected, false));
                for sig in &candidates {
                    let on = p["signal"] == *sig;
                    let mut option = self
                        .button(
                            format!("assign{sig}"),
                            "",
                            on,
                            Action::Request("assign", json!({"pin":self.pin,"signal":sig})),
                            cx,
                        )
                        .justify_start()
                        .gap_0()
                        .bg(transparent_black())
                        .px_2()
                        .child(
                            div()
                                .size(px(14.))
                                .rounded_full()
                                .bg(rgb(WHITE))
                                .border(px(if on { 4. } else { 1. }))
                                .border_color(rgb(if on { BLUE } else { 0xb1c0d5 })),
                        )
                        .child(div().ml(px(10.)).font_family("Consolas").child(show(sig)));
                    if on {
                        option = option.child(gap()).child(icon("check", 14.))
                    }
                    options = options.child(option)
                }
                props = props.child(options);
                if !p["signal"].is_null() {
                    props = props.child(self.field(
                        "用户标签",
                        json!(txt(&p["label"])),
                        vec![],
                        "set-label",
                        json!({"pin":self.pin,"label":""}),
                        "/label",
                        cx,
                    ))
                }
            }
        }
        if !self.id.is_empty() {
            let port = self.current();
            let enabled = self.system_gate(&self.id).unwrap_or(port["active"] == true);
            let route = &port["route"];
            let linked = arr(&route["linked"]);
            let missing = arr(&route["missing"]);
            let options = arr(&route["options"]);
            let name = if self.id == "Debug" { "SYS" } else { &self.id };
            if self.pin.is_empty() {
                props = props
                    .child(row().child(icon("pin", 20.)).child(title(name.to_string())))
                    .child(note(if !enabled {
                        format!("打开左侧 {name} 开关后，可在这里配置引脚。")
                    } else if !options.is_empty() {
                        "选择空闲引脚分配信号。".into()
                    } else if self.id == "EXTI" {
                        "请在下方配置中选择中断线与 GPIO 引脚。".into()
                    } else if missing.is_empty() {
                        "当前配置无需分配外部引脚。".into()
                    } else {
                        "请检查引脚占用和封装支持情况。".into()
                    }));
            }
            if !linked.is_empty() {
                let mut links = row().flex_wrap().flex_shrink_0();
                for pin in linked {
                    links = links.child(self.button(
                        format!("link{pin}"),
                        show(pin),
                        self.pin == *pin,
                        Action::Pin(show(pin)),
                        cx,
                    ))
                }
                props = props.child(note("关联引脚").mt_3()).child(links);
            }
            if enabled && self.pin_tab == 0 && (!missing.is_empty() || !options.is_empty()) {
                let open = linked.is_empty() || (!missing.is_empty() ^ self.routes_toggled);
                if !linked.is_empty() {
                    props = props.child(
                        self.button(
                            "more-pins",
                            if missing.is_empty() {
                                "添加关联引脚"
                            } else {
                                "待分配信号"
                            },
                            false,
                            Action::ToggleRoutes,
                            cx,
                        )
                        .justify_start()
                        .flex_shrink_0()
                        .bg(rgb(TINT))
                        .child(gap())
                        .child(if open { "−" } else { "+" }),
                    );
                }
                if open {
                    let mut choices = col().flex_shrink_0().gap_1();
                    if !missing.is_empty() {
                        choices = choices.child(
                            note(format!(
                                "待分配 · {}",
                                missing.iter().map(txt).collect::<Vec<_>>().join("、")
                            ))
                            .text_color(rgb(BLUE)),
                        );
                    }
                    if options.is_empty() {
                        choices = choices.child(note("当前封装没有匹配的空闲引脚。"));
                    } else {
                        choices = choices.child(note("候选引脚").mt_2());
                    }
                    for option in options {
                        let pin = txt(&option["pin"]);
                        let signal = txt(&option["signal"]);
                        let busy = txt(&option["busy"]);
                        let reason = txt(&option["reason"]);
                        if busy.is_empty() && reason.is_empty() {
                            choices = choices.child(
                                self.button(
                                    format!("route-{pin}-{signal}"),
                                    pin.to_string(),
                                    false,
                                    Action::Request(
                                        "assign-route",
                                        json!({"instance":self.id,"pin":pin,"signal":signal}),
                                    ),
                                    cx,
                                )
                                .justify_start()
                                .px_2()
                                .child(note(signal.to_string()))
                                .child(gap())
                                .child(icon("plus", 14.)),
                            );
                        } else {
                            choices = choices.child(
                                row()
                                    .px_2()
                                    .py_1()
                                    .rounded_md()
                                    .bg(rgb(BG))
                                    .child(note(pin.to_string()))
                                    .child(
                                        col()
                                            .flex_1()
                                            .min_w_0()
                                            .gap_0()
                                            .child(note(signal.to_string()))
                                            .child(note(if reason.is_empty() {
                                                format!("已占用 · {busy}")
                                            } else {
                                                reason.to_owned()
                                            })),
                                    ),
                            );
                        }
                    }
                    props = props.child(self.memory_view.arrive(choices));
                }
            }
        } else if self.pin.is_empty() {
            props = props.child(note("选择左侧外设或点击芯片引脚"))
        }
        right = right.child(props);
        if matches!(self.id.as_str(), "NVIC" | "DMA") || !self.current().is_null() {
            right = right.child(
                self.primary(
                    "configure",
                    format!("配置 {}", if self.id == "Debug" { "SYS" } else { &self.id }),
                    Action::Go(Page::Params),
                    cx,
                )
                .h(px(40.))
                .justify_start()
                .child(gap())
                .child(icon("arrow", 17.).text_color(rgb(WHITE))),
            )
        }
        body.child(stage).child(right)
    }
}

pub fn dot_grid() -> impl IntoElement {
    canvas(
        |_, _, _| (),
        |bounds, _, window, _| {
            let mut x = 10.;
            while x < f32::from(bounds.size.width) {
                let mut y = 10.;
                while y < f32::from(bounds.size.height) {
                    window.paint_quad(fill(
                        Bounds::new(
                            point(bounds.left() + px(x), bounds.top() + px(y)),
                            size(px(1.6), px(1.6)),
                        ),
                        rgb(0xdce6f6),
                    ));
                    y += 20.;
                }
                x += 20.;
            }
        },
    )
    .absolute()
    .inset_0()
}
