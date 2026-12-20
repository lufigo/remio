//! The Apple client's Rust in one static library (see Cargo.toml). The re-exports keep both crates' UniFFI
//! scaffolding (`#[no_mangle]` functions) in the archive.
pub use cal_core;
pub use yrs_bridge;
