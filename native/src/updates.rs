use super::*;

const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn check_runtime() -> anyhow::Result<()> {
    if let Some(dir) = engine::portable() {
        crate::layout::layout(&dir, VERSION)?;
    }
    let info = catalog::load()?;
    anyhow::ensure!(!arr(&info["devices"]).is_empty(), "缺少芯片数据");
    let temp = tempfile::tempdir()?;
    let mut engine = engine::Engine::start_in(temp.path().to_owned())?;
    let metadata = engine.call("info", V::Null)?;
    anyhow::ensure!(metadata.is_object(), "工程服务自检失败");
    for (family, chip) in [
        ("f0", "STM32F072CBTx"),
        ("f1", "STM32F103C8Tx"),
        ("f4", "STM32F407ZGTx"),
    ] {
        let pack = format!("st.stm32{family}");
        let id = format!("{pack}/{chip}");
        let state = engine.call("open-device", json!({"deviceId":id,"packId":pack}))?;
        anyhow::ensure!(
            state["project"]["deviceId"] == id,
            "芯片工程服务自检失败 {id}"
        );
    }
    Ok(())
}

pub struct Panel {
    worker: Worker,
    pub open: bool,
    pub error: String,
    pub copied: bool,
    data: V,
    busy: Option<&'static str>,
    ready: bool,
    percent: f32,
    start: Instant,
    closing: Option<Instant>,
    meter: art::Rail,
}
impl Panel {
    pub fn new() -> Self {
        let mut p = Self {
            worker: Worker::updater(),
            open: false,
            error: String::new(),
            copied: false,
            data: V::Null,
            busy: None,
            ready: false,
            percent: 0.,
            start: Instant::now(),
            closing: None,
            meter: Default::default(),
        };
        if engine::portable().is_some() {
            p.send("check", V::Null)
        }
        p
    }
    fn send(&mut self, op: &'static str, data: V) {
        self.error.clear();
        self.copied = false;
        if self.worker.send.send((op, data)).is_ok() {
            self.busy = Some(op)
        } else {
            self.error = "更新服务未启动，请重新打开软件。".into()
        }
    }
    pub fn available(&self) -> bool {
        self.data["available"] == true && self.error.is_empty()
    }
    #[cfg(feature = "ui-audit")]
    pub fn show_offline(&mut self) {
        self.open = true;
        self.start = Instant::now();
    }
    pub fn close(&mut self) {
        if self.open && self.busy != Some("restart") {
            self.closing.get_or_insert_with(Instant::now);
        }
    }
    pub fn event(&mut self, command: &'static str, project: &str) {
        if command == "close" {
            self.close();
            return;
        }
        if self.closing.is_some() {
            return;
        }
        if !self.open {
            self.start = Instant::now();
            self.open = true;
        }
        if self.busy.is_some() {
            return;
        }
        match command {
            "open" if self.available() || self.ready => {}
            "download" if self.available() && self.data["portable"] == true => {
                self.percent = 0.;
                self.meter = Default::default();
                self.send("download", V::Null);
            }
            "restart" if self.ready => self.send("restart", json!({"project":project})),
            _ => {
                self.data = V::Null;
                self.ready = false;
                self.send("check", V::Null)
            }
        }
    }
    pub fn poll(&mut self, w: &mut Window) -> bool {
        if self.closing.is_some_and(|t| t.elapsed().as_millis() >= 170) {
            self.open = false;
            self.closing = None;
        }
        if let Some(p) = self.worker.progress.try_iter().last() {
            self.percent = p["percent"].as_f64().unwrap_or(0.) as f32;
        }
        if let Some(op) = self.busy {
            match self.worker.recv.try_recv() {
                Err(std::sync::mpsc::TryRecvError::Empty) => {}
                outcome => {
                    self.busy = None;
                    match outcome {
                        Ok(Ok(d)) if op == "check" => {
                            if let Some(message) = d["failure"].as_str() {
                                self.error = message.into();
                                self.start = Instant::now();
                                self.open = true;
                            }
                            self.data = d;
                        }
                        Ok(Ok(d)) if op == "download" => {
                            self.ready = d["ready"] == true;
                            self.percent = 100.;
                            // Register the final target before deciding whether another frame is needed.
                            self.meter.position(Some(self.percent));
                        }
                        Ok(Ok(d)) => return d["quit"] == true,
                        Ok(Err(e)) => {
                            self.ready = false;
                            self.error = e.to_string()
                        }
                        Err(_) => {
                            self.ready = false;
                            self.error = "更新服务已断开".into()
                        }
                    }
                }
            }
        }
        if self.busy.is_some()
            || (self.open
                && (self.start.elapsed().as_millis() < 330
                    || self.closing.is_some()
                    || self.meter.moving()))
        {
            w.request_animation_frame()
        }
        false
    }
    pub fn tip(&self) -> String {
        let version = txt(&self.data["version"]);
        if self.ready {
            format!("v{version} 已就绪，重启安装")
        } else {
            format!("发现新版本 v{version}")
        }
    }
}

impl HiCode {
    pub fn update_dialog(&self, cx: &mut Cx) -> Div {
        let p = &self.updates;
        let elapsed = p.start.elapsed().as_secs_f32();
        let enter = art::glide(elapsed)
            * p.closing.map_or(1., |t| {
                1. - art::ease(t.elapsed().as_secs_f32() / 0.17, 0.4, 0., 1., 1.)
            });
        let available = p.available();
        let failed = !p.error.is_empty();
        let version = txt(&p.data["version"]);
        let headline = if failed {
            "更新未完成".into()
        } else {
            match p.busy {
                Some("check") => "正在检查更新".into(),
                Some("download") if p.percent >= 90. => "正在校验更新包".into(),
                Some("download") => "正在下载更新".into(),
                Some("restart") => "正在准备重启".into(),
                _ if p.ready => "更新已准备好".into(),
                _ if available => format!("发现新版本 v{version}"),
                _ if version.is_empty() => "暂无 GPUI 发布包".into(),
                _ => "当前已是最新版本".into(),
            }
        };
        let glyph = if failed {
            "x"
        } else if p.ready || (!available && p.busy.is_none()) {
            "check"
        } else if available {
            "download"
        } else {
            "refresh"
        };
        let mut body = card()
            .relative()
            .top(px(14. * (1. - enter)))
            .opacity(enter)
            .w(px(460.))
            .p_5()
            .gap_4()
            .shadow_lg()
            .child(
                row()
                    .gap_3()
                    .child(
                        row()
                            .size(px(44.))
                            .justify_center()
                            .rounded_lg()
                            .bg(rgb(TINT))
                            .child(icon(glyph, 23.).text_color(rgb(BLUE))),
                    )
                    .child(
                        col()
                            .gap_1()
                            .child(title(headline))
                            .child(note(format!("HiCode GPUI   ·   当前版本 v{VERSION}"))),
                    ),
            );
        let mut footer = row()
            .pt_3()
            .border_t_1()
            .border_color(rgb(LINE))
            .child(gap());
        if failed {
            body = body.child(
                col()
                    .id("update-error")
                    .max_h(px(170.))
                    .overflow_y_scroll()
                    .p_3()
                    .rounded_md()
                    .bg(rgb(BG))
                    .child(p.error.clone()),
            );
            footer = footer.child(self.button(
                "copy-update",
                if p.copied {
                    "已复制"
                } else {
                    "复制错误信息"
                },
                false,
                Action::CopyUpdate,
                cx,
            ));
        } else if p.busy.is_some() || p.ready {
            let bar = if p.busy == Some("check") {
                div()
                    .relative()
                    .left(relative(0.35 * (1. - (elapsed * 4.).cos())))
                    .w(relative(0.3))
            } else {
                div().w(relative(
                    p.meter.position(Some(p.percent)).unwrap_or(0.) / 100.,
                ))
            };
            body = body.child(div().w_full().h(px(7.)).rounded_full().bg(rgb(TINT)).child(
                bar.h_full().rounded_full().bg(linear_gradient(
                    90.,
                    linear_color_stop(rgb(BLUE), 0.),
                    linear_color_stop(rgb(0x4a90ff), 1.),
                )),
            ));
            if p.ready {
                body = body.child(note(format!(
                    "v{version} 已校验。重启后安装，工程和已安装的软件包将保留。"
                )))
            } else if p.busy == Some("download") {
                body = body.child(note(format!(
                    "{:.0}%    ·    {:.1} MB",
                    p.percent,
                    p.data["size"].as_f64().unwrap_or(0.) / 1048576.
                )));
            }
        } else if available {
            if !txt(&p.data["notes"]).is_empty() {
                body = body.child(
                    col()
                        .id("release-notes")
                        .max_h(px(180.))
                        .overflow_y_scroll()
                        .p_3()
                        .bg(rgb(BG))
                        .rounded_md()
                        .child(show(&p.data["notes"])),
                );
            }
            body = body.child(note(if p.data["portable"] == true {
                format!(
                    "下载大小 {:.1} MB，下载完成后可选择重启时间。",
                    p.data["size"].as_f64().unwrap_or(0.) / 1048576.
                )
            } else {
                "源码开发版仅检查更新，请使用 GPUI 便携版安装。".into()
            }));
        }
        if p.busy != Some("restart") {
            let action = if failed {
                Some(("重试", "check"))
            } else if p.busy.is_some() {
                None
            } else if p.ready {
                Some(("立即重启", "restart"))
            } else if available && p.data["portable"] == true {
                Some(("下载更新", "download"))
            } else {
                None
            };
            if let Some((label, command)) = action {
                footer = footer
                    .child(self.button("update-later", "稍后", false, Action::Update("close"), cx))
                    .child(self.primary("apply-update", label, Action::Update(command), cx));
            } else {
                footer = footer.child(self.primary(
                    "close-update",
                    if p.busy.is_some() {
                        "后台继续"
                    } else {
                        "知道了"
                    },
                    Action::Update("close"),
                    cx,
                ));
            }
            body = body.child(footer);
        }
        div()
            .absolute()
            .inset_0()
            .occlude()
            .bg(rgba(0x10213d00 | (enter * 86.) as u32))
            .flex()
            .items_center()
            .justify_center()
            .child(body)
    }
}
