//! World clock and time-zone conversion.
//!
//! - `hora em tóquio`, `que horas são em londres`, `time in new york`, `tokyo time`
//! - `15:00 em tóquio`, `3pm in london` (your local time → there)
//! - `9h nova york em londres` (there → elsewhere)

use chrono::{DateTime, Datelike, FixedOffset, NaiveTime, Offset, TimeZone, Timelike};
use chrono_tz::Tz;

use super::text::strip_any_prefix;
use super::{CalcResult, Kind};
use crate::core::text::fold;

/// Portuguese names, countries and abbreviations → (IANA zone, display name).
const ALIASES: &[(&str, &str, &str)] = &[
    ("toquio", "Asia/Tokyo", "Tóquio"),
    ("japao", "Asia/Tokyo", "Japão"),
    ("londres", "Europe/London", "Londres"),
    ("inglaterra", "Europe/London", "Inglaterra"),
    ("reino unido", "Europe/London", "Reino Unido"),
    ("nova york", "America/New_York", "Nova York"),
    ("nova iorque", "America/New_York", "Nova York"),
    ("ny", "America/New_York", "Nova York"),
    ("sao francisco", "America/Los_Angeles", "São Francisco"),
    ("california", "America/Los_Angeles", "Califórnia"),
    ("lisboa", "Europe/Lisbon", "Lisboa"),
    ("portugal", "Europe/Lisbon", "Portugal"),
    ("madri", "Europe/Madrid", "Madri"),
    ("espanha", "Europe/Madrid", "Espanha"),
    ("paris", "Europe/Paris", "Paris"),
    ("franca", "Europe/Paris", "França"),
    ("berlim", "Europe/Berlin", "Berlim"),
    ("alemanha", "Europe/Berlin", "Alemanha"),
    ("roma", "Europe/Rome", "Roma"),
    ("italia", "Europe/Rome", "Itália"),
    ("amsterda", "Europe/Amsterdam", "Amsterdã"),
    ("zurique", "Europe/Zurich", "Zurique"),
    ("suica", "Europe/Zurich", "Suíça"),
    ("moscou", "Europe/Moscow", "Moscou"),
    ("russia", "Europe/Moscow", "Rússia"),
    ("istambul", "Europe/Istanbul", "Istambul"),
    ("turquia", "Europe/Istanbul", "Turquia"),
    ("pequim", "Asia/Shanghai", "Pequim"),
    ("xangai", "Asia/Shanghai", "Xangai"),
    ("china", "Asia/Shanghai", "China"),
    ("seul", "Asia/Seoul", "Seul"),
    ("coreia", "Asia/Seoul", "Coreia do Sul"),
    ("cingapura", "Asia/Singapore", "Cingapura"),
    ("singapura", "Asia/Singapore", "Singapura"),
    ("india", "Asia/Kolkata", "Índia"),
    ("nova delhi", "Asia/Kolkata", "Nova Délhi"),
    ("mumbai", "Asia/Kolkata", "Mumbai"),
    ("australia", "Australia/Sydney", "Austrália"),
    ("cidade do mexico", "America/Mexico_City", "Cidade do México"),
    ("mexico", "America/Mexico_City", "México"),
    ("canada", "America/Toronto", "Canadá"),
    ("argentina", "America/Argentina/Buenos_Aires", "Argentina"),
    ("buenos aires", "America/Argentina/Buenos_Aires", "Buenos Aires"),
    ("chile", "America/Santiago", "Chile"),
    ("colombia", "America/Bogota", "Colômbia"),
    ("peru", "America/Lima", "Peru"),
    ("joanesburgo", "Africa/Johannesburg", "Joanesburgo"),
    ("africa do sul", "Africa/Johannesburg", "África do Sul"),
    ("egito", "Africa/Cairo", "Egito"),
    ("brasil", "America/Sao_Paulo", "Brasil"),
    ("brasilia", "America/Sao_Paulo", "Brasília"),
    ("rio de janeiro", "America/Sao_Paulo", "Rio de Janeiro"),
    ("rio", "America/Sao_Paulo", "Rio de Janeiro"),
    ("belo horizonte", "America/Sao_Paulo", "Belo Horizonte"),
    ("curitiba", "America/Sao_Paulo", "Curitiba"),
    ("porto alegre", "America/Sao_Paulo", "Porto Alegre"),
    ("florianopolis", "America/Sao_Paulo", "Florianópolis"),
    ("salvador", "America/Bahia", "Salvador"),
    ("belem", "America/Belem", "Belém"),
    ("acre", "America/Rio_Branco", "Acre"),
    ("fernando de noronha", "America/Noronha", "Fernando de Noronha"),
    ("utc", "UTC", "UTC"),
    ("gmt", "UTC", "GMT"),
    ("brt", "America/Sao_Paulo", "BRT"),
    ("est", "America/New_York", "EST"),
    ("edt", "America/New_York", "EDT"),
    ("et", "America/New_York", "ET"),
    ("cst", "America/Chicago", "CST"),
    ("pst", "America/Los_Angeles", "PST"),
    ("pdt", "America/Los_Angeles", "PDT"),
    ("pt", "America/Los_Angeles", "PT"),
    ("cet", "Europe/Paris", "CET"),
    ("cest", "Europe/Paris", "CEST"),
    ("bst", "Europe/London", "BST"),
    ("jst", "Asia/Tokyo", "JST"),
    ("ist", "Asia/Kolkata", "IST"),
];

fn title_case(s: &str) -> String {
    s.split(' ')
        .map(|w| {
            let mut c = w.chars();
            c.next()
                .map(|f| f.to_uppercase().chain(c).collect())
                .unwrap_or_default()
        })
        .collect::<Vec<String>>()
        .join(" ")
}

fn resolve_place(name: &str) -> Option<(Tz, String)> {
    let n = fold(name);
    let n = n.trim_start_matches("o ").trim_start_matches("a ").trim();
    if n.is_empty() {
        return None;
    }
    if let Some((_, zone, display)) = ALIASES.iter().find(|(a, _, _)| *a == n) {
        return Some((zone.parse().ok()?, display.to_string()));
    }
    // A full IANA name: "America/New_York", "europe/berlin".
    if n.contains('/') {
        if let Ok(tz) = Tz::from_str_insensitive(&n.replace(' ', "_")) {
            return Some((tz, tz.name().rsplit('/').next()?.replace('_', " ")));
        }
    }
    // Any zone's city: "new york", "sao paulo", "tokyo", "manaus".
    let wanted = n.replace(' ', "_");
    chrono_tz::TZ_VARIANTS
        .iter()
        .find(|tz| {
            tz.name()
                .rsplit('/')
                .next()
                .is_some_and(|city| city.eq_ignore_ascii_case(&wanted))
        })
        .map(|tz| (*tz, title_case(n)))
}

/// `15`, `15:30`, `15h`, `15h30`, `3pm`, `3:30 am`.
fn parse_clock(s: &str) -> Option<NaiveTime> {
    let s = s.trim().replace(' ', "");
    let (body, pm) = if let Some(b) = s.strip_suffix("pm") {
        (b.to_string(), Some(true))
    } else if let Some(b) = s.strip_suffix("am") {
        (b.to_string(), Some(false))
    } else {
        (s, None)
    };
    let body = body.trim_end_matches('h');
    let (h, m) = match body.split_once([':', 'h']) {
        Some((h, m)) => (h, m),
        None => (body, "0"),
    };
    if h.is_empty()
        || h.len() > 2
        || !h.bytes().all(|b| b.is_ascii_digit())
        || !m.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let (mut h, m): (u32, u32) = (h.parse().ok()?, if m.is_empty() { 0 } else { m.parse().ok()? });
    match pm {
        Some(true) if (1..12).contains(&h) => h += 12,
        Some(false) if h == 12 => h = 0,
        Some(_) if !(1..=12).contains(&h) => return None,
        _ => {}
    }
    NaiveTime::from_hms_opt(h, m, 0)
}

fn offset_label(seconds: i32) -> String {
    let sign = if seconds < 0 { '-' } else { '+' };
    let (h, m) = (seconds.abs() / 3600, (seconds.abs() % 3600) / 60);
    if m == 0 {
        format!("UTC{sign}{h}")
    } else {
        format!("UTC{sign}{h}:{m:02}")
    }
}

fn difference_label(seconds: i32) -> String {
    if seconds == 0 {
        return "mesmo horário que aqui".into();
    }
    let (h, m) = (seconds.abs() / 3600, (seconds.abs() % 3600) / 60);
    let amount = match (h, m) {
        (0, m) => format!("{m} min"),
        (h, 0) => format!("{h} h"),
        (h, m) => format!("{h} h {m} min"),
    };
    let dir = if seconds > 0 { "à frente" } else { "atrás" };
    format!("{amount} {dir}")
}

const WEEKDAYS: [&str; 7] = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
const MONTHS: [&str; 12] = [
    "jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez",
];

fn short_day<T: TimeZone>(dt: &DateTime<T>) -> String {
    format!(
        "{}, {} {}",
        WEEKDAYS[dt.weekday().num_days_from_monday() as usize],
        dt.day(),
        MONTHS[dt.month0() as usize]
    )
}

fn hhmm<T: TimeZone>(dt: &DateTime<T>) -> String {
    format!("{:02}:{:02}", dt.hour(), dt.minute())
}

fn offset_of<T: TimeZone>(dt: &DateTime<T>) -> i32 {
    dt.offset().fix().local_minus_utc()
}

pub fn evaluate(query: &str, now: DateTime<FixedOffset>) -> Option<CalcResult> {
    let q = fold(query);
    let q = q.trim_end_matches('?');

    // World clock: "hora em tóquio", "tokyo time".
    let place = strip_any_prefix(
        q,
        &[
            "que horas sao em ",
            "que horas sao no ",
            "que horas sao na ",
            "horas em ",
            "hora em ",
            "hora no ",
            "hora na ",
            "horario em ",
            "horario de ",
            "agora em ",
            "time in ",
            "time at ",
            "now in ",
            // Short forms ("time londres", "hora tóquio"): only count when the
            // rest resolves to a place, so "time tracker" stays a search.
            "time ",
            "hora ",
            "horas ",
            "horario ",
        ],
    )
    .or_else(|| q.strip_suffix(" time"));
    if let Some(place) = place {
        let (tz, name) = resolve_place(place)?;
        let there = now.with_timezone(&tz);
        let delta = offset_of(&there) - offset_of(&now);
        let detail = format!(
            "{} · {} ({}) · {}",
            short_day(&there),
            name,
            offset_label(offset_of(&there)),
            difference_label(delta)
        );
        return Some(CalcResult::new(Kind::Time, query.trim(), hhmm(&there)).with_detail(detail));
    }

    // Conversion: "<time> [<from place>] em|in|to|para <place>".
    let (clock_part, rest) = q.split_once(' ')?;
    // "3 pm in london": the am/pm marker may be its own word.
    let (time, rest) = match rest.split_once(' ') {
        Some((marker @ ("am" | "pm"), after)) => (parse_clock(&format!("{clock_part}{marker}"))?, after),
        _ => (parse_clock(clock_part)?, rest),
    };
    let (source, target) = [" em ", " in ", " to ", " para "]
        .iter()
        .find_map(|sep| rest.split_once(sep))
        .or_else(|| strip_any_prefix(rest, &["em ", "in ", "to ", "para "]).map(|t| ("", t)))?;

    let (target_tz, target_name) = resolve_place(target)?;
    let source_dt: DateTime<FixedOffset> = if source.trim().is_empty() {
        now.timezone()
            .from_local_datetime(&now.date_naive().and_time(time))
            .single()?
    } else {
        let (src_tz, _) = resolve_place(source)?;
        let src_today = now.with_timezone(&src_tz).date_naive();
        src_tz
            .from_local_datetime(&src_today.and_time(time))
            .earliest()?
            .fixed_offset()
    };
    let there = source_dt.with_timezone(&target_tz);
    let detail = format!(
        "{} · {} ({})",
        short_day(&there),
        target_name,
        offset_label(offset_of(&there))
    );
    Some(CalcResult::new(Kind::Time, query.trim(), hhmm(&there)).with_detail(detail))
}

#[cfg(test)]
mod tests {
    use super::super::test_support::now;
    use super::*;

    fn eval(q: &str) -> Option<(String, String)> {
        evaluate(q, now()).map(|r| (r.value, r.detail.unwrap_or_default()))
    }

    #[test]
    fn world_clock() {
        // 10:30 in São Paulo (UTC-3) = 13:30 UTC = 22:30 in Tokyo.
        let (v, d) = eval("hora em Tóquio").unwrap();
        assert_eq!(v, "22:30");
        assert_eq!(d, "ter, 22 dez · Tóquio (UTC+9) · 12 h à frente");
        assert_eq!(eval("time in new york").unwrap().0, "08:30");
        assert_eq!(eval("que horas são em Londres?").unwrap().0, "13:30");
        assert_eq!(eval("tokyo time").unwrap().0, "22:30");
        assert_eq!(eval("hora em manaus").unwrap().0, "09:30");
        assert!(eval("hora em india")
            .unwrap()
            .1
            .contains("(UTC+5:30) · 8 h 30 min à frente"));
        assert!(eval("hora em sao paulo")
            .unwrap()
            .1
            .ends_with("mesmo horário que aqui"));
    }

    #[test]
    fn crosses_midnight() {
        let (v, d) = eval("15:00 em tóquio").unwrap();
        assert_eq!(v, "03:00");
        assert!(d.starts_with("qua, 23 dez"));
    }

    #[test]
    fn converts_local_and_named_times() {
        assert_eq!(eval("3pm in london").unwrap().0, "18:00");
        assert_eq!(eval("3 pm in london").unwrap().0, "18:00");
        assert_eq!(eval("15h30 em utc").unwrap().0, "18:30");
        assert_eq!(eval("9h nova york em londres").unwrap().0, "14:00");
        assert_eq!(eval("12am to utc").unwrap().0, "03:00");
    }

    #[test]
    fn ignores_everything_else() {
        assert_eq!(eval("time londres").unwrap().0, "13:30");
        assert_eq!(eval("hora tóquio").unwrap().0, "22:30");
        assert_eq!(eval("horário nova york").unwrap().0, "08:30");
        for q in [
            "time tracker",
            "hora extra",
            "horas trabalhadas",
            "hora",
            "hora em",
            "hora em lugar nenhum",
            "15 + 3",
            "50 usd em brl",
            "5 km em m",
            "time",
        ] {
            assert_eq!(eval(q), None, "{q}");
        }
    }
}
