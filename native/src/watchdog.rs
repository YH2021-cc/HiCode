use super::controls::parameter_card;
use super::*;

const OP: &str = "watchdog-change";

impl HiCode {
    pub fn watchdog_parameters(&self, model: &V, wide: bool, cx: &mut Cx) -> Div {
        let settings = self.parameter_group("Basic Parameters", &model["basic"], OP, cx);
        let mut timing = parameter_card(
            "Timing",
            if model["independent"] == true {
                "Nominal LSI"
            } else {
                "APB1"
            },
        );
        for field in arr(&model["timing"]) {
            timing = timing.child(self.parameter_field(field, OP, None, cx));
        }
        let fraction = model["fraction"].as_f64().unwrap_or_default() as f32;
        let wait = self
            .watchdog_meter
            .position(Some(fraction))
            .unwrap_or_default()
            .clamp(0., 1.);
        let mut legend = row().gap_3().flex_wrap();
        let mut bar = div()
            .flex()
            .w_full()
            .h(px(14.))
            .rounded_md()
            .overflow_hidden();
        for (label, color, width) in [
            ("Too early", 0xeaa04a, wait),
            ("Refresh window", 0x0bb38a, 1. - wait),
        ] {
            bar = bar.child(div().h_full().w(relative(width)).bg(rgb(color)));
            if width > 0. {
                legend = legend.child(
                    row()
                        .gap_1()
                        .child(div().size(px(8.)).rounded_sm().bg(rgb(color)))
                        .child(note(label)),
                );
            }
        }
        let window = col()
            .gap_2()
            .mt_1()
            .child(
                row()
                    .flex_wrap()
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child("Refresh timing"),
                    )
                    .child(gap())
                    .child(legend),
            )
            .child(bar)
            .child(
                row()
                    .flex_wrap()
                    .child(note(format!("Opens at {}", txt(&model["open"]))))
                    .child(gap())
                    .child(note(format!("Reset at {}", txt(&model["timeout"])))),
            );
        let layout = div().flex().gap_4().min_w_0().flex_shrink_0();
        let timing = timing.child(window);
        let layout = if wide {
            layout
                .child(settings.flex_1().min_w_0())
                .child(timing.flex_1().min_w_0())
        } else {
            layout.flex_col().child(settings).child(timing)
        };
        col()
            .flex_1()
            .min_h_0()
            .child(scroll(format!("watchdog-{}", self.id)).child(layout))
    }
}
