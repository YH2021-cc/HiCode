use super::controls::parameter_card;
use super::*;

const OP: &str = "watchdog-change";

impl HiCode {
    pub fn watchdog_parameters(&self, model: &V, wide: bool, cx: &mut Cx) -> Div {
        let mut fields = arr(&model["basic"]).to_vec();
        let independent = model["independent"] == true;
        let order = [
            "prescaler",
            "reload",
            "window",
            "counter",
            "ewi",
            "ewiPreempt",
            "ewiSub",
        ];
        fields.sort_by_key(|f| {
            order
                .iter()
                .position(|k| f["key"] == *k)
                .unwrap_or(order.len())
        });
        if let Some(clock) = arr(&model["timing"]).first() {
            fields.insert(0, clock.clone());
        }
        let timeout = txt(&model["timeout"])
            .trim_end_matches(" ms")
            .parse::<f64>()
            .map(|t| format!("{t:.2} ms"))
            .unwrap_or_else(|_| show(&model["timeout"]));
        let formula = if independent {
            "Timeout ((reload + 1) × Prescaler / LSI)"
        } else {
            "Timeout (4096 × prescaler × (counter − 0x3F) / PCLK1)"
        };
        fields.push(json!({"label":formula,"value":timeout}));
        let settings = self.field_card("Parameters", &fields, OP, wide, cx);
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
        let mut list = scroll(format!("watchdog-{}", self.id))
            .gap_4()
            .child(settings);
        // Keep the SPL refresh-window diagram and early-wakeup interrupt controls accessible.
        let key = format!("spl:timing:{}", self.id);
        let (open, t) = self.group_state(&key);
        list = list.child(
            self.button(key.clone(), "Refresh timing", false, Action::Group(key), cx)
                .justify_start()
                .bg(transparent_black())
                .child(icon(if open { "minus" } else { "plus" }, 14.)),
        );
        if t > 0. {
            list = list.child(timing.child(window).opacity(t));
        }
        self.control_enter(col().flex_1().min_h_0().child(list))
    }
}
