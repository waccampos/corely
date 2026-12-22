//! Date arithmetic in Portuguese and English.
//!
//! - `hoje + 30 dias`, `amanhã - 1 semana`, `25/12/2026 + 2 meses`
//! - `dias até natal`, `days until 01/03/2027`
//! - `25/12/2026 - 01/01/2026` (difference in days)
//! - `próxima sexta`, `next friday`, `hoje`, `25/12/2026`

use chrono::{Datelike, Duration, Months, NaiveDate, Weekday};

use super::text::{plural, strip_any_prefix};
use super::{CalcResult, Kind};
use crate::core::text::fold;

const WEEKDAYS_PT: [&str; 7] = [
    "segunda-feira",
    "terça-feira",
    "quarta-feira",
    "quinta-feira",
    "sexta-feira",
    "sábado",
    "domingo",
];
const MONTHS_PT: [&str; 12] = [
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
];

fn weekday_from(word: &str) -> Option<Weekday> {
    let w = word.trim_end_matches("-feira").trim_end_matches(" feira");
    Some(match w {
        "segunda" | "monday" => Weekday::Mon,
        "terca" | "tuesday" => Weekday::Tue,
        "quarta" | "wednesday" => Weekday::Wed,
        "quinta" | "thursday" => Weekday::Thu,
        "sexta" | "friday" => Weekday::Fri,
        "sabado" | "saturday" => Weekday::Sat,
        "domingo" | "sunday" => Weekday::Sun,
        _ => return None,
    })
}

/// Next date strictly after `today` with the given month/day.
fn next_annual(today: NaiveDate, month: u32, day: u32) -> Option<NaiveDate> {
    let this_year = NaiveDate::from_ymd_opt(today.year(), month, day)?;
    if this_year > today {
        Some(this_year)
    } else {
        NaiveDate::from_ymd_opt(today.year() + 1, month, day)
    }
}

/// `25/12/2026`, `25/12/26`, `2026-12-25`; `25/12` only when `partial`.
fn parse_literal(s: &str, today: NaiveDate, partial: bool) -> Option<NaiveDate> {
    if let Some((y, rest)) = s.split_once('-') {
        let (m, d) = rest.split_once('-')?;
        if y.len() == 4 {
            return NaiveDate::from_ymd_opt(y.parse().ok()?, m.parse().ok()?, d.parse().ok()?);
        }
        return None;
    }
    let parts: Vec<&str> = s.split('/').collect();
    if !parts
        .iter()
        .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    let (d, m) = (parts.first()?.parse().ok()?, parts.get(1)?.parse().ok()?);
    match parts.len() {
        3 => {
            let y: i32 = parts[2].parse().ok()?;
            let y = match parts[2].len() {
                2 => 2000 + y,
                4 => y,
                _ => return None,
            };
            NaiveDate::from_ymd_opt(y, m, d)
        }
        2 if partial => NaiveDate::from_ymd_opt(today.year(), m, d),
        _ => None,
    }
}

/// Resolves a date expression with no arithmetic. `partial` allows
/// ambiguous forms (`25/12` could also be a division).
fn parse_anchor(s: &str, today: NaiveDate, partial: bool) -> Option<NaiveDate> {
    let s = s.trim();
    match s {
        "hoje" | "today" | "agora" | "now" => return Some(today),
        "amanha" | "tomorrow" => return today.succ_opt(),
        "ontem" | "yesterday" => return today.pred_opt(),
        "depois de amanha" => return today.checked_add_signed(Duration::days(2)),
        "anteontem" => return today.checked_sub_signed(Duration::days(2)),
        "natal" | "christmas" => return next_annual(today, 12, 25),
        "ano novo" | "new year" | "reveillon" => return next_annual(today, 1, 1),
        _ => {}
    }
    if let Some(day) = strip_any_prefix(s, &["proxima ", "proximo ", "next "]).and_then(weekday_from) {
        let mut d = today.succ_opt()?;
        while d.weekday() != day {
            d = d.succ_opt()?;
        }
        return Some(d);
    }
    parse_literal(s, today, partial)
}

#[derive(Clone, Copy)]
enum Unit {
    Day,
    Week,
    Month,
    Year,
}

fn unit_from(word: &str) -> Option<Unit> {
    Some(match word {
        "d" | "dia" | "dias" | "day" | "days" => Unit::Day,
        "sem" | "semana" | "semanas" | "w" | "week" | "weeks" => Unit::Week,
        "mes" | "meses" | "month" | "months" => Unit::Month,
        "a" | "ano" | "anos" | "y" | "year" | "years" => Unit::Year,
        _ => return None,
    })
}

/// `+ 2 semanas - 1 dia` → [(2, Week), (-1, Day)].
fn parse_ops(s: &str) -> Option<Vec<(i64, Unit)>> {
    let mut ops = Vec::new();
    let mut rest = s.trim();
    while !rest.is_empty() {
        let sign = match rest.as_bytes()[0] {
            b'+' => 1,
            b'-' => -1,
            _ => return None,
        };
        rest = rest[1..].trim_start();
        let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0 {
            return None;
        }
        let n: i64 = rest[..digits].parse().ok()?;
        rest = rest[digits..].trim_start();
        let letters = rest.find(|c: char| !c.is_alphabetic()).unwrap_or(rest.len());
        let unit = unit_from(&rest[..letters])?;
        rest = rest[letters..].trim_start();
        ops.push((sign * n, unit));
    }
    Some(ops)
}

fn apply(date: NaiveDate, n: i64, unit: Unit) -> Option<NaiveDate> {
    let months = |m: i64| {
        let abs = Months::new(u32::try_from(m.unsigned_abs()).ok()?);
        if m >= 0 {
            date.checked_add_months(abs)
        } else {
            date.checked_sub_months(abs)
        }
    };
    match unit {
        Unit::Day => date.checked_add_signed(Duration::try_days(n)?),
        Unit::Week => date.checked_add_signed(Duration::try_weeks(n)?),
        Unit::Month => months(n),
        Unit::Year => months(n.checked_mul(12)?),
    }
}

fn long_date(d: NaiveDate) -> String {
    format!(
        "{}, {} de {} de {}",
        WEEKDAYS_PT[d.weekday().num_days_from_monday() as usize],
        d.day(),
        MONTHS_PT[d.month0() as usize],
        d.year()
    )
}

fn relative(d: NaiveDate, today: NaiveDate) -> String {
    match (d - today).num_days() {
        0 => "hoje".into(),
        1 => "amanhã".into(),
        -1 => "ontem".into(),
        n if n > 0 => format!("daqui a {n} dias"),
        n => format!("há {} dias", -n),
    }
}

fn date_result(q: &str, d: NaiveDate, today: NaiveDate) -> CalcResult {
    CalcResult::new(Kind::Date, q, d.format("%d/%m/%Y").to_string()).with_detail(format!(
        "{} · {}",
        long_date(d),
        relative(d, today)
    ))
}

fn weeks_and_days(days: i64) -> String {
    let (w, d) = (days.abs() / 7, days.abs() % 7);
    match (w, d) {
        (0, _) => plural(days.abs(), "dia", "dias"),
        (_, 0) => plural(w, "semana", "semanas"),
        _ => format!(
            "{} e {}",
            plural(w, "semana", "semanas"),
            plural(d, "dia", "dias")
        ),
    }
}

pub fn evaluate(query: &str, today: NaiveDate) -> Option<CalcResult> {
    let q = fold(query);

    // "dias até natal", "days until 01/03/2027"
    let until = strip_any_prefix(
        &q,
        &[
            "quantos dias ate ",
            "quantos dias para ",
            "dias ate ",
            "dias para o ",
            "dias para ",
            "days until ",
            "days till ",
        ],
    );
    if let Some(target) = until {
        let d = parse_anchor(target, today, true)?;
        let n = (d - today).num_days();
        let value = if n >= 0 {
            plural(n, "dia", "dias")
        } else {
            format!("{} atrás", plural(-n, "dia", "dias"))
        };
        return Some(
            CalcResult::new(Kind::Date, query.trim(), value).with_detail(format!(
                "{} · {}",
                long_date(d),
                weeks_and_days(n)
            )),
        );
    }

    // "25/12/2026 - 01/01/2026"
    if let Some((a, b)) = q.split_once(" - ") {
        if let (Some(a), Some(b)) = (parse_anchor(a, today, false), parse_anchor(b, today, false)) {
            let n = (a - b).num_days();
            return Some(
                CalcResult::new(Kind::Date, query.trim(), plural(n, "dia", "dias"))
                    .with_detail(weeks_and_days(n)),
            );
        }
    }

    // "hoje + 30 dias": the anchor ends right before the first +/- that
    // starts a valid list of operations.
    for (i, c) in q.char_indices() {
        if c != '+' && c != '-' {
            continue;
        }
        let (anchor, ops) = (&q[..i], &q[i..]);
        if anchor.trim().is_empty() {
            continue;
        }
        if let (Some(d), Some(ops)) = (parse_anchor(anchor, today, true), parse_ops(ops)) {
            let d = ops.into_iter().try_fold(d, |d, (n, u)| apply(d, n, u))?;
            return Some(date_result(query.trim(), d, today));
        }
    }

    // A bare date or keyword: "hoje", "próxima sexta", "25/12/2026".
    parse_anchor(&q, today, false).map(|d| date_result(query.trim(), d, today))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 22).unwrap() // a Tuesday
    }

    fn eval(q: &str) -> Option<(String, String)> {
        evaluate(q, today()).map(|r| (r.value, r.detail.unwrap_or_default()))
    }

    fn val(q: &str) -> Option<String> {
        eval(q).map(|(v, _)| v)
    }

    #[test]
    fn keywords() {
        assert_eq!(val("hoje").as_deref(), Some("22/12/2026"));
        assert_eq!(val("Amanhã").as_deref(), Some("23/12/2026"));
        assert_eq!(val("yesterday").as_deref(), Some("21/12/2026"));
        assert_eq!(
            eval("hoje").unwrap().1,
            "terça-feira, 22 de dezembro de 2026 · hoje"
        );
    }

    #[test]
    fn arithmetic() {
        assert_eq!(val("hoje + 30 dias").as_deref(), Some("21/01/2027"));
        assert_eq!(val("today + 2 weeks").as_deref(), Some("05/01/2027"));
        assert_eq!(val("hoje - 1 mês").as_deref(), Some("22/11/2026"));
        assert_eq!(val("hoje + 1 ano - 1 dia").as_deref(), Some("21/12/2027"));
        assert_eq!(val("31/01/2027 + 1 mes").as_deref(), Some("28/02/2027"));
        assert_eq!(val("25/12 + 10 dias").as_deref(), Some("04/01/2027"));
        assert_eq!(val("2026-12-25+1d").as_deref(), Some("26/12/2026"));
        assert!(eval("hoje + 30 dias").unwrap().1.ends_with("daqui a 30 dias"));
    }

    #[test]
    fn days_until() {
        assert_eq!(val("dias até natal").as_deref(), Some("3 dias"));
        assert_eq!(val("days until new year").as_deref(), Some("10 dias"));
        assert_eq!(val("quantos dias até 01/03/2027").as_deref(), Some("69 dias"));
        assert_eq!(val("dias até 20/12/2026").as_deref(), Some("2 dias atrás"));
        assert!(eval("quantos dias até 01/03/2027")
            .unwrap()
            .1
            .ends_with("9 semanas e 6 dias"));
    }

    #[test]
    fn difference_between_dates() {
        assert_eq!(val("25/12/2026 - 01/01/2026").as_deref(), Some("358 dias"));
    }

    #[test]
    fn next_weekday() {
        assert_eq!(val("próxima sexta").as_deref(), Some("25/12/2026"));
        assert_eq!(val("next tuesday").as_deref(), Some("29/12/2026"));
    }

    #[test]
    fn bare_full_date() {
        assert!(eval("01/01/2027").unwrap().1.starts_with("sexta-feira"));
    }

    #[test]
    fn leaves_math_and_searches_alone() {
        for q in [
            "25/12",
            "10/2",
            "2+2",
            "hoje é dia",
            "firefox",
            "dias",
            "hora em tokyo",
            "32/13/2026",
        ] {
            assert_eq!(val(q), None, "{q}");
        }
    }
}
