use super::*;
use gpui::prelude::FluentBuilder;
#[derive(Default)]
pub struct Picker {
    pub family: String,
    pub package: String,
    pub selected: String,
    pub sort: Option<usize>,
    pub reverse: bool,
    pub closing: Option<Instant>,
    tab: art::Rail,
    highlight: art::Rail,
}
fn package(d: &V) -> String {
    arr(&d["packages"])
        .iter()
        .map(txt)
        .collect::<Vec<_>>()
        .join(", ")
}
fn numeric(s: &str) -> String {
    let mut key = String::new();
    let mut digits = String::new();
    for c in s.chars().chain(std::iter::once('\0')) {
        if c.is_ascii_digit() {
            digits.push(c);
            continue;
        }
        if !digits.is_empty() {
            key.push_str(&format!("{digits:0>10}"));
            digits.clear()
        }
        key.push(c.to_ascii_lowercase());
    }
    key
}
impl Picker {
    pub fn moving(&self) -> bool {
        self.closing.is_some() || self.tab.moving() || self.highlight.moving()
    }
    pub fn rows<'a>(&self, devices: &'a [V], query: &str) -> Vec<&'a V> {
        let q = query.to_lowercase();
        let mut rows = devices
            .iter()
            .rev()
            .filter(|d| {
                if !txt(&d["family"]).ends_with(&self.family) {
                    return false;
                }
                let pkg = package(d);
                if !self.package.is_empty() && self.package != pkg {
                    return false;
                }
                let search = format!(
                    "{} {} {} {} {} {}kb {}kb",
                    txt(&d["name"]),
                    txt(&d["id"]),
                    txt(&d["core"]),
                    txt(&d["family"]),
                    pkg,
                    d["flashKB"],
                    d["ramKB"]
                )
                .to_lowercase();
                q.split_whitespace().all(|w| search.contains(w))
            })
            .collect::<Vec<_>>();
        if let Some(i) = self.sort {
            rows.sort_by_cached_key(|d| match i {
                0 => numeric(txt(&d["name"])),
                1 => numeric(&package(d)),
                _ => numeric(&show(&d[if i == 2 { "flashKB" } else { "ramKB" }])),
            });
            if self.reverse {
                rows.reverse()
            }
        }
        rows
    }
    fn current<'a>(&self, rows: &[&'a V]) -> Option<&'a V> {
        rows.iter()
            .copied()
            .find(|d| d["id"] == self.selected)
            .or_else(|| rows.first().copied())
    }
}
impl HiCode {
    pub fn confirm_picker(&mut self) {
        let rows = self.picker.rows(arr(&self.info["devices"]), &self.query);
        if let Some(d) = self.picker.current(&rows) {
            self.act(self.open(d))
        }
    }
    pub fn devices(&self, w: &Window, cx: &mut Cx) -> Div {
        let p = &self.picker;
        let devices = arr(&self.info["devices"]);
        let rows = p.rows(devices, &self.query);
        let current = p.current(&rows);
        let selected = current.map(|d| txt(&d["id"])).unwrap_or("");
        let enter = p.closing.map_or_else(
            || {
                art::ease(
                    self.started.elapsed().as_secs_f32() / 0.19,
                    0.,
                    0.,
                    0.58,
                    1.,
                )
            },
            |t| 1. - art::ease(t.elapsed().as_secs_f32() / 0.145, 0.42, 0., 1., 1.),
        );
        let titlebar = row()
            .h(px(82.))
            .flex_shrink_0()
            .gap(px(13.))
            .child(
                row()
                    .size(px(40.))
                    .justify_center()
                    .bg(rgb(TINT))
                    .rounded_lg()
                    .child(icon("cpu", 22.).text_color(rgb(BLUE))),
            )
            .child(title("选择芯片").text_size(px(20.)))
            .child(gap())
            .child(
                self.button("close-picker", "", false, Action::ClosePicker, cx)
                    .size(px(35.))
                    .gap_0()
                    .px_0(),
            );
        let mut search = row()
            .gap_0()
            .px_2()
            .flex_1()
            .min_w_0()
            .h(px(39.))
            .rounded_lg()
            .border_1()
            .border_color(rgb(0xa6bcff))
            .bg(rgb(0xf9fbfe))
            .child(icon("search", 16.).text_color(rgb(BLUE)))
            .child(
                self.textbox(Target::Search, "搜索型号、封装或容量", cx)
                    .flex_1()
                    .border_0()
                    .bg(transparent_black()),
            );
        if !self.query.is_empty() {
            search = search.child(
                self.button("clear-picker", "×", false, Action::ClearQuery, cx)
                    .px_1()
                    .bg(transparent_black()),
            )
        }
        let target = match p.family.as_str() {
            "F0" => 54.,
            "F1" => 93.,
            "F4" => 132.,
            _ => 3.,
        };
        let mut tabs = row()
            .relative()
            .gap_0()
            .p(px(3.))
            .h(px(36.))
            .rounded_lg()
            .bg(rgb(0xeff4fb))
            .child(
                div()
                    .absolute()
                    .top(px(3.))
                    .left(px(p.tab.position(Some(target)).unwrap()))
                    .h(px(30.))
                    .w(px(if target == 3. { 51. } else { 39. }))
                    .rounded_md()
                    .bg(rgb(WHITE))
                    .shadow_sm(),
            );
        for f in ["", "F0", "F1", "F4"] {
            tabs = tabs.child(
                self.button(
                    format!("group{f}"),
                    if f.is_empty() { "全部" } else { f },
                    false,
                    Action::Family(f.into()),
                    cx,
                )
                .h(px(30.))
                .w(px(if f.is_empty() { 51. } else { 39. }))
                .px_0()
                .bg(transparent_black())
                .text_color(rgb(if f == p.family { BLUE } else { MUTED })),
            )
        }
        let mut packages: Vec<_> = devices
            .iter()
            .filter(|d| txt(&d["family"]).ends_with(&p.family))
            .map(package)
            .collect();
        packages.sort();
        packages.dedup();
        packages.insert(0, "所有封装".into());
        let label = if p.package.is_empty() {
            "所有封装"
        } else {
            &p.package
        };
        let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
        let a = anchor.clone();
        let filter = self
            .button(
                "picker-package",
                label.to_owned(),
                false,
                Action::Edit(Edit {
                    anchor,
                    label: "封装".into(),
                    input: label.into(),
                    values: packages.into_iter().map(V::String).collect(),
                    op: "picker-package",
                    payload: V::Null,
                    path: String::new(),
                    is_num: false,
                    bounds: None,
                }),
                cx,
            )
            .w(px(142.))
            .h(px(36.))
            .border_1()
            .border_color(rgb(LINE))
            .child(gap())
            .child(icon("down", 14.));
        let actions = row()
            .flex_shrink_0()
            .gap(px(14.))
            .mb(px(20.))
            .on_children_prepainted(move |b, _, _| a.set(b.last().copied()))
            .child(search)
            .child(tabs)
            .child(filter);
        let widths = [276., 152., 138., 138.];
        let mut head = row()
            .gap_0()
            .px(px(18.))
            .h(px(40.))
            .rounded_lg()
            .bg(rgb(BG))
            .flex_shrink_0();
        for (i, label) in ["型号", "封装", "Flash", "RAM"].into_iter().enumerate() {
            let arrow = if p.sort != Some(i) {
                ""
            } else if p.reverse {
                " ↓"
            } else {
                " ↑"
            };
            head = head.child(
                self.button(
                    format!("sort-{i}"),
                    format!("{label}{arrow}"),
                    false,
                    Action::SortDevices(i),
                    cx,
                )
                .px_0()
                .justify_start()
                .w(px(widths[i]))
                .text_size(px(12.))
                .text_color(rgb(MUTED))
                .bg(transparent_black()),
            )
        }
        let y = p.highlight.position(
            rows.iter()
                .position(|d| d["id"] == selected)
                .map(|i| i as f32 * 57.),
        );
        let list = if rows.is_empty() {
            col()
                .flex_1()
                .child(
                    row()
                        .justify_center()
                        .mt_6()
                        .child(note("没有匹配的芯片"))
                        .child(self.button(
                            "clear-filters",
                            "清除筛选",
                            true,
                            Action::ClearFilters,
                            cx,
                        )),
                )
                .into_any_element()
        } else {
            let key = format!(
                "devices-{}-{}-{}-{:?}-{}",
                p.family, p.package, self.query, p.sort, p.reverse
            );
            let selected = selected.to_owned();
            uniform_list(
                SharedString::from(key),
                rows.len(),
                cx.processor(move |this, range: std::ops::Range<usize>, _w, cx| {
                    let rows = this.picker.rows(arr(&this.info["devices"]), &this.query);
                    let mut result = Vec::new();
                    for i in range {
                        let d = rows[i];
                        let id = txt(&d["id"]).to_owned();
                        let chosen = id == selected;
                        let open = this.open(d);
                        let color = if chosen { BLUE } else { INK };
                        result.push(
                            row()
                                .id(SharedString::from(id.clone()))
                                .cursor_pointer()
                                .relative()
                                .overflow_hidden()
                                .when_some(y, |r, top| {
                                    r.child(
                                        div()
                                            .absolute()
                                            .left_0()
                                            .right_0()
                                            .top(px(top - i as f32 * 57.))
                                            .h(px(57.))
                                            .rounded_lg()
                                            .bg(rgb(0xedf3ff)),
                                    )
                                })
                                .gap_0()
                                .px(px(18.))
                                .h(px(57.))
                                .flex_shrink_0()
                                .border_b_1()
                                .border_color(rgb(0xedf1f8))
                                .hover(|s| s.bg(rgba(0x356bff0d)))
                                .text_color(rgb(0x4d6687))
                                .child(
                                    row()
                                        .gap_3()
                                        .w(px(widths[0]))
                                        .text_color(rgb(color))
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .child(icon("cpu", 16.).text_color(rgb(if chosen {
                                            BLUE
                                        } else {
                                            0x7290b8
                                        })))
                                        .child(show(&d["name"])),
                                )
                                .child(div().w(px(widths[1])).child(package(d)))
                                .child(div().w(px(widths[2])).child(format!("{} KB", d["flashKB"])))
                                .child(div().w(px(widths[3])).child(format!("{} KB", d["ramKB"])))
                                .when(chosen, |r| {
                                    r.child(icon("check", 16.).text_color(rgb(BLUE)))
                                })
                                .on_click(cx.listener(move |this, e: &ClickEvent, _, cx| {
                                    sounds::play(sounds::Cue::Option);
                                    this.picker.selected = id.clone();
                                    if e.click_count() == 2 {
                                        this.act(open.clone())
                                    }
                                    cx.notify()
                                })),
                        );
                    }
                    result
                }),
            )
            .flex_1()
            .min_h_0()
            .w_full()
            .into_any_element()
        };
        let mut foot = row()
            .gap_4()
            .flex_shrink_0()
            .h(px(72.))
            .border_t_1()
            .border_color(rgb(LINE))
            .child(note(format!("共 {} 款", rows.len())))
            .child(gap());
        if let Some(d) = current {
            foot = foot.child(show(&d["name"])).child(
                self.primary("pick-device", "选择芯片", self.open(d), cx)
                    .w(px(96.)),
            );
        } else {
            foot = foot.child(
                row()
                    .bg(rgb(BLUE))
                    .opacity(0.5)
                    .rounded_md()
                    .w(px(96.))
                    .h(px(34.))
                    .justify_center()
                    .text_color(rgb(WHITE))
                    .child("选择芯片"),
            )
        }
        let size = w.viewport_size();
        let height = (f32::from(size.height) * 0.91).min(650.);
        let scale = 1. - (1. - enter) * if p.closing.is_some() { 0.025 } else { 0.06 };
        let sheet = col()
            .gap_0()
            .w(px(820. * scale))
            .h(px(height * scale))
            .px(px(26.))
            .overflow_hidden()
            .rounded(px(18.))
            .shadow_lg()
            .bg(rgb(WHITE))
            .opacity(enter)
            .child(titlebar)
            .child(actions)
            .child(head)
            .child(list)
            .child(foot);
        div()
            .absolute()
            .inset_0()
            .occlude()
            .flex()
            .items_center()
            .justify_center()
            .bg(rgba(0x15294600 | (85. * enter) as u32))
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .id("picker-shade")
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.act(Action::ClosePicker);
                        cx.notify()
                    })),
            )
            .child(sheet.occlude())
    }
}

#[cfg(test)]
mod tests {
    use super::{Picker, arr, catalog, package, show, txt};
    #[test]
    fn catalog_search_filters_selection_and_sort() {
        let data = catalog::load().unwrap();
        let devices = arr(&data["devices"]);
        let mut picker = Picker::default();
        assert_eq!(picker.rows(devices, "").len(), 340);
        for (family, count) in [("F0", 111), ("F1", 125), ("F4", 104)] {
            picker.family = family.into();
            assert_eq!(picker.rows(devices, "").len(), count);
        }
        for device in devices {
            picker.family = txt(&device["family"])[5..].to_owned();
            picker.package = package(device);
            picker.selected = show(&device["id"]);
            let query = format!(
                "{} {} {}kb",
                picker.selected.to_lowercase(),
                picker.package,
                device["flashKB"]
            );
            assert_eq!(picker.current(&picker.rows(devices, &query)), Some(device));
        }
        let mut picker = Picker::default();
        assert!(
            picker
                .current(&picker.rows(devices, "unknown-device"))
                .is_none()
        );
        for i in 0..4 {
            picker.sort = Some(i);
            picker.reverse = false;
            let mut ascending = picker.rows(devices, "");
            if i >= 2 {
                let key = if i == 2 { "flashKB" } else { "ramKB" };
                assert!(
                    ascending
                        .windows(2)
                        .all(|w| w[0][key].as_u64() <= w[1][key].as_u64())
                );
            }
            ascending.reverse();
            picker.reverse = true;
            assert_eq!(ascending, picker.rows(devices, ""));
        }
    }
}
