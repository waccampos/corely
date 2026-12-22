//! Instant answers for the launcher search box: math, units, currency,
//! dates, time zones and colors.
//!
//! Cheap, strict handlers (colors, time zones, dates, currency) run first;
//! anything left that looks like math goes to `fend-core`. Only currency
//! queries ever touch the network, and only when cached rates are stale.

mod colors;
pub mod currency;
mod dates;
mod math;
pub mod text;
mod timezone;
mod units_pt;

use std::sync::Arc;

use chrono::{DateTime, FixedOffset, Local};
use serde::Serialize;
use tauri::State;

use currency::{CurrencyState, Snapshot};

const MAX_QUERY_LEN: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Math,
    Currency,
    Date,
    Time,
    Color,
    /// A message instead of an answer ("Não é possível dividir por zero").
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    /// What was understood, shown on the left of the card.
    pub expression: String,
    /// The answer: displayed big and copied on Enter.
    pub value: String,
    /// Supporting line (rate used, weekday, offset…).
    pub detail: Option<String>,
    pub kind: Kind,
    /// Hex color for the swatch, color results only.
    pub color: Option<String>,
}

impl Answer {
    pub fn new(kind: Kind, expression: impl Into<String>, value: impl Into<String>) -> Self {
        Self {
            expression: expression.into(),
            value: value.into(),
            detail: None,
            kind,
            color: None,
        }
    }

    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }
}

/// Everything clock- and rate-dependent, injected so tests are deterministic.
pub struct Env {
    pub now: DateTime<FixedOffset>,
    pub rates: Option<Arc<Snapshot>>,
}

pub fn evaluate(query: &str, env: &Env) -> Option<Answer> {
    let q = query.trim();
    if q.is_empty() || q.len() > MAX_QUERY_LEN {
        return None;
    }
    if let Some(r) = colors::evaluate(q) {
        return Some(r);
    }
    if let Some(r) = timezone::evaluate(q, env.now) {
        return Some(r);
    }
    if let Some(r) = dates::evaluate(q, env.now.date_naive()) {
        return Some(r);
    }
    let known = env.rates.as_deref().map(|s| &s.rates);
    if let Some(rw) = currency::rewrite(q, known) {
        // A currency query never falls through to plain math: "50 usd"
        // without rates has no meaningful answer.
        return currency::evaluate(&rw, env.rates.as_ref()?, env.now.timestamp());
    }
    math::evaluate(q)
}

#[tauri::command]
pub async fn get_answer(query: String, state: State<'_, CurrencyState>) -> Result<Option<Answer>, String> {
    let snapshot = state.snapshot();
    if currency::rewrite(&query, snapshot.as_deref().map(|s| &s.rates)).is_some() {
        // Always try for current rates; falls back to the cached ones.
        state.ensure_fresh().await;
    }
    let env = Env {
        now: Local::now().fixed_offset(),
        rates: state.snapshot(),
    };
    Ok(evaluate(&query, &env))
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::*;
    use chrono::TimeZone;
    use std::collections::HashMap;

    /// Tue 22 Dec 2026, 10:30 in São Paulo (UTC-3).
    pub fn now() -> DateTime<FixedOffset> {
        FixedOffset::west_opt(3 * 3600)
            .unwrap()
            .with_ymd_and_hms(2026, 12, 22, 10, 30, 0)
            .unwrap()
    }

    pub fn snapshot(fetched_at: i64) -> Arc<Snapshot> {
        let rates: HashMap<String, f64> = [("USD", 1.0), ("BRL", 5.0), ("EUR", 0.8), ("GBP", 0.75)]
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect();
        Arc::new(Snapshot {
            rates,
            fetched_at,
            source: "test".into(),
        })
    }

    pub fn env() -> Env {
        Env {
            now: now(),
            rates: Some(snapshot(now().timestamp())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::env;
    use super::*;

    fn kind(q: &str) -> Option<Kind> {
        evaluate(q, &env()).map(|r| r.kind)
    }

    #[test]
    fn dispatches_to_the_right_handler() {
        assert_eq!(kind("2+2"), Some(Kind::Math));
        assert_eq!(kind("50 usd em brl"), Some(Kind::Currency));
        assert_eq!(kind("hoje + 10 dias"), Some(Kind::Date));
        assert_eq!(kind("hora em tóquio"), Some(Kind::Time));
        assert_eq!(kind("#ff8800"), Some(Kind::Color));
    }

    #[test]
    fn user_keywords() {
        let v = |q: &str| evaluate(q, &env()).map(|r| (r.kind, r.value));
        assert_eq!(v("time londres"), Some((Kind::Time, "13:30".into())));
        assert_eq!(v("time in londres"), Some((Kind::Time, "13:30".into())));
        assert_eq!(v("50 dolar to real"), Some((Kind::Currency, "R$ 250,00".into())));
        assert_eq!(
            v("50 dolar para real"),
            Some((Kind::Currency, "R$ 250,00".into()))
        );
        // Portuguese units must not be captured by the date/time handlers.
        assert_eq!(v("2 horas em minutos"), Some((Kind::Math, "120 minutos".into())));
        assert_eq!(v("1 dia em horas"), Some((Kind::Math, "24 horas".into())));
        // "libras" + a weight unit is mass; "libras" alone is currency.
        assert_eq!(
            v("10 libras em quilos"),
            Some((Kind::Math, "4,5359237 quilogramas".into()))
        );
        assert_eq!(v("10 libras").map(|(k, _)| k), Some(Kind::Currency));
    }

    #[test]
    fn ordinary_searches_stay_quiet() {
        for q in [
            "firefox",
            "terminal",
            "hora",
            "configurações",
            "euro truck simulator",
        ] {
            assert_eq!(kind(q), None, "{q}");
        }
    }

    #[test]
    fn currency_without_rates_is_silent() {
        let env = Env {
            now: test_support::now(),
            rates: None,
        };
        assert_eq!(evaluate("50 usd", &env), None);
    }
}
