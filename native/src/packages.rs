use super::*;
use Event::*;
#[derive(Clone)]
pub enum Event {
    Open,
    Close,
    Kind(bool),
    Select(String),
    Clear,
    Folder,
    Website(String),
    Change(V),
    Cancel,
    Confirm,
}
#[derive(Default)]
pub struct Library {
    pub open: bool,
    pub data: V,
    pub progress: V,
    pub query: String,
    pub filter: String,
    pub confirm: Option<V>,
    mw: bool,
    selected: String,
    tab: art::Rail,
    rail: art::Rail,
    start: Option<Instant>,
    closing: Option<Instant>,
    meter: art::Rail,
}
impl Library {
    pub fn close(&mut self) {
        self.closing.get_or_insert_with(Instant::now);
    }
    pub fn tick(&mut self) {
        if self.closing.is_some_and(|t| t.elapsed().as_millis() >= 170) {
            self.open = false;
            self.closing = None;
        }
    }
    pub fn moving(&self) -> bool {
        self.open
            && (self.closing.is_some()
                || self.meter.moving()
                || self.tab.moving()
                || self.rail.moving()
                || self.start.is_some_and(|t| t.elapsed().as_millis() < 310))
    }
    fn rows(&self) -> Vec<&V> {
        let q = self.query.to_lowercase();
        arr(&self.data[if self.mw { "middleware" } else { "firmware" }])
            .iter()
            .filter(|v| {
                (self.filter == "全部" || (v["installed"] == true) == (self.filter == "已安装"))
                    && ["name", "id", "version", "caption"]
                        .iter()
                        .any(|k| txt(&v[*k]).to_lowercase().contains(&q))
            })
            .collect()
    }
}
impl HiCode {
    pub fn library_event(&mut self, event: Event, cx: &mut Cx) {
        if self.busy.is_some() {
            return;
        }
        let l = &mut self.library;
        if l.closing.is_some() {
            return;
        }
        match event {
            Open => {
                *l = Library {
                    open: true,
                    filter: "全部".into(),
                    start: Some(Instant::now()),
                    ..Default::default()
                };
                self.send("packages", V::Null)
            }
            Close => l.close(),
            Kind(mw) => {
                l.mw = mw;
                l.query.clear();
                l.filter = "全部".into();
                l.selected.clear();
                l.rail.position(None);
            }
            Select(id) => l.selected = id,
            Clear => l.query.clear(),
            Folder => {
                let dir = engine::root().join("packages");
                match std::fs::create_dir_all(&dir) {
                    Ok(()) => cx.open_with_system(&dir),
                    Err(e) => self.error = Some(e.to_string()),
                }
            }
            Website(url) => {
                if url.starts_with("https://www.st.com.cn/")
                    || url.starts_with("https://www.st.com/")
                {
                    cx.open_url(&url);
                    l.data["message"] =
                        json!("请在 ST 官网下载标准库压缩包，然后选择「导入 ZIP」。")
                }
            }
            Cancel => l.confirm = None,
            Confirm => {
                if let Some(mut request) = l.confirm.take() {
                    request["confirm"] = json!(true);
                    self.start_package(request, cx)
                }
            }
            Change(request) => {
                if request["installed"] == true {
                    l.confirm = Some(request)
                } else {
                    self.start_package(request, cx)
                }
            }
        }
    }
    fn start_package(&mut self, mut request: V, cx: &mut Cx) {
        self.library.meter.position(None);
        self.library.meter.position(Some(0.));
        self.library.progress = V::Null;
        self.library.data["message"] = V::Null;
        if request["operation"] != "import" {
            self.send("package-change", request);
            return;
        }
        let paths = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: Some("选择标准库 ZIP".into()),
        });
        cx.spawn(async move |this, cx| {
            let picked = paths.await;
            let _ = this.update(cx, |this, cx| {
                match picked {
                    Ok(Ok(Some(files))) => {
                        if let Some(path) = files.first() {
                            request["zip"] = json!(path);
                            this.send("package-change", request)
                        }
                    }
                    Ok(Err(e)) => this.error = Some(e.to_string()),
                    _ => {}
                }
                cx.notify()
            });
        })
        .detach();
    }
    pub fn packages(&self, w: &Window, cx: &mut Cx) -> Div {
        let l = &self.library;
        let width = (f32::from(w.viewport_size().width) * 0.92).min(820.);
        let height = (f32::from(w.viewport_size().height) * 0.91).min(650.);
        let enter = art::glide(l.start.map_or(1., |t| t.elapsed().as_secs_f32()))
            * l.closing.map_or(1., |t| {
                1. - art::ease(t.elapsed().as_secs_f32() / 0.17, 0.4, 0., 1., 1.)
            });
        let mut sheet = col()
            .relative()
            .top(px(12. * (1. - enter)))
            .opacity(enter.clamp(0., 1.))
            .w(px(width))
            .h(px(height))
            .rounded_xl()
            .shadow_lg()
            .bg(rgb(WHITE))
            .overflow_hidden()
            .gap_0();
        sheet = sheet.child(
            row()
                .px(px(26.))
                .h(px(82.))
                .flex_shrink_0()
                .gap_3()
                .child(
                    row()
                        .size(px(40.))
                        .justify_center()
                        .bg(rgb(TINT))
                        .rounded_lg()
                        .child(icon("box", 22.)),
                )
                .child(title("固件包管理器").text_size(px(20.)))
                .child(gap())
                .child(
                    self.button("closepacks", "×", false, Action::Library(Close), cx)
                        .text_size(px(20.)),
                ),
        );
        let x = l
            .tab
            .position(Some(if l.mw { 64. } else { 0. }))
            .unwrap_or(0.);
        let mut tabs = row()
            .relative()
            .gap_0()
            .p_1()
            .bg(rgb(BG))
            .rounded_lg()
            .child(
                div()
                    .absolute()
                    .left(px(4. + x))
                    .top(px(4.))
                    .w(px(64.))
                    .h(px(34.))
                    .rounded_md()
                    .shadow_sm()
                    .bg(rgb(WHITE)),
            );
        for (mw, label) in [(false, "固件包"), (true, "中间件")] {
            tabs = tabs.child(
                self.button(
                    format!("kind{mw}"),
                    label,
                    l.mw == mw,
                    Action::Library(Kind(mw)),
                    cx,
                )
                .w(px(64.))
                .bg(transparent_black()),
            )
        }
        let mut search = row()
            .flex_1()
            .child(icon("search", 16.))
            .child(self.textbox(Target::Package, "搜索名称或版本", cx).flex_1());
        if !l.query.is_empty() {
            search = search.child(
                self.button("clearpack", "×", false, Action::Library(Clear), cx)
                    .px_1()
                    .bg(transparent_black()),
            )
        }
        let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
        let a = anchor.clone();
        let filter = self
            .button(
                "packstatus",
                l.filter.clone(),
                false,
                Action::Edit(Edit {
                    anchor,
                    label: "安装状态".into(),
                    input: l.filter.clone(),
                    values: vec![json!("全部"), json!("已安装"), json!("未安装")],
                    op: "pack-filter",
                    payload: V::Null,
                    path: String::new(),
                    is_num: false,
                    bounds: None,
                }),
                cx,
            )
            .w(px(142.))
            .h(px(38.))
            .border_1()
            .border_color(rgb(LINE))
            .child(gap())
            .child(icon("down", 14.));
        sheet = sheet.child(
            row()
                .px(px(26.))
                .mb(px(20.))
                .flex_shrink_0()
                .gap(px(14.))
                .on_children_prepainted(move |bounds, _, _| a.set(bounds.last().copied()))
                .child(tabs)
                .child(search)
                .child(filter),
        );
        let rows = l.rows();
        let index = rows
            .iter()
            .position(|v| v["id"] == l.selected)
            .or_else(|| rows.iter().position(|v| v["disabled"] != true))
            .unwrap_or(0);
        let mut list = scroll(format!("catalog-{}-{}", l.mw, l.filter))
            .relative()
            .gap_0()
            .min_w_0();
        if rows.is_empty() {
            list = list.child(
                note(if self.busy.is_some() {
                    "正在读取目录…"
                } else {
                    "没有匹配的软件包"
                })
                .p_5(),
            )
        }
        if let Some(y) = l.rail.position(rows.get(index).map(|_| index as f32 * 68.)) {
            list = list.child(
                div()
                    .absolute()
                    .left_0()
                    .top(px(y))
                    .w_full()
                    .h(px(68.))
                    .rounded_lg()
                    .bg(rgb(TINT)),
            )
        }
        for r in &rows {
            let id = show(&r["id"]);
            let disabled = r["disabled"] == true;
            let on = r["installed"] == true;
            let badge = if l.mw {
                txt(&r["caption"]).chars().take(1).collect::<String>()
            } else {
                show(&r["family"])
            };
            let line = row()
                .px_3()
                .gap_3()
                .h(px(68.))
                .flex_shrink_0()
                .rounded_lg()
                .child(
                    row()
                        .size(px(38.))
                        .rounded_lg()
                        .bg(rgb(0xe1ebff))
                        .justify_center()
                        .text_color(rgb(BLUE))
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(badge),
                )
                .child(
                    col()
                        .gap_1()
                        .flex_1()
                        .min_w_0()
                        .child(
                            div()
                                .truncate()
                                .font_weight(FontWeight::SEMIBOLD)
                                .child(show(&r["name"])),
                        )
                        .child(note(format!(
                            "{}　{}",
                            txt(&r["caption"]),
                            txt(&r["version"])
                        ))),
                )
                .child(
                    note(if disabled {
                        if l.mw { "暂未开放" } else { "暂不支持" }
                    } else if on {
                        "已安装"
                    } else {
                        "可安装"
                    })
                    .text_color(rgb(if on && !disabled {
                        0x00856d
                    } else {
                        MUTED
                    })),
                )
                .child(icon("right", 14.));
            if disabled {
                list = list.child(line.opacity(0.58))
            } else {
                list = list.child(
                    line.id(SharedString::from(id.clone()))
                        .cursor_pointer()
                        .hover(|s| s.bg(rgba(0x2462ff0d)))
                        .active(|s| s.opacity(0.72))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            if this.busy.is_none() {
                                crate::sounds::play(crate::sounds::Cue::Option);
                            }
                            this.library_event(Select(id.clone()), cx);
                            cx.notify()
                        })),
                )
            }
        }
        let mut detail = scroll("package-details")
            .flex_none()
            .w(px(239.))
            .p_4()
            .gap_2()
            .rounded_lg()
            .bg(rgb(BG));
        if let Some(item) = rows.get(index) {
            let installed = item["installed"] == true;
            let change = |op: &str| {
                Action::Library(Change(
                    json!({"operation":op,"installed":installed||item["replace"]==true,"id":item["id"],"name":item["name"],"version":item["version"]}),
                ))
            };
            detail = detail
                .child(icon("box", 26.))
                .child(title(show(&item["name"])).text_size(px(14.)));
            for (k, t) in [
                ("id", "软件包标识"),
                ("version", "版本"),
                ("path", "安装位置"),
            ] {
                let value = show(&item[k]);
                let value = if k == "path" {
                    value.replace('\\', "\\\u{200b}")
                } else {
                    value
                };
                detail = detail.child(note(t).mt_1()).child(value)
            }
            if self.busy == Some("package-change") {
                let pct = l.progress["percent"].as_f64().unwrap_or(0.).clamp(0., 100.) as f32;
                detail = detail
                    .child(
                        note(format!(
                            "{}  {:.0}%",
                            l.progress["message"].as_str().unwrap_or("正在处理…"),
                            pct
                        ))
                        .mt_3(),
                    )
                    .child(
                        div().h(px(5.)).bg(rgb(LINE)).rounded_full().child(
                            div()
                                .h_full()
                                .w(relative(l.meter.position(Some(pct)).unwrap_or(pct) / 100.))
                                .rounded_full()
                                .bg(rgb(BLUE)),
                        ),
                    )
            } else if item["disabled"] == true {
                detail = detail.child(note("当前版本暂未开放，已安装的文件将保留。"))
            } else {
                if l.mw {
                    detail = detail.child(
                        self.primary(
                            "installmw",
                            if installed { "重新下载" } else { "下载" },
                            change("download"),
                            cx,
                        )
                        .mt_3(),
                    )
                } else {
                    detail = detail.child(
                        row()
                            .mt_3()
                            .child(
                                self.primary(
                                    "stpage",
                                    "前往 ST 官网",
                                    Action::Library(Website(show(&item["url"]))),
                                    cx,
                                )
                                .flex_1(),
                            )
                            .child(
                                self.button("importzip", "导入 ZIP", false, change("import"), cx)
                                    .flex_1(),
                            ),
                    )
                }
                if installed {
                    detail = detail.child(
                        self.button("uninstall", "删除", false, change("remove"), cx)
                            .text_color(rgb(0xc64343)),
                    )
                }
            }
        }
        sheet = sheet
            .child(
                div()
                    .flex()
                    .flex_1()
                    .min_h_0()
                    .gap(px(18.))
                    .px(px(26.))
                    .pb_4()
                    .child(list)
                    .child(detail),
            )
            .child(
                row()
                    .border_t_1()
                    .border_color(rgb(LINE))
                    .px(px(26.))
                    .h(px(72.))
                    .flex_shrink_0()
                    .child(icon("folder", 17.))
                    .child("packages")
                    .child(
                        note(
                            l.data["message"]
                                .as_str()
                                .unwrap_or("随软件安装目录")
                                .to_owned(),
                        )
                        .truncate()
                        .flex_1(),
                    )
                    .child(self.primary("openpkgs", "打开目录", Action::Library(Folder), cx)),
            );
        let overlay = || {
            div()
                .absolute()
                .inset_0()
                .occlude()
                .bg(rgba(0x10213d66))
                .flex()
                .items_center()
                .justify_center()
        };
        let mut root = overlay()
            .bg(rgba(0x15294600 | (85. * enter.clamp(0., 1.)) as u32))
            .child(sheet);
        if let Some(v) = &l.confirm {
            let verb = if v["operation"] == "remove" {
                "删除"
            } else {
                "替换"
            };
            root = root.child(
                overlay().child(
                    card()
                        .gap_4()
                        .w(px(435.))
                        .child(title(format!("确认{verb}软件包？")))
                        .child(format!("{}　{}", txt(&v["name"]), txt(&v["version"])))
                        .child(note(format!(
                            "将{verb}本地安装文件，使用此版本的工程可能会受到影响。"
                        )))
                        .child(
                            row()
                                .child(gap())
                                .child(self.button(
                                    "abort-pack",
                                    "取消",
                                    false,
                                    Action::Library(Cancel),
                                    cx,
                                ))
                                .child(self.primary(
                                    "confirm-pack",
                                    verb,
                                    Action::Library(Confirm),
                                    cx,
                                )),
                        ),
                ),
            )
        }
        root
    }
}
