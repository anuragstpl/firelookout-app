//! Fire Lookout core: the days of a fire season (when and where smoke rises, how fast each
//! fire grows, the wind), the crews you can send, scoring and the ranger's note.
//!
//! Commands ([`Game::dispatch`]):
//! - `state` – day, season totals, what tomorrow brings
//! - `start` – the [`Day`]: fires, crews, wind
//! - `finish {out, spread, lost_ha, fastest}` – scores the day and saves progress
//! - `spare_heli` – a rewarded ad: an extra helicopter tomorrow (once a day)
//! - `reset`

pub mod rng;

use rng::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const SEASON_DAYS: u32 = 30;
/// Hectares a fire burns if it is never put out.
pub const FIRE_HA: f64 = 10.0;

#[derive(Serialize, Clone, Debug)]
pub struct Fire {
    /// Seconds into the day when smoke first rises.
    pub at: f64,
    /// Degrees from north, 0..360.
    pub bearing: f64,
    pub dist: f64,
    /// Seconds for the fire to grow one size (sizes 1..5; at 5 it spreads).
    pub grow: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Crew {
    pub kind: String,
    pub name: String,
    pub note: String,
    /// The biggest fire it can put out; a bigger one is knocked down by this much.
    pub cap: u8,
    /// Seconds to get going, then seconds per km each way.
    pub setup: f64,
    pub per_km: f64,
    /// Seconds after it is back before it can go again.
    pub reload: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Day {
    pub day: u32,
    pub season: u32,
    pub day_in_season: u32,
    pub weather: String,
    pub wind_dir: f64,
    pub wind_kmh: u32,
    pub duration: f64,
    pub start_clock: u32,
    pub fires: Vec<Fire>,
    pub crews: Vec<Crew>,
    pub hints: bool,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct Save {
    pub version: u32,
    pub day: u32,
    pub fires: u32,
    pub out: u32,
    pub lost_ha: f64,
    pub fastest: Option<f64>,
    pub spare_heli: bool,
    pub spare_claimed_day: u32,
    pub best_streak: u32,
    pub streak: u32,
}

pub struct Game {
    pub save: Save,
    pub current: Option<Day>,
    dirty: bool,
}

const WEATHER: &[(&str, f64)] = &[("Cool morning", 1.15), ("Warm and still", 1.0), ("Hot and dry", 0.85), ("Gusty and dry", 0.75)];
const COMPASS: &[&str] = &["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

pub fn compass_word(b: f64) -> &'static str {
    COMPASS[(((b % 360.0 + 360.0) % 360.0 + 22.5) / 45.0) as usize % 8]
}

fn crew(kind: &str, name: &str) -> Crew {
    let (note, cap, setup, per_km, reload) = match kind {
        "ground" => ("Small fires, slow on the trails", 2, 3.0, 2.4, 2.0),
        "heli" => ("Fast, small water drop", 3, 2.0, 0.9, 8.0),
        _ => ("Big fires, long reload", 5, 3.0, 1.0, 16.0),
    };
    Crew { kind: kind.into(), name: name.into(), note: note.into(), cap, setup, per_km, reload }
}

pub fn make_day(day: u32, seed: u64, spare_heli: bool) -> Day {
    let mut r = Rng::new(seed);
    let season = (day - 1) / SEASON_DAYS + 1;
    let d = day.min(40) as f64 + (season as f64 - 1.0) * 4.0;
    let wi = if day < 3 { r.range(0, 1) } else { r.range(0, 3) } as usize;
    let (weather, factor) = WEATHER[wi];
    let duration = 95.0 + (d * 1.5).min(35.0);
    let n = (3.0 + d / 3.0).min(11.0) as usize;
    let mut fires: Vec<Fire> = vec![];
    let mut used: Vec<f64> = vec![];
    for k in 0..n {
        // spread through the day, a little bunched later on
        // from day 4 a fire sometimes starts right after the one before
        let at = if k > 0 && day >= 4 && r.chance(0.3) {
            fires.last().map(|f: &Fire| f.at).unwrap_or(4.0) + 3.0 + r.f() * 5.0
        } else {
            4.0 + (k as f64 + r.f() * 0.8) / n as f64 * (duration - 30.0)
        };
        // keep new smoke away from the last few bearings so two fires don't overlap
        let mut bearing = r.f() * 360.0;
        for _ in 0..8 {
            if used.iter().rev().take(3).all(|b| ((b - bearing + 540.0) % 360.0 - 180.0).abs() > 25.0) {
                break;
            }
            bearing = r.f() * 360.0;
        }
        used.push(bearing);
        let dist = 2.0 + r.f() * (4.0 + (d / 5.0).min(5.0));
        let grow = ((10.5 - d * 0.12).max(6.5) * factor * (0.85 + r.f() * 0.3)).max(5.8);
        fires.push(Fire { at, bearing: (bearing * 10.0).round() / 10.0, dist: (dist * 10.0).round() / 10.0, grow });
    }
    fires.sort_by(|a, b| a.at.partial_cmp(&b.at).unwrap());
    let mut crews = vec![crew("ground", "Ground crew 1"), crew("heli", "Helicopter")];
    if day >= 3 {
        crews.push(crew("air", "Water bomber"));
    }
    if day >= 6 {
        crews.insert(1, crew("ground", "Ground crew 2"));
    }
    if day >= 12 {
        crews.push(crew("heli", "Helicopter 2"));
    }
    if spare_heli {
        crews.push(crew("heli", "Spare helicopter"));
    }
    Day {
        day,
        season,
        day_in_season: (day - 1) % SEASON_DAYS + 1,
        weather: weather.into(),
        wind_dir: (r.range(0, 7) * 45) as f64,
        wind_kmh: (6 + r.range(0, 8) + (wi as i64) * 5) as u32,
        duration,
        start_clock: 13 * 60 + r.range(0, 4) as u32 * 15,
        fires,
        crews,
        hints: day <= 2,
    }
}

impl Game {
    pub fn load(json: Option<&str>) -> Game {
        let mut save: Save = json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        if save.day == 0 {
            save.day = 1;
        }
        save.version = 1;
        Game { save, current: None, dirty: false }
    }
    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.save).unwrap()
    }
    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }
    fn saved_pct(&self) -> f64 {
        let sv = &self.save;
        if sv.fires == 0 {
            100.0
        } else {
            (100.0 * (1.0 - sv.lost_ha / (sv.fires as f64 * FIRE_HA))).clamp(0.0, 100.0).round()
        }
    }
    fn state(&self) -> Value {
        let sv = &self.save;
        json!({
            "day": sv.day,
            "season": (sv.day - 1) / SEASON_DAYS + 1,
            "dayInSeason": (sv.day - 1) % SEASON_DAYS + 1,
            "seasonDays": SEASON_DAYS,
            "fires": sv.fires,
            "out": sv.out,
            "lostHa": (sv.lost_ha * 10.0).round() / 10.0,
            "saved": self.saved_pct(),
            "fastest": sv.fastest.map(|f| f.round()),
            "spareHeli": sv.spare_heli,
            "streak": sv.streak,
            "bestStreak": sv.best_streak,
        })
    }

    pub fn dispatch(&mut self, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "state" => Ok(self.state()),
            "start" => {
                let day = self.save.day;
                let d = make_day(day, 50_021 * day as u64 + 17, self.save.spare_heli);
                let v = serde_json::to_value(&d).unwrap();
                self.current = Some(d);
                Ok(v)
            }
            "finish" => {
                let d = self.current.take().ok_or("No day")?;
                let n = d.fires.len() as u32;
                let num = |k: &str| a.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0);
                let out = (num("out") as u32).min(n);
                let spread = (num("spread") as u32).min(n - out);
                let lost = num("lost_ha").min(n as f64 * FIRE_HA);
                let fastest = a.get("fastest").and_then(|v| v.as_f64()).filter(|f| *f >= 0.0);
                let day_saved = (100.0 * (1.0 - lost / (n as f64 * FIRE_HA))).clamp(0.0, 100.0).round();
                let passed = day_saved >= 60.0;
                let stars = if lost <= 0.5 { 3 } else if day_saved >= 85.0 { 2 } else if passed { 1 } else { 0 };
                let sv = &mut self.save;
                sv.fires += n;
                sv.out += out;
                sv.lost_ha += lost;
                if let Some(f) = fastest {
                    sv.fastest = Some(sv.fastest.map_or(f, |b| b.min(f)));
                }
                sv.spare_heli = false;
                if stars == 3 {
                    sv.streak += 1;
                    sv.best_streak = sv.best_streak.max(sv.streak);
                } else {
                    sv.streak = 0;
                }
                if passed {
                    sv.day += 1;
                }
                self.dirty = true;
                let next = make_day(self.save.day, 50_021 * self.save.day as u64 + 17, false);
                let wind_word = compass_word(next.wind_dir);
                let tomorrow = format!("Tomorrow: {} weather, wind from the {}.", next.weather.to_lowercase(), wind_word);
                let first = if out == n {
                    match fastest {
                        Some(f) if f < 8.0 => format!("Every fire out, and you spotted one in {} seconds. Sharp eyes.", f.round()),
                        _ => "Every fire out before it could spread.".to_string(),
                    }
                } else if spread == 0 {
                    format!("{out} of {n} fires out. The rest were small and burned out on their own.")
                } else if passed {
                    format!("{spread} got away from us, but the crews held the line.")
                } else {
                    "Too much forest lost today. The district office wants that day again.".to_string()
                };
                let note = match (passed, d.day + 1) {
                    (false, _) => first,
                    (true, 3) => format!("{first} A water bomber joins us tomorrow."),
                    (true, 6) => format!("{first} A second ground crew starts tomorrow."),
                    (true, 12) => format!("{first} A second helicopter arrives tomorrow."),
                    _ => format!("{first} {tomorrow}"),
                };
                Ok(json!({
                    "day": d.day, "dayInSeason": d.day_in_season, "season": d.season, "fires": n, "out": out, "spread": spread,
                    "lostHa": (lost * 10.0).round() / 10.0, "fastest": fastest.map(|f| f.round()), "daySaved": day_saved,
                    "seasonSaved": self.saved_pct(), "passed": passed, "stars": stars, "note": note,
                    "nextDay": self.save.day, "nextInSeason": (self.save.day - 1) % SEASON_DAYS + 1,
                    "seasonDone": passed && d.day_in_season == SEASON_DAYS,
                }))
            }
            "spare_heli" => {
                if self.save.spare_claimed_day == self.save.day {
                    return Err("Already booked for tomorrow".into());
                }
                self.save.spare_heli = true;
                self.save.spare_claimed_day = self.save.day;
                self.dirty = true;
                Ok(json!({ "spareHeli": true }))
            }
            "reset" => {
                self.save = Save { day: 1, version: 1, ..Default::default() };
                self.dirty = true;
                Ok(self.state())
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_are_fixed_and_get_harder() {
        let a = make_day(1, 9, false);
        assert_eq!(serde_json::to_string(&a).unwrap(), serde_json::to_string(&make_day(1, 9, false)).unwrap());
        let b = make_day(20, 9, false);
        assert!(b.fires.len() > a.fires.len());
        assert!(b.crews.len() > a.crews.len());
        for d in [&a, &b] {
            assert!(d.fires.windows(2).all(|w| w[0].at <= w[1].at));
            for f in &d.fires {
                assert!((0.0..360.0).contains(&f.bearing) && f.dist >= 2.0 && f.grow >= 5.0 && f.at < d.duration - 20.0);
            }
        }
        assert_eq!(a.crews.iter().filter(|c| c.kind == "air").count(), 0);
        assert!(make_day(3, 1, false).crews.iter().any(|c| c.kind == "air"));
        assert!(make_day(3, 1, true).crews.iter().any(|c| c.name == "Spare helicopter"));
    }

    #[test]
    fn compass() {
        assert_eq!(compass_word(0.0), "north");
        assert_eq!(compass_word(350.0), "north");
        assert_eq!(compass_word(326.0), "north-west");
        assert_eq!(compass_word(181.0), "south");
    }

    #[test]
    fn a_good_day_moves_on_a_bad_one_repeats() {
        let mut g = Game::load(None);
        let d = g.dispatch("start", &json!({})).unwrap();
        let n = d["fires"].as_array().unwrap().len();
        let r = g.dispatch("finish", &json!({"out": n, "spread": 0, "lost_ha": 0, "fastest": 5})).unwrap();
        assert_eq!(r["stars"], 3);
        assert_eq!(g.save.day, 2);
        assert_eq!(g.save.fastest, Some(5.0));
        let d = g.dispatch("start", &json!({})).unwrap();
        let n = d["fires"].as_array().unwrap().len();
        let r = g.dispatch("finish", &json!({"out": 0, "spread": n, "lost_ha": n as f64 * 10.0})).unwrap();
        assert_eq!(r["passed"], false);
        assert_eq!(g.save.day, 2);
        assert!(g.dispatch("finish", &json!({})).is_err());
    }

    #[test]
    fn spare_helicopter_once() {
        let mut g = Game::load(None);
        g.dispatch("spare_heli", &json!({})).unwrap();
        assert!(g.dispatch("spare_heli", &json!({})).is_err());
        let d = g.dispatch("start", &json!({})).unwrap();
        assert!(d["crews"].as_array().unwrap().iter().any(|c| c["name"] == "Spare helicopter"));
        g.dispatch("finish", &json!({"out": 9})).unwrap();
        assert!(!g.save.spare_heli);
        let h = Game::load(Some(&g.to_json()));
        assert_eq!(h.save.day, 2);
    }
}
