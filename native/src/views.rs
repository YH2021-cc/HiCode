use super::*;
impl HiCode {
    fn open(&self, d: &V) -> Action {
        let short = txt(&d["id"]).split('/').next_back().unwrap_or("");
        let file = workspace().join(short).join(format!("{short}.mgproj"));
        if file.exists() {
            Action::Request("open-recent", json!({"path":file}))
        } else {
            Action::Request(
                "open-device",
                json!({"packId":d["packId"],"deviceId":d["id"]}),
            )
        }
    }
    pub fn home(&self, cx: &mut Cx) -> Div {
        let mut cards = row().gap_4();
        for prefix in ["STM32F103C8", "STM32F407ZG", "STM32F072CBT", "STM32F103ZET"] {
            if let Some(d) = arr(&self.info["devices"])
                .iter()
                .find(|d| txt(&d["name"]).starts_with(prefix))
            {
                cards = cards.child(
                    self.button(format!("common{prefix}"), "", false, self.open(d), cx)
                        .flex_1()
                        .h(px(128.))
                        .flex_col()
                        .items_start()
                        .rounded_xl()
                        .border_1()
                        .border_color(rgb(LINE))
                        .child(note("▦    STM32").text_color(rgb(BLUE)))
                        .child(title(show(&d["name"])))
                        .child(note(format!(
                            "{}   ·   {} KB Flash",
                            txt(&d["packages"][0]),
                            d["flashKB"]
                        ))),
                )
            }
        }
        let mut recent = card().child(title("最近项目"));
        for (i, path) in self.recents.iter().enumerate() {
            recent = recent.child(
                row()
                    .child(
                        self.button(
                            format!("recent{i}"),
                            path.display().to_string(),
                            false,
                            Action::Request("open-recent", json!({"path":path})),
                            cx,
                        )
                        .justify_start()
                        .truncate()
                        .flex_1(),
                    )
                    .child(self.button(
                        format!("forget{i}"),
                        "移除记录",
                        false,
                        Action::Forget(i),
                        cx,
                    )),
            )
        }
        if self.recents.is_empty() {
            recent = recent.child(note(
                "尚无最近项目。选择芯片开始创建，或将 .mgproj 文件拖到 HiCode 可执行文件上打开。",
            ))
        }
        let mut graphic = div()
            .relative()
            .size(px(194.))
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap_2()
            .rounded_xl()
            .bg(rgb(0x233550))
            .shadow_lg()
            .text_color(rgb(0xe4edff))
            .child(title("Hi").text_size(px(44.)))
            .child(title("STM32F072CBTx"))
            .child(note("LQFP48   /   Cortex-M0").text_color(rgb(0xb8ccee)));
        for i in 0..12 {
            for side in 0..4 {
                let p = 12. + i as f32 * 15.;
                let (x, y, a, b) = match side {
                    0 => (-10., p, 10., 6.),
                    1 => (194., p, 10., 6.),
                    2 => (p, -10., 6., 10.),
                    _ => (p, 194., 6., 10.),
                };
                graphic = graphic.child(
                    div()
                        .absolute()
                        .left(px(x))
                        .top(px(y))
                        .w(px(a))
                        .h(px(b))
                        .bg(rgb(0xabbdd5)),
                )
            }
        }
        col().flex_1().min_h_0().child(
            scroll("home-scroll")
                .px(px(68.))
                .py_8()
                .gap_5()
                .child(
                    row()
                        .p_8()
                        .rounded_xl()
                        .bg(rgb(WHITE))
                        .border_1()
                        .border_color(rgb(LINE))
                        .child(
                            col()
                                .gap_4()
                                .child(note("HiCode   /   STM32").text_color(rgb(BLUE)))
                                .child(title("新建工程").text_size(px(35.)))
                                .child(
                                    note("从芯片选型、引脚和时钟配置，到生成标准库工程。")
                                        .text_size(px(15.)),
                                )
                                .child(
                                    self.primary(
                                        "choose",
                                        "＋    选择芯片",
                                        Action::Go(Page::Devices),
                                        cx,
                                    )
                                    .h(px(42.)),
                                ),
                        )
                        .child(gap())
                        .child(graphic)
                        .child(div().w(px(90.))),
                )
                .child(title("常用芯片"))
                .child(cards)
                .child(recent),
        )
    }
    pub fn devices(&self, cx: &mut Cx) -> Div {
        let mut head = row().child(title("选择芯片")).child(gap());
        for i in ["", "STM32F0", "STM32F1", "STM32F4"] {
            head = head.child(self.button(
                format!("group{i}"),
                if i.is_empty() { "全部" } else { i },
                self.family == i,
                Action::Family(i.into()),
                cx,
            ))
        }
        let mut list = scroll(format!("devices-{}-{}", self.family, self.query)).gap_1();
        let mut count = 0;
        for d in arr(&self.info["devices"]) {
            if !txt(&d["family"]).starts_with(&self.family)
                || !format!("{} {} {}", d["name"], d["packages"], d["flashKB"])
                    .to_uppercase()
                    .contains(&self.query.to_uppercase())
            {
                continue;
            }
            count += 1;
            list = list.child(
                self.button(show(&d["id"]), "", false, self.open(d), cx)
                    .justify_start()
                    .h(px(45.))
                    .child(title(show(&d["name"])).text_size(px(14.)).w(px(225.)))
                    .child(note(show(&d["packages"][0])).w(px(152.)))
                    .child(note(format!("{} KB Flash", d["flashKB"])).w(px(140.)))
                    .child(note(format!("{} KB RAM", d["ramKB"])))
                    .child(gap())
                    .child(note(show(&d["core"])))
                    .child(note("›").text_color(rgb(BLUE))),
            )
        }
        col()
            .p_6()
            .flex_1()
            .min_h_0()
            .child(head)
            .child(
                self.button(
                    "query",
                    if self.query.is_empty() {
                        "直接输入型号、封装或 Flash 容量".into()
                    } else {
                        self.query.clone()
                    },
                    false,
                    Action::Filter,
                    cx,
                )
                .border_1()
                .border_color(rgb(LINE))
                .justify_start()
                .child(gap())
                .child(note(format!("{count} 款  ·  点击清空"))),
            )
            .child(list)
    }
    pub fn packages(&self, _: &mut Cx) -> Div {
        let mut body = scroll("packages").p_6().child(title("固件包管理器"));
        for brand in arr(&self.packs["brands"]) {
            body = body.child(note(show(&brand["name"])));
            for f in arr(&brand["firmwares"]) {
                body = body.child(
                    card()
                        .child(
                            row()
                                .child(title(show(&f["name"])))
                                .child(note(show(&f["version"])))
                                .child(gap())
                                .child(
                                    note(if f["installed"] == true {
                                        "已安装"
                                    } else {
                                        "未安装"
                                    })
                                    .text_color(rgb(BLUE)),
                                ),
                        )
                        .child(note(show(&f["path"]))),
                )
            }
        }
        col().flex_1().min_h_0().child(body)
    }
    pub fn chip(&self, w: &Window, cx: &mut Cx) -> Div {
        let mut side = scroll("peripherals").gap_1().px_2();
        let mut groups = std::collections::BTreeMap::<String, Vec<&V>>::new();
        for p in arr(&self.state["peripherals"]) {
            let id = txt(&p["instance"]);
            if matches!(id, "NVIC" | "DMA") || !id.contains(&self.query.to_uppercase()) {
                continue;
            }
            let group = if id.starts_with("CAN") {
                "Connectivity"
            } else {
                txt(&p["category"])
            };
            groups.entry(group.to_string()).or_default().push(p)
        }
        for id in ["NVIC", "DMA"] {
            if id.contains(&self.query.to_uppercase()) {
                side = side.child(
                    self.button(
                        format!("system-{id}"),
                        id,
                        self.id == id,
                        Action::Select(id.into()),
                        cx,
                    )
                    .justify_start(),
                )
            }
        }
        for (g, ps) in groups {
            side = side.child(note(g).mt_3().ml_2().text_color(rgb(BLUE)));
            for p in ps {
                let id = txt(&p["instance"]);
                let on = p["active"] == true;
                let t = self
                    .switching
                    .as_ref()
                    .filter(|(name, _)| name == id)
                    .map(|(_, start)| (start.elapsed().as_secs_f32() / 0.24).min(1.))
                    .unwrap_or(1.);
                let k = (1. - t).powi(3);
                let thumb = if on { 1. - k } else { k };
                let mode = if on {
                    V::Null
                } else {
                    json!(p["modes"][0].as_str().unwrap_or("Enabled"))
                };
                let mut item = row().gap_0().flex_shrink_0().rounded_md().child(
                    self.button(
                        format!("per{id}"),
                        id.to_string(),
                        self.id == id,
                        Action::Select(id.into()),
                        cx,
                    )
                    .justify_start()
                    .flex_1()
                    .truncate(),
                );
                if !matches!(id, "RCC" | "GPIO" | "DMA" | "NVIC") {
                    let action =
                        Action::Request("set-peripheral", json!({"instance":id,"mode":mode}));
                    item = item.child(
                        self.button(format!("toggle{id}"), "", false, action, cx)
                            .w(px(40.))
                            .px_0()
                            .gap_0()
                            .child(
                                div()
                                    .rounded_full()
                                    .w(px(29.))
                                    .h(px(17.))
                                    .bg(rgb(if on { BLUE } else { 0xd5dfee }))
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
                side = side.child(item)
            }
        }
        let left = col()
            .w(px(212.))
            .h_full()
            .flex_shrink_0()
            .bg(rgb(WHITE))
            .border_r_1()
            .border_color(rgb(LINE))
            .child(title("外设配置").m_3())
            .child(
                self.button(
                    "search",
                    if self.query.is_empty() {
                        "输入外设名搜索".into()
                    } else {
                        self.query.clone()
                    },
                    false,
                    Action::Filter,
                    cx,
                )
                .mx_2()
                .bg(rgb(BG))
                .justify_start(),
            )
            .child(side);
        let body = div().flex().flex_1().min_h_0().child(left);
        if self.page == Page::Params {
            return body.child(self.params(cx));
        }
        let pins = arr(&self.state["packagePins"]);
        let grid = pins.len() % 4 != 0
            || txt(&self.state["project"]["packageName"]).contains("BGA")
            || txt(&self.state["project"]["packageName"]).contains("CSP");
        let list = self.list || grid;
        let mut toolbar = row().bg(rgb(WHITE)).p_2();
        if grid {
            toolbar = toolbar.child(
                note(format!(
                    "{} · 引脚列表",
                    show(&self.state["project"]["packageName"])
                ))
                .ml_2(),
            );
        } else {
            toolbar = toolbar.child(self.button(
                "list",
                if list { "封装视图" } else { "引脚列表" },
                true,
                Action::List,
                cx,
            ));
        }
        toolbar = toolbar.child(gap()).child(self.button(
            "undo",
            "撤销",
            false,
            Action::Request("undo-pin", V::Null),
            cx,
        ));
        if !list {
            toolbar = toolbar
                .child(self.button("minus", "−", false, Action::Zoom(-0.1), cx))
                .child(self.button(
                    "fit",
                    format!("{:.0}%", self.zoom * 100.),
                    false,
                    Action::Zoom(0.),
                    cx,
                ))
                .child(self.button("plus", "＋", false, Action::Zoom(0.1), cx))
        }
        let mut stage = col().flex_1().min_w_0().child(toolbar);
        let signals: HashMap<_, _> = arr(&self.state["pins"])
            .iter()
            .map(|p| (txt(&p["name"]), txt(&p["signal"])))
            .collect();
        let n = (pins.len() / 4).max(1);
        let space = (f32::from(w.viewport_size().width) - 522.)
            .min(f32::from(w.viewport_size().height) - 172.);
        let pitch = ((space - 124.) / n as f32).clamp(15., 30.)
            * Self::tween(self.zoom_start, self.zoom_from, self.zoom);
        let edge = pitch * n as f32;
        let mut drawing = div()
            .relative()
            .flex_shrink_0()
            .size(px(edge + 124.))
            .child(
                col()
                    .absolute()
                    .top(px(62.))
                    .left(px(62.))
                    .size(px(edge))
                    .border_2()
                    .border_color(rgb(0x465d7a))
                    .child(
                        div()
                            .absolute()
                            .top(px(21.))
                            .left(px(21.))
                            .size(px(10.))
                            .rounded_full()
                            .bg(rgb(0x0f1d2f))
                            .border_1()
                            .border_color(rgb(0x7186a3)),
                    )
                    .items_center()
                    .justify_center()
                    .rounded_xl()
                    .bg(rgb(0x22324a))
                    .text_color(rgb(WHITE))
                    .shadow_lg()
                    .child(title("Hi").text_size(px(36.)))
                    .child(
                        title(show(&self.state["project"]["deviceName"]))
                            .text_size(px((edge / 11.).clamp(8., 20.))),
                    )
                    .child(
                        note(show(&self.state["project"]["packageName"])).text_color(rgb(0xcbd9ef)),
                    ),
            );
        let mut rows = scroll("pins").p_3().gap_1();
        for (i, p) in pins.iter().enumerate() {
            let name = txt(&p["name"]);
            let sig = signals.get(name).copied().unwrap_or("");
            let selected = name == self.pin;
            let (bg, fg) = if selected {
                (BLUE, WHITE)
            } else if p["io"] != true {
                (0xffe3b9, 0xa35609)
            } else if !sig.is_empty() {
                (0xbcefe3, 0x00695d)
            } else {
                (0xe1e9f3, 0x3e5474)
            };
            let a = Action::Pin(name.to_string());
            let btn = self
                .button(
                    format!("pad{i}"),
                    if !list && i / n % 2 == 1 {
                        name.chars()
                            .map(|c| c.to_string())
                            .collect::<Vec<_>>()
                            .join("\n")
                    } else {
                        name.to_string()
                    },
                    false,
                    a,
                    cx,
                )
                .px_0()
                .gap_0()
                .bg(rgb(bg))
                .text_color(rgb(fg));
            if list {
                rows = rows.child(
                    btn.px_3()
                        .justify_start()
                        .child(gap())
                        .child(note(sig.to_string()).text_color(rgb(fg)))
                        .child(div().w(px(40.)))
                        .child(show(&p["number"])),
                );
                continue;
            }
            let t = (i % n) as f32 * pitch + 62.;
            let rev = edge + 124. - t - pitch;
            let (x, y, width, height) = match i / n {
                0 => (1., t, 50., pitch - 1.),
                1 => (t, edge + 73., pitch - 1., 50.),
                2 => (edge + 73., rev, 50., pitch - 1.),
                _ => (rev, 1., pitch - 1., 50.),
            };
            let mut btn = btn
                .absolute()
                .left(px(x))
                .top(px(y))
                .w(px(width))
                .h(px(height))
                .rounded_sm()
                .text_size(px(10.));
            if i / n % 2 == 1 {
                btn = btn
                    .flex_col()
                    .justify_center()
                    .line_height(px(9.5))
                    .whitespace_normal()
                    .overflow_hidden()
            }
            let mid = if i / n % 2 == 0 {
                y + height / 2.
            } else {
                x + width / 2.
            };
            let end = 62. + edge;
            let (lx, ly, lw, lh, nx, ny) = match i / n {
                0 => (51., mid - 3., 11., 6., 62., mid - 7.),
                1 => (mid - 3., end, 6., 11., mid - 10., end - 17.),
                2 => (end, mid - 3., 11., 6., end - 20., mid - 7.),
                _ => (mid - 3., 51., 6., 11., mid - 10., 65.),
            };
            let leg = div()
                .absolute()
                .left(px(lx))
                .top(px(ly))
                .w(px(lw))
                .h(px(lh))
                .bg(rgb(if selected { BLUE } else { 0xc3cfe1 }))
                .border_1()
                .border_color(rgb(0x9aacc4));
            if pitch >= 14. && edge > 164. {
                drawing = drawing.child(
                    div()
                        .absolute()
                        .left(px(nx))
                        .top(px(ny))
                        .w(px(20.))
                        .text_center()
                        .text_size(px(9.))
                        .text_color(rgb(if selected { WHITE } else { 0xa5b9d3 }))
                        .child(show(&p["number"])),
                );
            }
            drawing = drawing.child(leg).child(btn)
        }
        stage = stage.child(if list {
            rows.into_any_element()
        } else {
            let total = edge + 124.;
            div()
                .id("diagram")
                .flex_1()
                .min_h_0()
                .overflow_scroll()
                .child(
                    div()
                        .size_full()
                        .min_w(px(total))
                        .min_h(px(total))
                        .flex()
                        .items_center()
                        .justify_center()
                        .child(drawing),
                )
                .into_any_element()
        });
        let mut right = col()
            .h_full()
            .w(px(262.))
            .flex_shrink_0()
            .bg(rgb(WHITE))
            .border_l_1()
            .border_color(rgb(LINE))
            .p_3()
            .child(title("引脚配置"));
        let mut props = scroll("pin-props");
        if let Some(p) = arr(&self.state["pins"])
            .iter()
            .find(|p| p["name"] == self.pin)
        {
            props = props
                .child(title(self.pin.clone()).text_size(px(24.)))
                .child(note(show(&p["signal"])))
                .child(self.button(
                    "reset",
                    "复位",
                    false,
                    Action::Request("assign", json!({"pin":self.pin,"signal":null})),
                    cx,
                ));
            for sig in arr(&p["candidates"]) {
                props = props.child(
                    self.button(
                        format!("assign{sig}"),
                        show(sig),
                        p["signal"] == *sig,
                        Action::Request("assign", json!({"pin":self.pin,"signal":sig})),
                        cx,
                    )
                    .justify_start(),
                )
            }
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
        if !self.id.is_empty() {
            props = props.child(note("关联引脚"));
            for p in arr(&self.state["pins"])
                .iter()
                .filter(|p| txt(&p["signal"]).starts_with(&format!("{}_", self.id)))
            {
                props = props.child(self.button(
                    format!("link{}", p["name"]),
                    format!("{}   {}", txt(&p["name"]), txt(&p["signal"])),
                    self.pin == p["name"],
                    Action::Pin(show(&p["name"])),
                    cx,
                ))
            }
        } else if self.pin.is_empty() {
            props = props.child(note("选择左侧外设或点击芯片引脚"))
        }
        right = right.child(props);
        if matches!(self.id.as_str(), "NVIC" | "DMA") || !self.current().is_null() {
            right = right.child(self.primary(
                "configure",
                format!("配置 {}    →", self.id),
                Action::Go(Page::Params),
                cx,
            ))
        }
        body.child(stage).child(right)
    }
}
