use super::*;

impl HiCode {
    pub fn rtc_parameters(&self, page: &V, pane: usize, wide: bool, cx: &mut Cx) -> Div {
        // Keep the calendar and date alongside the clock controls on wide screens.
        let groups = arr(page);
        let mut left = col().min_w_0().gap_4();
        let mut right = col().min_w_0().gap_4();
        for (i, group) in groups.iter().enumerate() {
            let panel =
                self.parameter_group(show(&group["title"]), &group["fields"], "rtc-change", cx);
            if wide && i % 2 == 1 {
                right = right.child(panel);
            } else {
                left = left.child(panel);
            }
        }
        let layout = if wide && groups.len() > 1 {
            div()
                .flex()
                .gap_4()
                .min_w_0()
                .flex_shrink_0()
                .child(left.flex_1())
                .child(right.flex_1())
        } else {
            left.flex_shrink_0()
        };
        col()
            .flex_1()
            .min_h_0()
            .child(scroll(format!("rtc-{pane}")).child(layout))
    }
}
