use super::*;
use std::collections::BTreeMap;

#[derive(Default)]
struct Directory {
    dirs: BTreeMap<String, Directory>,
    files: BTreeMap<String, usize>,
}
impl Directory {
    fn add(&mut self, path: &str, index: usize) {
        if let Some((head, tail)) = path.split_once('/') {
            self.dirs.entry(head.into()).or_default().add(tail, index);
        } else if !path.is_empty() {
            self.files.insert(path.into(), index);
        }
    }
}

fn highlight(s: &str) -> StyledText {
    let mut spans = vec![];
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let start = i;
        let b = bytes[i];
        i += 1;
        let color = match b {
            b'/' if bytes.get(i) == Some(&b'/') => {
                while i < bytes.len() && bytes[i] != b'\n' {
                    i += 1
                }
                0x208468
            }
            b'/' if bytes.get(i) == Some(&b'*') => {
                i += 1;
                while i < bytes.len() && !bytes[i..].starts_with(b"*/") {
                    i += 1
                }
                i = (i + 2).min(bytes.len());
                0x208468
            }
            b'"' | b'\'' => {
                while i < bytes.len() {
                    let c = bytes[i];
                    i += 1;
                    if c == b'\\' && i < bytes.len() {
                        i += 1
                    } else if c == b || c == b'\n' {
                        break;
                    }
                }
                0xa04b14
            }
            b'#' | b'_' | b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' => {
                while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                    i += 1
                }
                if b == b'#' {
                    0x8b45bc
                } else if b.is_ascii_digit() {
                    0xab501e
                } else if matches!(
                    &s[start..i],
                    "void"
                        | "int"
                        | "return"
                        | "static"
                        | "while"
                        | "for"
                        | "if"
                        | "else"
                        | "break"
                        | "const"
                        | "typedef"
                        | "enum"
                        | "uint8_t"
                        | "uint16_t"
                        | "uint32_t"
                        | "struct"
                        | "volatile"
                        | "switch"
                        | "case"
                ) {
                    BLUE
                } else if bytes.get(i) == Some(&b'(') {
                    0x046b98
                } else {
                    continue;
                }
            }
            _ => continue,
        };
        spans.push((
            start..i,
            HighlightStyle {
                color: Some(rgb(color).into()),
                ..Default::default()
            },
        ));
    }
    StyledText::new(s.to_owned()).with_highlights(spans)
}
impl HiCode {
    pub fn pick_project_dir(&mut self, cx: &mut Cx) {
        let project = self.state["project"]["path"].clone();
        let paths = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: Some("选择工程目录".into()),
        });
        cx.spawn(async move |this, cx| {
            let picked = paths.await;
            let _ = this.update(cx, |this, cx| {
                if project != this.state["project"]["path"] {
                    return;
                }
                match picked {
                    Ok(Ok(Some(paths))) => {
                        if let Some(dir) = paths.first() {
                            this.send("update-project", json!({"projectDir":dir}));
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
    fn files_in(&self, dir: &Directory, parent: &str, depth: f32, cx: &mut Cx) -> Div {
        let mut list = col().gap_0().flex_shrink_0();
        for (name, sub) in &dir.dirs {
            let key = format!("project:{parent}{name}/");
            let open = !self.folded.contains(&key);
            list = list.child(
                self.button(
                    key.clone(),
                    format!("{}   {name}", if open { "⌄" } else { "›" }),
                    false,
                    Action::Fold(key),
                    cx,
                )
                .justify_start()
                .pl(px(8. + depth * 14.))
                .text_color(rgb(BLUE))
                .truncate(),
            );
            if open {
                list = list.child(self.files_in(sub, &format!("{parent}{name}/"), depth + 1., cx))
            }
        }
        for (name, i) in &dir.files {
            list = list.child(
                self.button(
                    format!("file{i}"),
                    name.clone(),
                    *i == self.file,
                    Action::File(*i),
                    cx,
                )
                .justify_start()
                .pl(px(25. + depth * 14.))
                .truncate(),
            );
        }
        list
    }
    fn source_view(&self, cx: &mut Cx) -> Div {
        let mut dir = Directory::default();
        for (i, f) in self.files.iter().enumerate() {
            dir.add(txt(&f["path"]), i)
        }
        let current = self.state["project"]["structure"] == "current";
        if current {
            for name in ["App", "BSP", "Middlewares"] {
                dir.dirs.entry(name.into()).or_default();
            }
        }
        let mut buttons = row().child(title("工程结构与代码")).child(gap());
        for (id, label) in [("legacy", "结构 1 · 旧版"), ("current", "结构 2 · 当前")] {
            buttons = buttons.child(self.button(
                id,
                label,
                (id == "current") == current,
                Action::Request("update-project", json!({"structure":id})),
                cx,
            ))
        }
        let mut panel = card().flex_1().min_h_0().child(buttons);
        let Some(f) = self.files.get(self.file) else {
            return panel.child(note(if self.busy.is_some() {
                "正在生成预览…"
            } else {
                "暂无预览文件"
            }));
        };
        let code = txt(&f["content"]);
        let heading = row()
            .pb_2()
            .border_b_1()
            .border_color(rgb(LINE))
            .child(icon("code", 16.))
            .child(
                div()
                    .flex_1()
                    .truncate()
                    .font_family("Consolas")
                    .child(show(&f["path"])),
            )
            .child(
                self.button("copy-source", "复制代码", false, Action::CopyCode, cx)
                    .bg(rgb(TINT)),
            );
        let tree = scroll("project-files")
            .max_w(px(255.))
            .pr_2()
            .border_r_1()
            .border_color(rgb(LINE))
            .child(self.files_in(&dir, "", 0., cx));
        let body = div()
            .id(SharedString::from(format!("code-{}", self.file)))
            .flex_1()
            .min_h_0()
            .overflow_scroll()
            .child(
                div()
                    .font_family("Consolas")
                    .whitespace_nowrap()
                    .line_height(px(21.))
                    .child(highlight(code)),
            );
        panel = panel.child(
            div()
                .flex()
                .gap_3()
                .flex_1()
                .min_h_0()
                .child(tree)
                .child(col().flex_1().min_w_0().child(heading).child(body)),
        );
        panel
    }
    pub fn code(&self, cx: &mut Cx) -> Div {
        let p = &self.state["project"];
        let mut nav = col().relative().gap_0();
        let offset = Self::tween(self.tab_start, self.tab_from, self.tab as f32);
        nav = nav.child(
            div()
                .absolute()
                .left_0()
                .right_0()
                .top(px(offset * 42.))
                .h(px(42.))
                .rounded_lg()
                .bg(rgb(TINT)),
        );
        for (i, name) in ["工程信息", "生成选项", "工程结构与代码"]
            .iter()
            .enumerate()
        {
            nav = nav.child(
                self.button(
                    format!("project-tab{i}"),
                    format!("{}     {}", i + 1, name),
                    self.tab == i,
                    Action::Tab(i),
                    cx,
                )
                .bg(transparent_black())
                .justify_start()
                .h(px(42.)),
            );
        }
        let overview = card()
            .bg(rgb(BG))
            .child(title("生成概览").text_size(px(14.)))
            .child(show(&p["deviceName"]))
            .child(note(show(&p["packageName"])))
            .child(note(if p["toolchain"] == "mdk" {
                "Keil MDK"
            } else {
                "CMake + GCC"
            }))
            .child(note(format!(
                "HCLK    {} MHz",
                self.state["clock"]["hclk"].as_f64().unwrap_or_default() / 1e6
            )))
            .child(note(format!(
                "已启用外设    {}",
                arr(&self.state["peripherals"])
                    .iter()
                    .filter(|x| x["active"] == true)
                    .count()
            )))
            .child(note(format!(
                "已分配引脚    {}",
                arr(&self.state["pins"])
                    .iter()
                    .filter(|x| x["signal"].is_string())
                    .count()
            )));
        let side = col()
            .bg(rgb(WHITE))
            .w(px(204.))
            .p_3()
            .gap_4()
            .border_r_1()
            .border_color(rgb(LINE))
            .child(title("工程设置").mt_3())
            .child(nav)
            .child(gap())
            .child(overview);
        let heading = row()
            .child(
                col()
                    .gap_1()
                    .child(title("代码生成").text_size(px(20.)))
                    .child(note(format!(
                        "{}   ·   {}",
                        show(&p["deviceName"]),
                        show(&p["packageName"])
                    ))),
            )
            .child(gap())
            .child(self.primary(
                "generate",
                "生成代码",
                Action::Request("generate", V::Null),
                cx,
            ));
        let mut main = col().p_5().gap_4().flex_1().min_w_0().child(heading);
        if self.tab == 2 {
            main = main.child(self.memory_view.arrive(self.source_view(cx)));
        } else {
            let mut settings = card().flex_shrink_0();
            if self.tab == 0 {
                settings = settings.child(title("工程信息"));
                for (k, label) in [
                    ("name", "Project Name"),
                    ("toolchain", "Toolchain / IDE"),
                    ("generateUnderRoot", "Generate Under Root"),
                    ("heapSize", "Minimum Heap Size"),
                    ("stackSize", "Minimum Stack Size"),
                    ("sdkPath", "Standard Peripheral Library"),
                ] {
                    if k == "generateUnderRoot" {
                        let on = p[k] == true;
                        settings = settings.child(
                            row()
                                .h(px(46.))
                                .px_2()
                                .border_b_1()
                                .border_color(rgb(LINE))
                                .child(div().w(px(210.)).child(label))
                                .child(self.button(
                                    "root-output",
                                    if on { "Enabled" } else { "Disabled" },
                                    on,
                                    Action::Request("update-project", json!({(k):!on})),
                                    cx,
                                )),
                        );
                        continue;
                    }
                    let (val, opts) = if k == "toolchain" {
                        (
                            json!(if p[k] == "mdk" {
                                "MDK-ARM"
                            } else {
                                "CMake + GCC"
                            }),
                            vec![json!("MDK-ARM"), json!("CMake + GCC")],
                        )
                    } else {
                        (p[k].clone(), vec![])
                    };
                    settings = settings.child(self.field(
                        label,
                        val,
                        opts,
                        "update-project",
                        json!({(k):p[k]}),
                        &format!("/{k}"),
                        cx,
                    ));
                    if k == "name" {
                        let location = PathBuf::from(txt(&p["path"]));
                        settings = settings.child(
                            row()
                                .h(px(46.))
                                .px_2()
                                .border_b_1()
                                .border_color(rgb(LINE))
                                .child(div().w(px(210.)).child("Project Location"))
                                .child(
                                    note(
                                        location
                                            .parent()
                                            .unwrap_or(&location)
                                            .display()
                                            .to_string(),
                                    )
                                    .flex_1()
                                    .truncate(),
                                )
                                .child(
                                    self.button(
                                        "project-path",
                                        "浏览…",
                                        false,
                                        Action::ProjectDir,
                                        cx,
                                    )
                                    .bg(rgb(TINT)),
                                ),
                        );
                    }
                }
            } else {
                settings = settings.child(title("Library Copy Mode"));
                for (mode, all, label, hint) in [
                    (
                        "copy",
                        true,
                        "Copy all used libraries into the project folder",
                        "完整复制所用库，便于离线分发。",
                    ),
                    (
                        "copy",
                        false,
                        "Copy only the necessary library files",
                        "仅复制实际使用的标准库文件。",
                    ),
                    (
                        "reference",
                        false,
                        "Add necessary library files as reference",
                        "通过本机固件包路径引用源码。",
                    ),
                ] {
                    let selected = p["sdkMode"] == mode
                        && (mode == "reference"
                            || p["sdkCopyAll"].as_bool().unwrap_or(false) == all);
                    settings = settings.child(
                        self.button(
                            format!("copy-{mode}-{all}"),
                            "",
                            selected,
                            Action::Request(
                                "update-project",
                                json!({"sdkMode":mode,"sdkCopyAll":all}),
                            ),
                            cx,
                        )
                        .justify_start()
                        .h(px(60.))
                        .w_full()
                        .child(
                            div()
                                .size(px(14.))
                                .rounded_full()
                                .bg(rgb(WHITE))
                                .border(px(if selected { 4. } else { 1. }))
                                .border_color(rgb(if selected { BLUE } else { MUTED })),
                        )
                        .child(col().gap_1().child(label).child(note(hint))),
                    );
                }
                settings = settings.child(title("Generated Files").mt_3());
                for (key, label) in [
                    (
                        "peripheralPair",
                        "Generate peripheral initialization as a pair of .c/.h files per peripheral",
                    ),
                    (
                        "backupGenerated",
                        "Backup previously generated files when re-generating",
                    ),
                    ("keepUserCode", "Keep User Code when re-generating"),
                    (
                        "deleteUnused",
                        "Delete previously generated files when not re-generated",
                    ),
                ] {
                    let fixed = key == "peripheralPair";
                    let on = fixed || p["codegenFlags"][key] == true;
                    let mark = div()
                        .size(px(17.))
                        .rounded_sm()
                        .border_1()
                        .border_color(rgb(if on { BLUE } else { LINE }))
                        .bg(rgb(if on { BLUE } else { WHITE }))
                        .child(if on {
                            icon("check", 15.).text_color(rgb(WHITE))
                        } else {
                            icon("check", 15.).opacity(0.)
                        });
                    if fixed {
                        settings = settings.child(
                            row()
                                .px_3()
                                .h(px(36.))
                                .opacity(0.6)
                                .child(mark)
                                .child(label),
                        )
                    } else {
                        settings = settings.child(
                            self.button(
                                format!("toggle-{key}"),
                                "",
                                false,
                                Action::Request(
                                    "update-project",
                                    json!({"codegenFlags":{(key):!on}}),
                                ),
                                cx,
                            )
                            .justify_start()
                            .child(mark)
                            .child(label),
                        )
                    }
                }
            }
            main = main.child(
                scroll(format!("project-{}", self.tab)).child(self.memory_view.arrive(settings)),
            );
        }
        div().flex().flex_1().min_h_0().child(side).child(main)
    }
}
