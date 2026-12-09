//! Snapvere by Brendigo — local wall-clock compatibility for persisted media and diagnostics.

use jiff::{tz::TimeZone, Timestamp};

pub(crate) fn unix_millis() -> i64 {
    Timestamp::now().as_millisecond()
}

fn utc_date_at(timestamp: Timestamp) -> String {
    timestamp.strftime("%Y-%m-%d").to_string()
}

pub(crate) fn utc_date() -> String {
    utc_date_at(Timestamp::now())
}

fn log_stamp_at(timestamp: Timestamp, zone: TimeZone) -> String {
    timestamp
        .to_zoned(zone)
        .strftime("%Y-%m-%d %H:%M:%S%.3f")
        .to_string()
}

pub(crate) fn local_log_stamp() -> String {
    log_stamp_at(Timestamp::now(), TimeZone::system())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persisted_capture_timestamps_remain_unix_milliseconds() {
        let instant = Timestamp::from_millisecond(1_234_567_890_123).unwrap();
        assert_eq!(instant.as_millisecond(), 1_234_567_890_123);
    }

    #[test]
    fn filename_dates_are_utc_and_change_at_midnight() {
        let before = Timestamp::from_millisecond(-1).unwrap();
        let after = Timestamp::from_millisecond(0).unwrap();
        assert_eq!(utc_date_at(before), "1969-12-31");
        assert_eq!(utc_date_at(after), "1970-01-01");
    }

    #[test]
    fn diagnostic_timestamp_keeps_exactly_three_fractional_digits() {
        let instant = Timestamp::from_millisecond(7).unwrap();
        assert_eq!(
            log_stamp_at(instant, TimeZone::UTC),
            "1970-01-01 00:00:00.007"
        );
        let instant = Timestamp::from_millisecond(0).unwrap();
        assert_eq!(
            log_stamp_at(instant, TimeZone::UTC),
            "1970-01-01 00:00:00.000"
        );
    }

    #[test]
    fn diagnostic_timestamp_uses_the_supplied_local_timezone() {
        let instant = Timestamp::from_millisecond(0).unwrap();
        let zone = TimeZone::get("Europe/Zagreb").unwrap();
        assert_eq!(
            log_stamp_at(instant, zone),
            "1970-01-01 01:00:00.000"
        );
    }
}
