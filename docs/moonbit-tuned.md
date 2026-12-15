# MoonBit follow-up benchmark

This report covers the first round of JPEG, script and ZIP improvements. The [updated benchmark](./moonbit-review.md) includes the compatibility fixes, Rust transfer control and multiple JS edits.

The December 16, 2026 comparison uses three release builds in the same run. Lower numbers are better in the timing and size tables. Percentages compare the optimized build with each baseline. The previous MoonBit column uses the saved distributions from the [first optimization pass](./moonbit-optimized.md), measured again alongside the new build. The Rust baseline is the original Wasm SDK and CLI at `b76c8d988579b587a43dbeb77dd9937a827672c4`.

The three target workloads all took less time than Rust Wasm in this run. JPEG optimization took **37.1% less time**, optimizing an archive with a single edited JS declaration took **15.4–17.6% less time**, and packing 500 repeated 4 KiB files in Node took **78.2% less time**. The Web and CLI npm packages grew by 3,966 and 3,998 bytes respectively from the previous MoonBit build.

The biggest gain depends on repeated content. With 500 distinct files, the new builder took 8.84 ms, 7.7% less than Rust and 2.3% more than previous MoonBit. Median main-thread CPU changed by a similar amount. The middle 50% of elapsed times for this control spanned 8.77–8.92 ms for the new build, 8.61–8.76 ms for the previous build and 9.54–9.62 ms for Rust.

## Application performance

Timings are median milliseconds per operation over 33 samples in rotating order. Warm measurements include three unrecorded warm-up rounds. Each first-pack sample uses a fresh Chrome page over uncompressed loopback HTTP with caching disabled. It includes SDK import and the first mixed pack. Network speed and caching can change startup results.

| Browser operation | Rust Wasm | Previous MoonBit | Current MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Import and first mixed pack | 33.0900 | 17.4900 | 17.5200 | 0.2% | -47.1% |
| Pack mixed, same script | 1.1740 | 0.1825 | 0.1785 | -2.2% | -84.8% |
| Pack mixed, changed script | 1.1340 | 0.3210 | 0.1755 | -45.3% | -84.5% |
| Check mixed | 0.9675 | 0.1600 | 0.1595 | -0.3% | -83.5% |
| Optimize mixed, same script | 0.2395 | 0.1960 | 0.1965 | 0.3% | -18.0% |
| Optimize mixed, edit at end | 0.2410 | 0.3290 | 0.2040 | -38.0% | -15.4% |
| Optimize mixed, edit at start | 0.2390 | 0.3250 | 0.1970 | -39.4% | -17.6% |
| Optimize mixed, edit in middle | 0.2385 | 0.3275 | 0.1965 | -40.0% | -17.6% |
| Pack mixed with MP4 | 4.4790 | 1.0910 | 1.0810 | -0.9% | -75.9% |
| Pack 10 × 1 KiB | 0.5270 | 0.1220 | 0.0790 | -35.2% | -85.0% |
| Pack 100 × 1 KiB | 5.0583 | 0.9833 | 0.5333 | -45.8% | -89.5% |
| Pack 500 × 4 KiB | 94.3200 | 11.5950 | 5.4900 | -52.7% | -94.2% |
| Check repeated Page schema | 0.0380 | 0.0110 | 0.0110 | 0.0% | -71.1% |
| Check changing Page schema | 0.0350 | 0.0120 | 0.0110 | -8.3% | -68.6% |
| Optimize PNG | 0.4417 | 0.4250 | 0.4183 | -1.6% | -5.3% |
| Optimize JPEG | 0.5833 | 0.8017 | 0.3667 | -54.3% | -37.1% |
| Optimize JPEG, rotating images | 0.6550 | 0.9487 | 0.4237 | -55.3% | -35.3% |

| Node CLI builder | Rust Wasm | Previous MoonBit | Current MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pack 10 × 1 KiB | 0.1206 | 0.1023 | 0.0597 | -41.6% | -50.5% |
| Pack 100 × 1 KiB | 0.9582 | 0.7561 | 0.3016 | -60.1% | -68.5% |
| Pack 500 × 4 KiB | 8.9240 | 8.0950 | 1.9433 | -76.0% | -78.2% |
| Pack 500 × 4 KiB, distinct | 9.5763 | 8.6427 | 8.8415 | 2.3% | -7.7% |

| Node CLI builder, main thread CPU | Rust Wasm | Previous MoonBit | Current MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pack 10 × 1 KiB | 0.1208 | 0.1025 | 0.0598 | -41.7% | -50.5% |
| Pack 100 × 1 KiB | 0.9587 | 0.7570 | 0.3023 | -60.1% | -68.5% |
| Pack 500 × 4 KiB | 8.9230 | 8.0910 | 1.9440 | -76.0% | -78.2% |
| Pack 500 × 4 KiB, distinct | 9.5730 | 8.6440 | 8.8430 | 2.3% | -7.6% |

The machine was under variable background load. The first two tables show elapsed time. The third uses Node’s `process.threadCpuUsage()` for the synchronous builder, excluding time waiting to be scheduled and CPU used on other threads. Small timing differences should be treated as inconclusive. All 33 samples per measurement are included.

The Node tests run the in-memory incremental builder with progress enabled and result extraction. They exclude command startup, filesystem work and terminal output. The Rust Web API used serde input conversion. The CLI already used bulk byte transfers. The browser gains therefore include a change in input transfer. See the [bulk transfer controls](./moonbit-linked.md).

The mixed fixture has two Pages, a Widget, a binary asset and 100 JavaScript exports. A separate variant adds an ordinary MP4 file without remuxing. The changed-script runs vary an exported integer on every operation. The original workload appends this declaration. Additional runs move it before the first function and between functions 50 and 51. All optimizers receive the same Rust-produced archives. The changing-schema run varies the minimum of an integer field each time. Repeated checks use the same small schema. The mixed check has no schema. Text inputs repeat an English sentence and include an additional app.json. The original files have identical contents. The distinct CLI control replaces the first six bytes of each file with a five-digit sequence number and a space. This isolates the effect of identical files at the same size and similar compressibility. The image tests use 128 × 128 pixels and optimization level 2. The rotating JPEG control cycles through 12 different images with shifted RGB values and common Huffman tables in every sample. Fixture creation and correctness checks are outside the timers.

## Distribution sizes

| Artifact in bytes | Rust Wasm | Previous MoonBit | Current MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Web npm tarball | 2,442,590 | 585,055 | 589,021 | 0.7% | -75.9% |
| Web unpacked | 6,468,579 | 1,710,173 | 1,721,094 | 0.6% | -73.4% |
| CLI npm tarball | 2,565,035 | 890,880 | 894,878 | 0.4% | -65.1% |
| CLI unpacked | 7,132,677 | 2,822,412 | 2,833,341 | 0.4% | -60.3% |
| Reader Wasm | 373,909 | 460,357 | 460,357 | 0.0% | 23.1% |
| Tooling Wasm | 5,926,677 | 124,575 | 132,942 | 6.7% | -97.8% |
| Web Wasm total | 6,300,586 | 584,932 | 593,299 | 1.4% | -90.6% |
| First mixed pack, JS and Wasm | 6,002,009 | 841,236 | 852,157 | 1.3% | -85.8% |
| First mixed pack, gzip estimate | 2,253,871 | 326,784 | 330,673 | 1.2% | -85.3% |

npm sizes come from packing clean distributions. All CLI variants use the same npm metadata and exclude external runtime dependencies. The first-pack estimate sums separate gzip streams for the JS and Wasm files actually requested. The tooling Wasm grew with the addition of coefficient processing and archive-local compression reuse. The reader Wasm stayed unchanged from the previous MoonBit build.

## Generated AIX sizes

| Archive in bytes | Rust Wasm | Previous MoonBit | Current MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mixed | 2,169 | 2,119 | 2,119 | 0.0% | -2.3% |
| Mixed with MP4 | 60,589 | 60,540 | 60,540 | 0.0% | -0.1% |
| 10 × 1 KiB | 2,362 | 2,344 | 2,344 | 0.0% | -0.8% |
| 100 × 1 KiB | 17,463 | 17,268 | 17,268 | 0.0% | -1.1% |
| 500 × 4 KiB | 91,868 | 90,401 | 90,401 | 0.0% | -1.6% |
| Optimized PNG | 1,828 | 1,794 | 1,794 | 0.0% | -1.9% |
| Optimized JPEG | 13,493 | 13,518 | 13,671 | 1.1% | 1.3% |
| 500 × 4 KiB, distinct | 114,742 | 113,046 | 113,046 | 0.0% | -1.5% |

The JPEG fixture’s RGB peak signal-to-noise ratio against the original pixels was 28.10 dB, 28.02 dB, 28.04 dB for Rust, previous MoonBit and current MoonBit respectively. Higher is better. This single example does not predict visual quality on other images.

An additional local compatibility check used cjpeg to encode synthetic RGB patterns at 7 × 7, 41 × 53, 128 × 128 and 301 × 205 pixels. Each size was tested at input qualities 75, 95 and 100, across three sampling layouts (4:4:4, 4:2:2 and 4:2:0), grayscale, progressive, optimized Huffman and restart-marker variants. All three AIX optimization levels were tested. All 252 outputs decoded with djpeg in strict mode, retained their dimensions and stayed within the original JPEG byte count. Compared with the previous MoonBit build, 77 outputs differed. Using the decoded input JPEG as the reference, the largest observed drop in RGB PSNR was 0.65 dB.

The CLI benchmark compares the complete text archives and reports with the previous MoonBit output. The Web benchmark reads archives with the original reader, checks manifest sizes and SHA-256, compares non-script payloads and executes all 100 JS exports. Separate tests cover signatures, ZIP64, PNG pixel equality, JPEG dimensions, malformed inputs and media sample parity. The changed-script checks execute the updated export at the start and end of each sequence. JPEG byte size alone does not establish equal visual quality.

## Implementation and trade-offs

- JPEG processing in MoonBit reads the quantized coefficients of baseline, single-scan YCbCr images and requantizes them directly. It preserves sampling and uses the existing quality targets of 90, 82 and 75. Unsupported layouts, including progressive images, fall back to the existing pixel codec. Four bounded Huffman tables can be reused across images. Output images are never allowed to grow.
- Acorn supplies the source ranges for simple top-level declarations. MoonBit finds the changed declaration, parses it independently, and reuses the surrounding printed code only when both sides are identical, the binding and export stay the same and the edited statement is self-contained. Imports, TypeScript changes, renames and changes across declarations require a full parse. Checks always parse the entire source. The cache is limited to 16 paths with at most 16,384 UTF-16 code units per path and source together. The incremental path supports up to 512 top-level statements.
- The MoonBit ZIP writer can reuse DEFLATE output and CRC32 for identical, non-stored payloads of 256 to 16,384 bytes within an archive of at least eight entries. It keeps 64 slots and checks all bytes on each candidate match. ZIP records, manifest paths and SHA-256 computations remain separate for each entry. The cache ends with the archive. Ink’s `aiui-aix` source and the previous reader Wasm are unchanged.

## Reproduction

The test host used Apple M6, macOS arm64, Chrome 159.0.8154.59, Node v26.13.1, rustc 1.100.0 (0ef1bc386 2026-11-09) and MoonBit v1.0.0-rc2+ca74ebe6d (2026-12-04). The raw samples are in `docs/benchmarks/moonbit-tuned.json` and `docs/benchmarks/moonbit-tuned-cli.json` in the repository.

Supply saved release distributions using the paths below. The previous MoonBit comparison is optional if the earlier build is unavailable. The scripts also recognize the saved baseline directories in this workspace. Rebuild after CLI tests to remove test-only bundles.

```bash
export AIX_RUST_WEB_DIST=/path/to/rust/crates/aix-web/dist
export AIX_RUST_CLI_DIST=/path/to/rust/packages/cli/dist
export AIX_PREVIOUS_WEB_DIST=/path/to/previous/crates/aix-web/dist
export AIX_PREVIOUS_CLI_DIST=/path/to/previous/packages/cli/dist
export AIX_TEST_BROWSER_CHANNEL=chrome
npm ci --prefix packages/web
npm ci --prefix packages/cli
npm run build --prefix packages/web
npm run build --prefix packages/cli
npm run bench:moonbit --prefix packages/web
npm run bench:moonbit --prefix packages/cli
```

The scripts write their artifacts under `target/moonbit-bench-tuned/`. Omit the browser channel variable to use the installed Playwright Chromium.
