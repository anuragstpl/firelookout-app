# Fire Lookout

A wildfire lookout game for Android and iOS. You sit in a lookout tower above the forest,
watching the ridges all the way round. When smoke rises, drag the view to find it, tap it to
take a bearing, and send the right crew: ground crews for small fires, a fast helicopter, or
a water bomber that can stop anything but needs time to reload. Fires grow while you
decide; one that gets too big spreads and burns forest. A summer season is thirty days,
each a little hotter and busier, with a daily report, a map of the day's fires and a
ranger's note.

Free, with ads from Google AdMob: a banner on menu screens only (never while you're in the
tower), an optional video for a spare helicopter the next day, and an occasional
full-screen ad between days (never in the first three, at most every third).

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and an
HTML/TypeScript interface drawn on canvas.

## Layout

| Path | What |
| --- | --- |
| `crates/firelookout-core` | Days of the season (fires, growth, wind), crews, scoring, the ranger's note, progress (with tests) |
| `src-tauri` | One `core` command into the Rust rules, and the progress file |
| `src/screens.ts` | Title, the panorama and dispatch, the daily report and map, the season report |
| `src/kit` | Shared game kit: ads (banner, rewarded, interstitial pacing), sound, screens, loop |
| `plugins/mobilekit` | Native side (Kotlin/Swift): AdMob, safe-area insets, system bars, rating prompt |
| `scripts/smoke` | Emulator smoke test and store screenshot run |

## Build

```sh
npm ci
cargo test --manifest-path crates/firelookout-core/Cargo.toml
npm run tauri android build -- --debug --apk --target aarch64
```

## Privacy

See [PRIVACY.md](PRIVACY.md). No account, no permissions; progress stays on the phone.
