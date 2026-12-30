use super::controls::parameter_card;
use super::*;

const OP: &str = "can-change";

#[derive(Default)]
pub struct Motion(Option<(Instant, [f32; 3])>);

fn proportions(model: &V) -> [f32; 3] {
    let segments = [
        1.,
        model["bs1"].as_f64().unwrap_or(1.) as f32,
        model["bs2"].as_f64().unwrap_or(1.) as f32,
    ];
    let total = segments.iter().sum::<f32>();
    segments.map(|v| v / total)
}

impl Motion {
    pub fn moving(&self) -> bool {
        self.0
            .is_some_and(|(start, _)| start.elapsed().as_millis() < 255)
    }
    fn widths(&self, model: &V) -> [f32; 3] {
        let to = proportions(model);
        let Some((start, from)) = self.0 else {
            return to;
        };
        let t = art::ease(
            (start.elapsed().as_secs_f32() / 0.25).min(1.),
            0.25,
            0.1,
            0.25,
            1.,
        );
        std::array::from_fn(|i| from[i] + (to[i] - from[i]) * t)
    }
}

fn columns(left: Div, right: Div, wide: bool) -> Div {
    let layout = div().flex().gap_4().min_w_0().flex_shrink_0();
    if wide {
        layout
            .child(left.flex_1().min_w_0())
            .child(right.flex_1().min_w_0())
    } else {
        layout.flex_col().child(left).child(right)
    }
}

impl HiCode {
    pub fn update_can(&mut self, data: &V) {
        let Some(p) = arr(&data["peripherals"])
            .iter()
            .find(|p| p["instance"] == self.id)
        else {
            return;
        };
        let old = &self.current()["can"];
        let next = &p["can"];
        let count = arr(&next["filters"]).len();
        let previous = arr(&old["filters"]).len();
        if proportions(old) != proportions(next) {
            self.can_motion = Motion(Some((Instant::now(), self.can_motion.widths(old))));
        }
        if count != previous {
            let index = if count > previous {
                count - 1
            } else {
                self.section
                    .0
                    .saturating_sub(1)
                    .min(count.saturating_sub(1))
            };
            self.act(Action::Section(index))
        }
    }

    fn can_timing(&self, m: &V, cx: &mut Cx) -> Div {
        let mut panel = parameter_card(
            "Bit Timings",
            &format!("APB1 · {} MHz", m["mhz"].as_f64().unwrap_or_default()),
        );
        for f in arr(&m["timing"]) {
            panel = panel.child(self.parameter_field(f, OP, None, cx));
        }
        let mut stats = col()
            .gap_px()
            .bg(rgb(LINE))
            .border_1()
            .border_color(rgb(LINE))
            .rounded_md()
            .overflow_hidden();
        for pair in arr(&m["summary"]).chunks(2) {
            let mut line = row().gap_px().flex_1().min_h_0();
            for v in pair {
                line = line.child(
                    col()
                        .gap_0()
                        .flex_1()
                        .min_w_0()
                        .px_2()
                        .py(px(7.))
                        .gap(px(3.))
                        .bg(rgb(0xf3f6fb))
                        .child(
                            note(show(&v[0]).to_uppercase())
                                .line_height(px(16.))
                                .text_color(rgb(0x7c8aa0)),
                        )
                        .child(
                            div()
                                .font_weight(FontWeight::BOLD)
                                .text_size(px(14.))
                                .line_height(px(18.4))
                                .child(show(&v[1])),
                        ),
                );
            }
            stats = stats.child(line)
        }
        let mut bar = row()
            .gap_0()
            .h(px(10.))
            .border_1()
            .border_color(rgb(LINE))
            .rounded(px(5.))
            .overflow_hidden();
        let mut legend = row().line_height(px(16.)).flex_wrap().gap_3();
        let labels = [
            "Sync · 1T".to_owned(),
            format!("BS1 · {}T", m["bs1"]),
            format!("BS2 · {}T", m["bs2"]),
        ];
        let widths = self.can_motion.widths(m);
        for (i, color) in [0x94a3b8, 0x3b82f6, 0x10b981].into_iter().enumerate() {
            bar = bar.child(div().h_full().w(relative(widths[i])).bg(rgb(color)));
            legend = legend.child(
                row()
                    .gap_1()
                    .child(div().size(px(6.)).rounded_sm().bg(rgb(color)))
                    .child(note(labels[i].clone()).text_color(rgb(0x7c8aa0))),
            );
        }
        panel
            .pb(px(16.))
            .child(stats.mt(px(7.)).h(px(105.4)).flex_shrink_0())
            .child(
                card()
                    .mt(px(-2.))
                    .min_h(px(71.2))
                    .gap(px(6.))
                    .px(px(10.))
                    .py(px(9.))
                    .child(
                        row()
                            .flex_wrap()
                            .child(
                                div()
                                    .text_size(px(10.5))
                                    .line_height(px(13.6))
                                    .font_weight(FontWeight::BOLD)
                                    .child("Bit time composition"),
                            )
                            .child(gap())
                            .child(
                                note(format!("1 + {} + {} Time Quantum", m["bs1"], m["bs2"]))
                                    .text_size(px(8.))
                                    .text_color(rgb(0x7c8aa0)),
                            ),
                    )
                    .child(bar)
                    .child(legend),
            )
    }

    fn filters(&self, m: &V, wide: bool, cx: &mut Cx) -> Div {
        let rows = arr(&m["filters"]);
        let i = self.section.0.min(rows.len() - 1);
        let selected = &rows[i];
        let y = Self::tween(self.section.2, self.section.1, i as f32);
        let mut list = col().gap_0().relative().child(
            div()
                .absolute()
                .top(px(54. * y))
                .h(px(54.))
                .w_full()
                .rounded_md()
                .bg(rgb(WHITE))
                .border_1()
                .border_color(rgb(0xcfe0ff))
                .shadow_sm(),
        );
        for (j, r) in rows.iter().enumerate() {
            list = list.child(
                self.button(
                    format!("can-filter-{j}"),
                    "",
                    j == i,
                    Action::Section(j),
                    cx,
                )
                .bg(transparent_black())
                .h(px(54.))
                .px_2()
                .justify_start()
                .gap_1()
                .child(
                    row()
                        .size(px(22.))
                        .justify_center()
                        .rounded_md()
                        .bg(rgb(if i == j { BLUE } else { LINE }))
                        .text_color(rgb(if i == j { WHITE } else { MUTED }))
                        .child((j + 1).to_string()),
                )
                .child(
                    col().gap_0().child(format!("Filter {}", j + 1)).child(
                        note(format!(
                            "Bank {} · {} · {}-bit",
                            r["bank"],
                            txt(&r["mode"]),
                            txt(&r["scale"])
                        ))
                        .text_size(px(11.)),
                    ),
                )
                .child(gap())
                .child(
                    note(show(&r["fifo"]))
                        .text_color(rgb(0x098663))
                        .text_size(px(10.)),
                ),
            );
        }
        let request = |key| Action::Request(OP, json!({"instance":self.id,"key":key,"index":i}));
        let mut nav = card()
            .p_2()
            .bg(rgb(BG))
            .flex_shrink_0()
            .child(
                row()
                    .p_1()
                    .child("Filters")
                    .child(gap())
                    .child(note(format!(
                        "{} bank{}",
                        rows.len(),
                        if rows.len() == 1 { "" } else { "s" }
                    ))),
            )
            .child(list);
        if m["next"].is_number() {
            nav = nav.child(
                self.button("add-filter", "+ Add Filter", false, request("add"), cx)
                    .border_1()
                    .border_color(rgb(LINE)),
            );
        }
        let mut detail = card().min_w_0().gap_3().child(
            row()
                .flex_wrap()
                .child(title(format!("Filter {} Configuration", i + 1)))
                .child(gap())
                .child(
                    self.button("forget-filter", "Delete", false, request("delete"), cx)
                        .bg(rgb(0xfff7f7))
                        .text_color(rgb(0xb42318)),
                ),
        );
        for (key, name) in [
            ("fields", ""),
            ("identifier", "Identifier"),
            ("mask", "Mask"),
        ] {
            let entries = arr(&selected[key]);
            if entries.is_empty() {
                continue;
            }
            if !name.is_empty() {
                detail = detail.child(
                    note(name.to_uppercase())
                        .pt_2()
                        .border_t_1()
                        .border_color(rgb(LINE)),
                )
            }
            for pair in entries.chunks(2) {
                let field = |f: &V, cx: &mut Cx| self.parameter_field(f, OP, Some(i), cx);
                if pair.len() == 2 || wide {
                    detail = detail.child(columns(
                        field(&pair[0], cx),
                        pair.get(1).map(|f| field(f, cx)).unwrap_or_else(div),
                        wide,
                    ))
                } else {
                    detail = detail.child(field(&pair[0], cx))
                }
            }
        }
        let layout = div().flex().gap_3().flex_shrink_0();
        if wide {
            layout
                .items_start()
                .child(nav.w(px(228.)))
                .child(detail.flex_1())
        } else {
            layout.flex_col().child(nav).child(detail)
        }
    }

    pub fn can_parameters(&self, m: &V, wide: bool, cx: &mut Cx) -> Div {
        let group = |name, k: &str, cx: &mut Cx| self.parameter_group(name, &m[k], OP, cx);
        let mut panel = scroll(format!("can-{}", self.id))
            .gap_4()
            .child(columns(
                self.can_timing(m, cx),
                group("Basic Parameters", "basic", cx),
                wide,
            ))
            .child(columns(
                group("Advanced Parameters", "advanced", cx),
                group("CAN Filter", "filter", cx),
                wide,
            ));
        if !arr(&m["filters"]).is_empty() {
            panel = panel.child(self.filters(m, wide, cx))
        }
        self.control_enter(col().flex_1().min_h_0().child(panel))
    }
}

#[cfg(test)]
mod tests {
    use super::{json, proportions};
    #[test]
    fn segment_ratios_follow_bit_time() {
        assert_eq!(
            proportions(&json!({"bs1":12,"bs2":3})),
            [1. / 16., 12. / 16., 3. / 16.]
        );
    }
}
