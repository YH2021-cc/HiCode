use super::*;
use gpui::prelude::FluentBuilder;

const OP: &str = "timer-change";

impl HiCode {
    fn timer_grid(&self, fields: &[V], columns: usize, cx: &mut Cx) -> Div {
        let mut grid = col().gap(px(12.5)).min_w_0().flex_shrink_0();
        for fields in fields.chunks(columns) {
            let mut line = div().flex().gap(px(20.)).min_w_0().flex_shrink_0();
            for i in 0..columns {
                let mut cell = div().flex_1().min_w_0();
                if let Some(field) = fields.get(i) {
                    cell = cell.child(self.parameter_field(field, OP, None, cx))
                }
                line = line.child(cell)
            }
            grid = grid.child(line)
        }
        grid
    }

    pub fn timer_parameters(&self, p: &V, width: f32, wide: bool, cx: &mut Cx) -> Div {
        let model = &p["timer"];
        let cols = if wide { 2 } else { 1 };
        let mut list = scroll(format!("tim-{}", self.id)).gap(px(28.));

        for (key, name, detail) in [
            ("base", "Time Base", "Counter and Time Base"),
            (
                "trigger",
                "Trigger & Sync",
                "Trigger, Master & External Clock",
            ),
            ("extra", "Advanced", "Break / Dead Time / OSSR / OSSI"),
            ("channels", "Channels", "Channel Configuration"),
        ] {
            let fields = arr(&model[key]);
            if fields.is_empty() {
                continue;
            }
            let id = format!("timer:{}:{key}", self.id);
            let (open, fraction) = self.group_state(&id);
            let head = self
                .button(id.clone(), "", false, Action::Group(id), cx)
                .w_full()
                .h(px(52.))
                .px_4()
                .justify_start()
                .child(div().w(px(3.)).h(px(16.)).rounded_full().bg(rgb(BLUE)))
                .child(title(name).text_size(px(15.)))
                .when(width > 555., |el| el.child(note(detail)))
                .child(gap())
                .child(
                    row()
                        .size(px(26.))
                        .flex_shrink_0()
                        .rounded_md()
                        .bg(rgb(TINT))
                        .justify_center()
                        .child(icon(if open { "minus" } else { "plus" }, 14.)),
                );
            let mut section = card()
                .p_0()
                .gap_0()
                .min_w_0()
                .flex_shrink_0()
                .overflow_hidden()
                .child(head);
            if fraction > 0. {
                let mut body = col()
                    .px(px(18.))
                    .pt(px(14.))
                    .pb(px(21.))
                    .gap_3()
                    .flex_shrink_0()
                    .border_t_1()
                    .border_color(rgb(LINE));
                let mut height = 32.;
                if key == "channels" {
                    let per_row = if cols > 1 && fields.len() > 1 { 2 } else { 1 };
                    for chunk in fields.chunks(per_row) {
                        let mut line = div().flex().gap_3().min_w_0().flex_shrink_0().items_start();
                        let mut rows = 0;
                        for ch in chunk {
                            let options = arr(&ch["fields"]);
                            let subcols = if options.len() > 1 && width / per_row as f32 >= 540. {
                                2
                            } else {
                                1
                            };
                            rows = rows.max(options.len().div_ceil(subcols));
                            let panel = card()
                                .p_0()
                                .gap_0()
                                .flex_1()
                                .min_w_0()
                                .overflow_hidden()
                                .child(
                                    row()
                                        .h(px(36.))
                                        .px_3()
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .child(format!("Channel {}", ch["n"])),
                                )
                                .child(self.timer_grid(options, subcols, cx).p_3().bg(rgb(BG)));
                            line = line.child(panel);
                        }
                        height += rows as f32 * 76. + 78.;
                        body = body.child(line);
                    }
                } else {
                    height += fields.len().div_ceil(cols) as f32 * 76.;
                    body = body.child(self.timer_grid(fields, cols, cx));
                }
                section = section.child(
                    div()
                        .overflow_hidden()
                        .flex_shrink_0()
                        .when(fraction < 1., |d| d.h(px(height * fraction)))
                        .opacity(fraction)
                        .child(body),
                )
            }
            list = list.child(section)
        }
        if let Some(metrics) = peripherals::metrics(&self.state, &self.id, &p["params"]) {
            list = list.child(metrics);
        }
        self.control_enter(col().flex_1().min_h_0().child(list))
    }
}
