#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p coverage/rust
toolchain=nightly-2026-01-15
export CARGO_TARGET_DIR="$PWD/target/coverage-native"
cargo +"$toolchain" llvm-cov clean --workspace
cargo +"$toolchain" llvm-cov -p aiui-aix --locked --no-report
cargo +"$toolchain" llvm-cov report --lcov --output-path coverage/rust/lcov.info
cargo +"$toolchain" llvm-cov report --html --output-dir coverage/rust
cargo +"$toolchain" llvm-cov report --json --summary-only --output-path coverage/rust/coverage-summary.json --fail-under-lines 98
