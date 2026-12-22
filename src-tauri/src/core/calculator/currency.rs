//! Currency conversion with live rates.
//!
//! Policy: a currency query always tries for current rates (reusing them for
//! `FRESH_TTL` so typing doesn't fire a request per keystroke). If every source
//! fails, the last rates saved on disk are used and the result says how old
//! they are. A background task also refreshes them every `BACKGROUND_REFRESH`.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::math;
use super::text::format_number;
use super::{CalcResult, Kind};
use crate::core::text::fold;

/// Rates younger than this count as current: no request is made.
pub const FRESH_TTL_SECS: i64 = 10 * 60;
/// After every source failed, wait this long before trying again.
const RETRY_AFTER_FAILURE: Duration = Duration::from_secs(60);
/// Periodic refresh, independent of queries.
pub const BACKGROUND_REFRESH: Duration = Duration::from_secs(60 * 60);
const REQUEST_TIMEOUT: Duration = Duration::from_millis(2500);
/// Currency for bare amounts like "50 usd" (and USD when the amount is BRL).
const HOME_CURRENCY: &str = "BRL";

/// Exchange rates relative to USD (units of currency per 1 USD).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Snapshot {
    pub rates: HashMap<String, f64>,
    /// Unix seconds when these rates were downloaded.
    pub fetched_at: i64,
    pub source: String,
}

// ---------------------------------------------------------------------------
// Query parsing
// ---------------------------------------------------------------------------

/// Lowercase codes recognised without the user typing them in uppercase.
/// (Arbitrary 3-letter words like "cup" or "all" are real ISO codes too, so
/// only well-known ones are matched case-insensitively.)
const COMMON_CODES: &[&str] = &[
    "usd", "brl", "eur", "gbp", "jpy", "cad", "aud", "chf", "cny", "ars", "clp", "mxn", "cop", "pen", "uyu",
    "pyg", "bob", "inr", "krw", "rub", "zar", "sek", "nok", "dkk", "pln", "hkd", "sgd", "nzd", "ils", "aed",
    "sar", "czk", "huf", "thb", "php", "idr", "myr", "twd", "vnd",
];

fn alias(token: &str) -> Option<&'static str> {
    Some(match token {
        "r$" | "real" | "reais" => "BRL",
        "$" | "us$" | "dolar" | "dolares" | "dollar" | "dollars" => "USD",
        "€" | "euro" | "euros" => "EUR",
        "£" | "libra" | "libras" | "pound" | "pounds" => "GBP",
        "¥" | "iene" | "ienes" | "yen" => "JPY",
        "yuan" | "iuan" | "renminbi" => "CNY",
        "rupia" | "rupias" => "INR",
        "rublo" | "rublos" => "RUB",
        "guarani" | "guaranis" => "PYG",
        "bitcoin" | "bitcoins" => "BTC",
        _ => return None,
    })
}

/// Two-word names, matched before single words so "dólar canadense" isn't
/// read as USD followed by an unknown word.
fn alias_pair(first: &str, second: &str) -> Option<&'static str> {
    let first = first.trim_end_matches('s').trim_end_matches("e"); // peso(s), dolar(es), libra(s)
    let second = second.trim_end_matches('s');
    Some(match (first, second) {
        ("peso", "argentino") => "ARS",
        ("peso", "chileno") => "CLP",
        ("peso", "mexicano") => "MXN",
        ("peso", "colombiano") => "COP",
        ("peso", "uruguaio") => "UYU",
        ("dolar", "americano") => "USD",
        ("dolar", "canadense") => "CAD",
        ("dolar", "australiano") => "AUD",
        ("dolar", "neozelandes" | "neozelandese") => "NZD",
        ("libra", "esterlina") => "GBP",
        ("franco", "suico") => "CHF",
        ("coroa", "sueca") => "SEK",
        ("coroa", "norueguesa") => "NOK",
        ("coroa", "dinamarquesa") => "DKK",
        ("real", "brasileiro") | ("reai", "brasileiro") => "BRL",
        _ => return None,
    })
}

#[derive(Debug, Clone, PartialEq)]
pub struct Rewrite {
    /// fend-ready expression, e.g. `50 USD to BRL`.
    pub expr: String,
    pub from: String,
    pub to: String,
    pub comma: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Class {
    Num,
    Word,
    Op,
}

fn class(c: char) -> Class {
    if c.is_ascii_digit() || c == '.' || c == ',' {
        Class::Num
    } else if "+-*/()^".contains(c) {
        Class::Op
    } else {
        Class::Word
    }
}

/// "R$50,90+10usd" → ["R$", "50,90", "+", "10", "usd"].
fn tokenize(q: &str) -> Vec<(Class, String)> {
    let mut out: Vec<(Class, String)> = Vec::new();
    for word in q.split_whitespace() {
        let mut cur: Option<(Class, String)> = None;
        for c in word.chars() {
            let k = class(c);
            match &mut cur {
                Some((ck, s)) if *ck == k && k != Class::Op => s.push(c),
                _ => {
                    if let Some(t) = cur.take() {
                        out.push(t);
                    }
                    cur = Some((k, c.to_string()));
                }
            }
        }
        if let Some(t) = cur {
            out.push(t);
        }
    }
    out
}

/// Turns "50 usd em brl", "R$ 100", "10 euros" into a fend expression with
/// ISO codes. Returns `None` when the query doesn't name a currency next to
/// a number, so ordinary searches ("euro truck simulator") never qualify.
pub fn rewrite(q: &str, known: Option<&HashMap<String, f64>>) -> Option<Rewrite> {
    let tokens = tokenize(q);
    if !tokens.iter().any(|(k, _)| *k == Class::Num) {
        return None;
    }
    let mut out: Vec<(Class, String)> = Vec::new();
    let mut codes: Vec<String> = Vec::new();
    let mut has_target = false;

    let mut i = 0;
    while i < tokens.len() {
        let (k, tok) = (tokens[i].0, tokens[i].1.clone());
        i += 1;
        if k != Class::Word {
            out.push((k, tok));
            continue;
        }
        let f = fold(&tok);
        if let Some((Class::Word, next)) = tokens.get(i) {
            if let Some(code) = alias_pair(&f, &fold(next)) {
                i += 1;
                codes.push(code.to_string());
                out.push((Class::Word, code.to_string()));
                continue;
            }
        }
        let code = alias(&f).map(str::to_string).or_else(|| {
            let upper = tok.to_ascii_uppercase();
            let is_code_shape = tok.len() == 3 && tok.chars().all(|c| c.is_ascii_alphabetic());
            let common = COMMON_CODES.contains(&f.as_str());
            let typed_upper = tok == upper && known.is_some_and(|m| m.contains_key(&upper));
            (is_code_shape && (common || typed_upper)).then_some(upper)
        });
        if let Some(code) = code {
            codes.push(code.clone());
            out.push((Class::Word, code));
        } else if matches!(f.as_str(), "em" | "para" | "to" | "in") {
            has_target = true;
            out.push((Class::Word, "to".into()));
        } else {
            // Anything else ("truck", "apps") means this isn't a conversion.
            return None;
        }
    }
    if codes.is_empty() {
        return None;
    }

    // Symbol-first amounts: "BRL 50" → "50 BRL".
    let mut i = 0;
    while i + 1 < out.len() {
        let is_code = out[i].0 == Class::Word && codes.contains(&out[i].1);
        if is_code && out[i + 1].0 == Class::Num {
            out.swap(i, i + 1);
            i += 2;
        } else {
            i += 1;
        }
    }

    let from = codes[0].clone();
    let to = if has_target {
        codes.last().cloned().filter(|_| codes.len() > 1)?
    } else {
        let target = if from == HOME_CURRENCY {
            "USD"
        } else {
            HOME_CURRENCY
        };
        out.push((Class::Word, "to".into()));
        out.push((Class::Word, target.into()));
        target.to_string()
    };

    let expr = out.into_iter().map(|(_, s)| s).collect::<Vec<_>>().join(" ");
    let comma = math::uses_decimal_comma(&expr);
    Some(Rewrite {
        expr,
        from,
        to,
        comma,
    })
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

struct RateHandler(Arc<Snapshot>);

impl fend_core::ExchangeRateFnV2 for RateHandler {
    fn relative_to_base_currency(
        &self,
        currency: &str,
        _options: &fend_core::ExchangeRateFnV2Options,
    ) -> Result<f64, Box<dyn std::error::Error + Send + Sync + 'static>> {
        // fend wants how many units of `currency` one unit of the base (USD) buys.
        match self.0.rates.get(currency) {
            Some(per_usd) if *per_usd > 0.0 => Ok(*per_usd),
            _ => Err(format!("sem cotação para {currency}").into()),
        }
    }
}

/// Parses fend's "approx. 271.4952 BRL" into (271.4952, "BRL").
fn split_amount(result: &str, comma: bool) -> Option<(f64, String)> {
    let s = result.trim().trim_start_matches("approx.").trim();
    let (num, unit) = s.rsplit_once(' ')?;
    let normalized: String = if comma {
        num.replace('.', "").replace(',', ".")
    } else {
        num.replace(',', "")
    };
    Some((normalized.parse().ok()?, unit.to_string()))
}

fn money(v: f64) -> String {
    let decimals = if v.abs() >= 1.0 || v == 0.0 { 2 } else { 4 };
    format_number(v, decimals, true)
}

/// Brazilian style: "R$ 283,72", "US$ 10,00", "€ 5,40"; other codes trail.
fn with_currency(v: f64, code: &str) -> String {
    let symbol = match code {
        "BRL" => Some("R$"),
        "USD" => Some("US$"),
        "EUR" => Some("€"),
        "GBP" => Some("£"),
        _ => None,
    };
    match symbol {
        Some(sym) => format!("{sym} {}", money(v)),
        None => format!("{} {code}", money(v)),
    }
}

fn age_human(secs: i64) -> String {
    let secs = secs.max(0);
    match secs {
        0..=59 => "menos de 1 min".into(),
        60..=3599 => format!("{} min", secs / 60),
        3600..=86_399 => format!("{} h", secs / 3600),
        _ => {
            let d = secs / 86_400;
            if d == 1 {
                "1 dia".into()
            } else {
                format!("{d} dias")
            }
        }
    }
}

fn freshness(snapshot: &Snapshot, now: i64) -> String {
    let age = now - snapshot.fetched_at;
    if age <= FRESH_TTL_SECS {
        format!("cotação atual · {}", snapshot.source)
    } else {
        format!("cotação de {} atrás · sem conexão", age_human(age))
    }
}

pub fn evaluate(rw: &Rewrite, snapshot: &Arc<Snapshot>, now: i64) -> Option<CalcResult> {
    let handler = RateHandler(snapshot.clone());
    let raw = math::eval_raw(&rw.expr, rw.comma, |ctx| {
        ctx.set_exchange_rate_handler_v2(handler)
    })?;
    let (amount, unit) = split_amount(&raw, rw.comma)?;
    let value = with_currency(amount, &unit);

    let rate = snapshot.rates.get(&rw.to)? / snapshot.rates.get(&rw.from)?;
    let detail = format!(
        "1 {} = {} · {}",
        rw.from,
        with_currency(rate, &rw.to),
        freshness(snapshot, now)
    );
    Some(CalcResult::new(Kind::Currency, rw.expr.clone(), value).with_detail(detail))
}

// ---------------------------------------------------------------------------
// Fetching & caching
// ---------------------------------------------------------------------------

const SOURCES: &[(&str, &str)] = &[
    ("open.er-api.com", "https://open.er-api.com/v6/latest/USD"),
    (
        "frankfurter.dev",
        "https://api.frankfurter.dev/v1/latest?base=USD",
    ),
];

fn rates_from_json(rates: &Value) -> Option<HashMap<String, f64>> {
    let mut map: HashMap<String, f64> = rates
        .as_object()?
        .iter()
        .filter_map(|(k, v)| Some((k.to_ascii_uppercase(), v.as_f64().filter(|r| *r > 0.0)?)))
        .collect();
    // Frankfurter omits the base currency itself.
    map.insert("USD".into(), 1.0);
    (map.len() > 1).then_some(map)
}

/// Accepts both sources' shapes: `{"result":"success","rates":{…}}` and
/// `{"base":"USD","rates":{…}}`.
pub fn parse_response(body: &Value) -> Option<HashMap<String, f64>> {
    if body
        .get("result")
        .and_then(Value::as_str)
        .is_some_and(|r| r != "success")
    {
        return None;
    }
    rates_from_json(body.get("rates")?)
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

async fn fetch_latest() -> Result<Snapshot, String> {
    // reqwest is built without a bundled crypto provider (same as the updater).
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .user_agent("corely")
        .build()
        .map_err(|e| e.to_string())?;

    let mut last_err = String::from("nenhuma fonte disponível");
    for (name, url) in SOURCES {
        let attempt = async {
            let body: Value = client
                .get(*url)
                .send()
                .await
                .and_then(|r| r.error_for_status())
                .map_err(|e| e.to_string())?
                .json()
                .await
                .map_err(|e| e.to_string())?;
            parse_response(&body).ok_or_else(|| format!("{name}: resposta inválida"))
        };
        match attempt.await {
            Ok(rates) => {
                return Ok(Snapshot {
                    rates,
                    fetched_at: unix_now(),
                    source: name.to_string(),
                })
            }
            Err(e) => last_err = format!("{name}: {e}"),
        }
    }
    Err(last_err)
}

#[derive(Default)]
pub struct CurrencyState {
    snapshot: RwLock<Option<Arc<Snapshot>>>,
    /// Serialises fetches: concurrent keystrokes wait for one request.
    fetch_lock: tokio::sync::Mutex<()>,
    last_failure: Mutex<Option<Instant>>,
    cache_path: OnceLock<PathBuf>,
}

impl CurrencyState {
    pub fn snapshot(&self) -> Option<Arc<Snapshot>> {
        self.snapshot.read().unwrap().clone()
    }

    /// Points the state at its disk cache and loads whatever is there.
    pub fn init(&self, path: PathBuf) {
        if let Ok(bytes) = std::fs::read(&path) {
            if let Ok(snap) = serde_json::from_slice::<Snapshot>(&bytes) {
                *self.snapshot.write().unwrap() = Some(Arc::new(snap));
            }
        }
        let _ = self.cache_path.set(path);
    }

    fn is_fresh(&self) -> bool {
        self.snapshot()
            .is_some_and(|s| unix_now() - s.fetched_at <= FRESH_TTL_SECS)
    }

    fn failed_recently(&self) -> bool {
        self.last_failure
            .lock()
            .unwrap()
            .is_some_and(|t| t.elapsed() < RETRY_AFTER_FAILURE)
    }

    /// Makes sure rates are current, downloading them if needed. Never
    /// fails: on network errors the cached rates simply stay in place.
    pub async fn ensure_fresh(&self) {
        if self.is_fresh() {
            return;
        }
        let _guard = self.fetch_lock.lock().await;
        if self.is_fresh() || self.failed_recently() {
            return;
        }
        match fetch_latest().await {
            Ok(snap) => {
                if let Some(path) = self.cache_path.get() {
                    if let Some(dir) = path.parent() {
                        let _ = std::fs::create_dir_all(dir);
                    }
                    if let Ok(json) = serde_json::to_vec(&snap) {
                        let _ = std::fs::write(path, json);
                    }
                }
                *self.snapshot.write().unwrap() = Some(Arc::new(snap));
                *self.last_failure.lock().unwrap() = None;
            }
            Err(e) => {
                eprintln!("[calculator] falha ao buscar cotações: {e}");
                *self.last_failure.lock().unwrap() = Some(Instant::now());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_support::{now, snapshot};
    use super::*;

    fn rw(q: &str) -> Option<Rewrite> {
        rewrite(q, None)
    }

    fn convert(q: &str, fetched_at: i64) -> CalcResult {
        evaluate(&rw(q).unwrap(), &snapshot(fetched_at), now().timestamp()).unwrap()
    }

    #[test]
    fn rewrites_common_phrasings() {
        assert_eq!(rw("50 usd em brl").unwrap().expr, "50 USD to BRL");
        assert_eq!(rw("50usd to eur").unwrap().expr, "50 USD to EUR");
        assert_eq!(rw("R$ 100 para dólares").unwrap().expr, "100 BRL to USD");
        assert_eq!(rw("10 euros").unwrap().expr, "10 EUR to BRL");
        assert_eq!(rw("100 reais").unwrap().expr, "100 BRL to USD");
        assert_eq!(rw("$20").unwrap().expr, "20 USD to BRL");
        assert_eq!(rw("50 dolar to real").unwrap().expr, "50 USD to BRL");
        assert_eq!(rw("50 dólar para real").unwrap().expr, "50 USD to BRL");
        assert_eq!(rw("50 dolares em reais").unwrap().expr, "50 USD to BRL");
    }

    #[test]
    fn multi_word_currency_names() {
        assert_eq!(
            rw("1000 pesos argentinos em reais").unwrap().expr,
            "1000 ARS to BRL"
        );
        assert_eq!(rw("1000 peso argentino").unwrap().expr, "1000 ARS to BRL");
        assert_eq!(
            rw("50 dólares canadenses para real").unwrap().expr,
            "50 CAD to BRL"
        );
        assert_eq!(rw("10 libras esterlinas em euros").unwrap().expr, "10 GBP to EUR");
        assert_eq!(rw("20 francos suíços").unwrap().expr, "20 CHF to BRL");
        assert_eq!(rw("100 reais em pesos chilenos").unwrap().expr, "100 BRL to CLP");
        assert_eq!(rw("5 dólar americano").unwrap().expr, "5 USD to BRL");
        assert_eq!(rw("100 yuan").unwrap().expr, "100 CNY to BRL");
    }

    #[test]
    fn ignores_non_currency_queries() {
        for q in [
            "euro truck simulator",
            "2+2",
            "5 km to m",
            "10 cups to ml",
            "firefox 3",
            "50 usd em",
        ] {
            assert_eq!(rw(q), None, "{q}");
        }
    }

    #[test]
    fn uppercase_codes_need_known_rates() {
        assert_eq!(rw("10 ISK"), None);
        let snap = snapshot(0);
        let mut rates = snap.rates.clone();
        rates.insert("ISK".into(), 140.0);
        assert_eq!(rewrite("10 ISK", Some(&rates)).unwrap().expr, "10 ISK to BRL");
    }

    #[test]
    fn converts_with_rates_and_marks_them_current() {
        let r = convert("50 usd em brl", now().timestamp() - 30);
        assert_eq!(r.value, "R$ 250,00");
        assert_eq!(r.kind, Kind::Currency);
        assert_eq!(
            r.detail.as_deref(),
            Some("1 USD = R$ 5,00 · cotação atual · test")
        );
    }

    #[test]
    fn stale_rates_say_how_old_they_are() {
        let r = convert("10 eur", now().timestamp() - 3 * 3600);
        assert_eq!(r.value, "R$ 62,50");
        assert!(r.detail.unwrap().ends_with("cotação de 3 h atrás · sem conexão"));
    }

    #[test]
    fn brazilian_formatting_follows_the_input() {
        let r = convert("1.000,50 brl em usd", now().timestamp());
        assert_eq!(r.value, "US$ 200,10");
        assert_eq!(
            r.detail.as_deref(),
            Some("1 BRL = US$ 0,2000 · cotação atual · test")
        );
    }

    #[test]
    fn other_currencies_keep_their_code() {
        assert_eq!(with_currency(1234.5, "JPY"), "1.234,50 JPY");
        assert_eq!(with_currency(0.5, "EUR"), "€ 0,5000");
    }

    #[test]
    fn arithmetic_across_currencies() {
        assert_eq!(
            convert("10 usd + 8 eur em brl", now().timestamp()).value,
            "R$ 100,00"
        );
    }

    #[test]
    fn parses_both_source_formats() {
        let er: Value = serde_json::from_str(
            r#"{"result":"success","base_code":"USD","rates":{"USD":1,"BRL":5.43,"EUR":0.92}}"#,
        )
        .unwrap();
        let ff: Value =
            serde_json::from_str(r#"{"amount":1.0,"base":"USD","rates":{"BRL":5.43,"EUR":0.92}}"#).unwrap();
        let bad: Value = serde_json::from_str(r#"{"result":"error","error-type":"x"}"#).unwrap();
        assert_eq!(parse_response(&er).unwrap()["BRL"], 5.43);
        assert_eq!(parse_response(&ff).unwrap()["USD"], 1.0);
        assert_eq!(parse_response(&bad), None);
    }

    #[test]
    fn disk_cache_round_trip() {
        let dir = std::env::temp_dir().join(format!("corely-rates-{}", std::process::id()));
        let path = dir.join("rates.json");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path, serde_json::to_vec(&*snapshot(123)).unwrap()).unwrap();
        let state = CurrencyState::default();
        state.init(path);
        assert_eq!(state.snapshot().unwrap().fetched_at, 123);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Hits the real APIs: `cargo test -- --ignored live_fetch`.
    #[tokio::test]
    #[ignore]
    async fn live_fetch() {
        let snap = fetch_latest().await.expect("fetch");
        assert!(snap.rates["BRL"] > 1.0, "{snap:?}");
    }
}
