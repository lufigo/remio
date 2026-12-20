//! Shared calendar core for remio (D-098): time zones, recurrence and, later, iCalendar.
//! The native clients use it through UniFFI, the web and the Node server through WASM (`wasm` feature).
//! Every rule about times lives here once; the tests in `tests/` are the shared vectors.

pub mod api;
pub mod describe;
pub mod holidays;
pub mod ical;
pub mod recur;
pub(crate) mod rule;
pub mod time;

#[cfg(feature = "wasm")]
mod wasm;
#[cfg(feature = "uniffi")]
mod ffi;
#[cfg(feature = "uniffi")]
uniffi::setup_scaffolding!("cal_core");

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum Error {
    #[error("invalid time: {0}")]
    InvalidTime(String),
    #[error("unknown time zone: {0}")]
    UnknownZone(String),
    #[error("invalid recurrence rule: {0}")]
    InvalidRule(String),
    #[error("invalid event: {0}")]
    InvalidEvent(String),
    #[error("invalid input: {0}")]
    InvalidInput(String),
}

impl Error {
    /// Stable code for API errors.
    pub fn code(&self) -> &'static str {
        match self {
            Error::InvalidTime(_) => "invalid_time",
            Error::UnknownZone(_) => "unknown_zone",
            Error::InvalidRule(_) => "invalid_rule",
            Error::InvalidEvent(_) => "invalid_event",
            Error::InvalidInput(_) => "invalid_input",
        }
    }
}
