#![cfg_attr(windows, windows_subsystem = "windows")]
mod branches;
mod catalog;
mod clock;
mod engine;
mod interrupts;
mod peripherals;
mod settings;
mod views;
use engine::{Worker, workspace};
use gpui::*;
use serde_json::{Value as V, json};
use std::{collections::HashMap, path::PathBuf, time::Instant};

const BLUE: u32 = 0x245cf1;
const MUTED: u32 = 0x617797;
const INK: u32 = 0x172941;
const LINE: u32 = 0xdbe5f5;
const BG: u32 = 0xf4f7fc;
const TINT: u32 = 0xeaf1ff;
const WHITE: u32 = 0xffffff;
fn arr(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn txt(v: &V) -> &str {
    v.as_str().unwrap_or("")
}
fn show(v: &V) -> String {
    match v {
        V::String(s) => s.clone(),
        V::Null => "—".into(),
        _ => v.to_string(),
    }
}
fn row() -> Div {
    div().flex().items_center().gap_2()
}
fn col() -> Div {
    div().flex().flex_col().gap_2()
}
fn card() -> Div {
    col()
        .p_4()
        .bg(rgb(WHITE))
        .border_1()
        .border_color(rgb(LINE))
        .rounded_xl()
}
fn title(s: impl Into<SharedString>) -> Div {
    div()
        .font_weight(FontWeight::SEMIBOLD)
        .text_size(px(17.))
        .child(s.into())
}
fn note(s: impl Into<SharedString>) -> Div {
    div()
        .text_color(rgb(MUTED))
        .text_size(px(12.))
        .child(s.into())
}
fn scroll(id: impl Into<SharedString>) -> Stateful<Div> {
    col().id(id.into()).min_h_0().flex_1().overflow_y_scroll()
}
fn gap() -> Div {
    div().flex_1()
}
type Cx<'a> = Context<'a, HiCode>;
#[derive(Clone, Copy, PartialEq, Debug)]
enum Page {
    Home,
    Devices,
    Packs,
    Chip,
    Params,
    Clock,
    Code,
}
#[derive(Clone)]
enum Action {
    Go(Page),
    Request(&'static str, V),
    Forget(usize),
    Dismiss,
    Fold(String),
    Dma(String),
    Family(String),
    Filter,
    Select(String),
    Pin(String),
    Tab(usize),
    File(usize),
    Zoom(f32),
    List,
    Edit(Edit),
    Commit,
    Cancel,
}
#[derive(Clone)]
struct Edit {
    label: String,
    input: String,
    values: Vec<V>,
    op: &'static str,
    payload: V,
    path: String,
    is_num: bool,
    bounds: Option<(u64, u64)>,
}
struct HiCode {
    engine: Worker,
    pending_selection: Option<String>,
    switching: Option<(String, Instant)>,
    busy: Option<&'static str>,
    focus: FocusHandle,
    info: V,
    state: V,
    page: Page,
    error: Option<String>,
    status: String,
    query: String,
    family: String,
    id: String,
    pin: String,
    tab: usize,
    files: Vec<V>,
    file: usize,
    zoom: f32,
    zoom_from: f32,
    zoom_start: Instant,
    tab_start: Instant,
    tab_from: f32,
    list: bool,
    edit: Option<Edit>,
    started: Instant,
    last_tab: f32,
    hover: HashMap<String, (bool, Instant, f32)>,
    recents: Vec<PathBuf>,
    folded: std::collections::HashSet<String>,
    packs: V,
}
impl HiCode {
    fn new(w: &mut Window, cx: &mut Cx) -> Self {
        let focus = cx.focus_handle();
        focus.focus(w, cx);
        let mut s = Self {
            engine: Worker::new(),
            busy: None,
            pending_selection: None,
            switching: None,
            focus,
            info: V::Null,
            state: V::Null,
            page: Page::Home,
            error: None,
            status: "就绪".into(),
            query: String::new(),
            family: String::new(),
            id: String::new(),
            pin: String::new(),
            tab: 0,
            files: vec![],
            file: 0,
            zoom: 1.,
            zoom_from: 1.,
            zoom_start: Instant::now(),
            tab_start: Instant::now(),
            tab_from: 0.,
            list: false,
            edit: None,
            started: Instant::now(),
            last_tab: 0.,
            hover: HashMap::new(),
            recents: vec![],
            folded: Default::default(),
            packs: V::Null,
        };
        s.recents = std::fs::read(workspace().join("recent.json"))
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        s.send("info", V::Null);
        s
    }
    fn send(&mut self, op: &'static str, v: V) {
        if self.busy.is_some() {
            return;
        }
        self.pending_selection = if op == "set-peripheral" && v.get("params").is_none() {
            Some(show(&v["instance"]))
        } else {
            None
        };
        if self.engine.send.send((op, v)).is_ok() {
            self.busy = Some(op)
        } else {
            self.status = "服务未连接，请重新启动".into()
        }
    }
    fn poll(&mut self, w: &mut Window) {
        if let Some(op) = self.busy {
            match self.engine.recv.try_recv() {
                Ok(result) => {
                    self.busy = None;
                    match result {
                        Err(e) => {
                            self.pending_selection = None;
                            self.status = "操作失败".into();
                            self.error = Some(e.to_string());
                        }
                        Ok(mut data) => match op {
                            "info" => {
                                self.info = data;
                                if let Some(path) =
                                    std::env::args().nth(1).filter(|s| s.ends_with(".mgproj"))
                                {
                                    self.send("open-recent", json!({"path":path}))
                                }
                            }
                            "get-firmware-catalog" => self.packs = data,
                            "preview-files" => {
                                if data["ok"] == true {
                                    self.files = arr(&data["files"])
                                        .iter()
                                        .filter(|f| f["content"].is_string())
                                        .cloned()
                                        .collect();
                                    self.file = 0;
                                    self.status = format!("已生成 {} 个预览文件", self.files.len())
                                } else {
                                    self.error = Some(show(&data["error"]));
                                    self.status = "预览失败".into()
                                }
                            }
                            "generate" => {
                                self.status = if data["ok"] == true {
                                    format!("生成完成 · {}", show(&data["outDir"]))
                                } else {
                                    self.error = Some(show(&data["error"]));
                                    "生成失败".into()
                                }
                            }
                            _ => {
                                if data["project"].is_object() {
                                    self.files.clear();
                                    if matches!(op, "open-device" | "open-recent" | "classic") {
                                        self.pin.clear();
                                        self.id.clear();
                                        self.zoom = 1.;
                                        self.list = false;
                                        self.go(Page::Chip);
                                        let path = PathBuf::from(txt(&data["project"]["path"]));
                                        self.recents.retain(|p| *p != path);
                                        self.recents.insert(0, path);
                                        self.recents.truncate(20);
                                        self.save_recent();
                                    }
                                    self.status = arr(&data["diagnostics"])
                                        .first()
                                        .map(|v| show(&v["message"]))
                                        .unwrap_or_else(|| "工程已保存".into());
                                    self.state = data.take();
                                    if let Some(id) = self.pending_selection.take() {
                                        self.switching = Some((id.clone(), Instant::now()));
                                        self.act(Action::Select(id));
                                    } else if op == "assign" {
                                        self.act(Action::Pin(self.pin.clone()));
                                    }
                                }
                            }
                        },
                    }
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => {}
                Err(_) => {
                    self.busy = None;
                    self.status = "工程服务已断开".into()
                }
            }
        }
        if self.busy.is_some()
            || self
                .switching
                .as_ref()
                .is_some_and(|(_, t)| t.elapsed().as_millis() < 260)
            || self.zoom_start.elapsed().as_millis() < 300
            || self.tab_start.elapsed().as_millis() < 300
            || self.started.elapsed().as_millis() < 340
            || self
                .hover
                .values()
                .any(|(_, t, _)| t.elapsed().as_millis() < 200)
        {
            w.request_animation_frame()
        }
    }
    fn save_recent(&self) {
        let _ = std::fs::create_dir_all(workspace());
        let _ = std::fs::write(
            workspace().join("recent.json"),
            json!(self.recents).to_string(),
        );
    }
    fn tween(start: Instant, from: f32, to: f32) -> f32 {
        let t = (start.elapsed().as_secs_f32() / 0.25).min(1.);
        to + (from - to) * (1. - t).powi(3)
    }
    fn nav(&self) -> f32 {
        match self.page {
            Page::Clock => 1.,
            Page::Code => 2.,
            _ => 0.,
        }
    }
    fn offset(&self) -> f32 {
        let t = (self.started.elapsed().as_secs_f32() / 0.28).min(1.);
        self.nav() + (self.last_tab - self.nav()) * (1. - t).powi(3)
    }
    fn go(&mut self, p: Page) {
        self.last_tab = self.offset();
        self.page = p;
        self.started = Instant::now();
        self.query.clear();
        self.tab = 0;
        self.tab_from = 0.;
        self.edit = None;
        self.hover.clear();
        if p == Page::Packs {
            self.send("get-firmware-catalog", V::Null)
        }
    }
    fn current(&self) -> &V {
        arr(&self.state["peripherals"])
            .iter()
            .find(|p| p["instance"] == self.id)
            .unwrap_or(&V::Null)
    }
    fn act(&mut self, a: Action) {
        if self.busy.is_some() {
            return;
        }
        match a {
            Action::Go(p) => self.go(p),
            Action::Request(op, v) => {
                self.edit = None;
                self.send(op, v)
            }
            Action::Dismiss => self.error = None,
            Action::Fold(name) => {
                if !self.folded.remove(&name) {
                    self.folded.insert(name);
                }
            }
            Action::Forget(i) => {
                self.recents.remove(i);
                self.save_recent()
            }
            Action::Family(f) => self.family = f,
            Action::Filter => self.query.clear(),
            Action::Dma(id) => {
                self.id = id;
                self.go(Page::Params);
                self.tab = 3;
                self.tab_from = 3.;
            }
            Action::Select(id) => {
                self.id = id;
                self.pin = arr(&self.state["pins"])
                    .iter()
                    .find(|p| txt(&p["signal"]).starts_with(&format!("{}_", self.id)))
                    .map(|p| show(&p["name"]))
                    .unwrap_or_default();
                if self.page == Page::Params {
                    self.go(Page::Chip)
                }
            }
            Action::Pin(pin) => {
                self.pin = pin;
                self.id = arr(&self.state["pins"])
                    .iter()
                    .find(|p| p["name"] == self.pin)
                    .map(|p| {
                        let signal = txt(&p["signal"]);
                        arr(&self.state["peripherals"])
                            .iter()
                            .map(|p| txt(&p["instance"]))
                            .filter(|id| {
                                signal == *id
                                    || signal
                                        .strip_prefix(*id)
                                        .is_some_and(|suffix| suffix.starts_with('_'))
                            })
                            .max_by_key(|id| id.len())
                            .unwrap_or_default()
                            .to_owned()
                    })
                    .unwrap_or_default()
            }
            Action::Tab(i) => {
                self.tab_from = Self::tween(self.tab_start, self.tab_from, self.tab as f32);
                self.tab_start = Instant::now();
                self.tab = i;
                if self.page == Page::Code && i == 1 {
                    self.send("preview-files", V::Null)
                }
            }
            Action::File(i) => self.file = i,
            Action::List => self.list = !self.list,
            Action::Zoom(z) => {
                self.zoom_from = Self::tween(self.zoom_start, self.zoom_from, self.zoom);
                self.zoom_start = Instant::now();
                self.zoom = if z == 0. {
                    1.
                } else {
                    (self.zoom + z).clamp(0.5, 2.5)
                }
            }
            Action::Edit(e) => self.edit = Some(e),
            Action::Cancel => self.edit = None,
            Action::Commit => {
                if let Some(e) = self.edit.clone() {
                    if !e.values.is_empty() {
                        return;
                    }
                    let val = if e.is_num {
                        match e.input.parse::<u64>() {
                            Ok(v) if e.bounds.is_none_or(|(a, b)| (a..=b).contains(&v)) => json!(v),
                            Ok(_) => return,
                            Err(_) => {
                                self.status = "请输入非负整数".into();
                                return;
                            }
                        }
                    } else {
                        json!(e.input)
                    };
                    self.apply(e, val)
                }
            }
        }
    }
    fn apply(&mut self, mut e: Edit, val: V) {
        if let Some(dest) = e.payload.pointer_mut(&e.path) {
            *dest = val;
            self.edit = None;
            self.send(e.op, e.payload)
        } else {
            self.status = "字段不存在".into()
        }
    }
    fn key(&mut self, e: &KeyDownEvent, _: &mut Window, cx: &mut Cx) {
        let k = &e.keystroke;
        if self.error.is_some() {
            if matches!(k.key.as_str(), "escape" | "enter") {
                self.error = None;
                cx.notify();
            }
            return;
        }
        if k.key == "escape" {
            if self.edit.is_some() {
                self.edit = None
            } else if self.page == Page::Params {
                self.go(Page::Chip)
            } else if !self.query.is_empty() {
                self.query.clear()
            } else {
                self.go(Page::Home)
            }
        } else if k.key == "enter" && self.edit.is_some() {
            self.act(Action::Commit)
        } else if self.edit.is_some()
            || matches!(self.page, Page::Devices | Page::Chip | Page::Params)
        {
            let target = if let Some(ed) = &mut self.edit {
                if !ed.values.is_empty() {
                    return;
                }
                &mut ed.input
            } else {
                &mut self.query
            };
            if k.key == "backspace" {
                target.pop();
            } else if k.modifiers.control && k.key == "a" {
                target.clear()
            } else if k.modifiers.control && k.key == "v" {
                if let Some(s) = cx.read_from_clipboard().and_then(|i| i.text()) {
                    target.push_str(s.trim())
                }
            } else if let Some(s) = &k.key_char {
                if !s.chars().any(char::is_control) {
                    target.push_str(s)
                }
            }
        }
        cx.notify()
    }
    fn hover_progress(&self, key: &str) -> f32 {
        self.hover
            .get(key)
            .map(|(inside, t, from)| {
                let dt = (t.elapsed().as_secs_f32() / 0.18).min(1.);
                let goal = if *inside { 1. } else { 0. };
                goal + (from - goal) * (1. - dt).powi(3)
            })
            .unwrap_or(0.)
    }
    fn button(
        &self,
        key: impl Into<String>,
        label: impl Into<SharedString>,
        selected: bool,
        a: Action,
        cx: &mut Cx,
    ) -> Stateful<Div> {
        let key = key.into();
        let progress = self.hover_progress(&key);
        let primary = key.starts_with("primary:");
        let lift =
            if key == "primary:choose" || key == "primary:configure" || key.starts_with("common") {
                2. * progress
            } else {
                0.
            };
        row()
            .id(SharedString::from(key.clone()))
            .relative()
            .top(px(-lift))
            .flex_shrink_0()
            .justify_center()
            .px_3()
            .h(px(34.))
            .rounded_md()
            .cursor_pointer()
            .bg(rgb(if selected { TINT } else { WHITE }))
            .text_color(rgb(if selected { BLUE } else { INK }))
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .rounded_md()
                    .bg(rgba(if primary { 0xffffff19 } else { 0x356bff19 }))
                    .opacity(progress),
            )
            .active(|s| s.opacity(0.7))
            .on_hover(cx.listener(move |this, inside: &bool, _, cx| {
                let from = this.hover_progress(&key);
                this.hover
                    .insert(key.clone(), (*inside, Instant::now(), from));
                cx.notify()
            }))
            .on_click(cx.listener(move |this, _, _, cx| {
                this.act(a.clone());
                cx.notify()
            }))
            .child(label.into())
    }
    fn primary(
        &self,
        key: &str,
        label: impl Into<SharedString>,
        a: Action,
        cx: &mut Cx,
    ) -> Stateful<Div> {
        self.button(format!("primary:{key}"), label, false, a, cx)
            .bg(rgb(BLUE))
            .text_color(rgb(WHITE))
            .shadow_sm()
            .font_weight(FontWeight::SEMIBOLD)
    }
}
impl Render for HiCode {
    fn render(&mut self, w: &mut Window, cx: &mut Cx) -> impl IntoElement {
        self.poll(w);
        let active = !matches!(self.page, Page::Home | Page::Devices | Page::Packs);
        let mut header = row()
            .h(px(58.))
            .px_4()
            .flex_shrink_0()
            .bg(rgb(WHITE))
            .border_b_1()
            .border_color(rgb(LINE))
            .child(
                title("Hi")
                    .bg(rgb(BLUE))
                    .text_color(rgb(WHITE))
                    .rounded_md()
                    .px_2()
                    .py_1(),
            )
            .child(title("HiCode"))
            .child(note("2.0   /   GPUI"))
            .child(gap());
        if active {
            let mut nav = div().relative().flex().h_full().items_center();
            for (i, p) in [Page::Chip, Page::Clock, Page::Code]
                .into_iter()
                .enumerate()
            {
                nav = nav.child(
                    self.button(
                        format!("nav{i}"),
                        ["芯片配置", "时钟配置", "代码生成"][i],
                        false,
                        Action::Go(p),
                        cx,
                    )
                    .w(px(110.))
                    .text_color(rgb(if self.nav() == i as f32 { BLUE } else { INK })),
                )
            }
            header = header
                .child(
                    nav.child(
                        div()
                            .absolute()
                            .bottom_0()
                            .left(px(110. * self.offset() + 10.))
                            .w(px(90.))
                            .h(px(3.))
                            .rounded_full()
                            .bg(rgb(BLUE)),
                    ),
                )
                .child(gap())
        } else if !self.state.is_null() {
            header = header.child(self.button(
                "resume",
                "返回当前工程",
                true,
                Action::Go(Page::Chip),
                cx,
            ))
        }
        if active || self.page == Page::Packs {
            header = header.child(
                self.button(
                    "classic",
                    "原版完整设置",
                    false,
                    Action::Request("classic", self.state["project"]["path"].clone()),
                    cx,
                )
                .text_color(rgb(BLUE)),
            )
        }
        if self.page != Page::Home {
            header = header.child(
                self.button("home", "返回主页", false, Action::Go(Page::Home), cx)
                    .text_color(rgb(BLUE)),
            )
        }
        header = header.child(
            self.button("packs", "器件包管理", false, Action::Go(Page::Packs), cx)
                .text_color(rgb(BLUE)),
        );
        let body = match self.page {
            Page::Home => self.home(cx),
            Page::Devices => self.devices(cx),
            Page::Packs => self.packages(cx),
            Page::Chip | Page::Params => self.chip(w, cx),
            Page::Clock => self.clock(cx),
            Page::Code => self.code(cx),
        };
        let mut root = div()
            .relative()
            .size_full()
            .flex()
            .flex_col()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(Self::key))
            .bg(rgb(BG))
            .text_color(rgb(INK))
            .font_family("Microsoft YaHei UI")
            .text_size(px(13.))
            .child(header)
            .child(body)
            .child(
                row()
                    .bg(rgb(WHITE))
                    .px_4()
                    .h(px(30.))
                    .flex_shrink_0()
                    .border_t_1()
                    .border_color(rgb(LINE))
                    .child(
                        note(if self.busy == Some("classic") {
                            "请在原版窗口编辑，关闭后将自动重新载入工程".into()
                        } else if self.busy.is_some() {
                            "正在处理…".into()
                        } else {
                            self.status.clone()
                        })
                        .truncate(),
                    )
                    .child(gap())
                    .child(note(format!(
                        "{}    {}    STM32 SPL",
                        txt(&self.state["project"]["deviceName"]),
                        txt(&self.state["project"]["packageName"])
                    ))),
            );
        if let Some(e) = &self.edit {
            root = root.child(self.dialog(e, cx))
        }
        if let Some(message) = &self.error {
            root = root.child(
                div()
                    .absolute()
                    .inset_0()
                    .occlude()
                    .bg(rgba(0x10213d66))
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(
                        card()
                            .w(px(490.))
                            .gap_4()
                            .child(title("操作未完成"))
                            .child(
                                col()
                                    .id("error-details")
                                    .max_h(px(260.))
                                    .overflow_y_scroll()
                                    .child(message.clone()),
                            )
                            .child(row().child(gap()).child(self.primary(
                                "close-error",
                                "知道了",
                                Action::Dismiss,
                                cx,
                            ))),
                    ),
            )
        }
        root
    }
}
fn main() {
    std::panic::set_hook(Box::new(|err| {
        let _ = std::fs::write(
            engine::root().join("native/target/panic.log"),
            format!("{err}\n{}", std::backtrace::Backtrace::force_capture()),
        );
    }));
    gpui_platform::application().run(|cx| {
        cx.on_window_closed(|cx, _| {
            if cx.windows().is_empty() {
                cx.quit()
            }
        })
        .detach();
        let bounds = Bounds::centered(None, size(px(1240.), px(780.)), cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            window_min_size: Some(size(px(980.), px(640.))),
            titlebar: Some(TitlebarOptions {
                title: Some("HiCode 2.0 · GPUI".into()),
                ..Default::default()
            }),
            ..Default::default()
        };
        cx.open_window(options, |w, cx| cx.new(|cx| HiCode::new(w, cx)))
            .detach_and_log_err(cx);
        cx.activate(true);
    });
}
