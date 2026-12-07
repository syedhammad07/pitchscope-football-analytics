from dataclasses import dataclass, field
from datetime import datetime, timezone
import math
from typing import Any

import httpx

from app.providers.base import (
    PITCH_LENGTH_M,
    PITCH_WIDTH_M,
    ProviderError,
    ProviderMatchStat,
    ProviderShot,
)

STATSBOMB_RAW_BASE = "https://raw.githubusercontent.com/statsbomb/open-data/master/data"

# StatsBomb native pitch dimensions: 120 yards x 80 yards
SB_PITCH_X = 120.0
SB_PITCH_Y = 80.0

# Exact StatsBomb tactical position -> canonical 8-position taxonomy
STATSBOMB_POSITION_MAP: dict[str, str] = {
    "Goalkeeper": "GK",
    "Center Back": "CB",
    "Left Center Back": "CB",
    "Right Center Back": "CB",
    "Left Back": "FB",
    "Right Back": "FB",
    "Left Wing Back": "FB",
    "Right Wing Back": "FB",
    "Center Defensive Midfield": "CDM",
    "Left Defensive Midfield": "CDM",
    "Right Defensive Midfield": "CDM",
    "Center Midfield": "CM",
    "Left Center Midfield": "CM",
    "Right Center Midfield": "CM",
    "Center Attacking Midfield": "CAM",
    "Left Attacking Midfield": "CAM",
    "Right Attacking Midfield": "CAM",
    "Left Midfield": "W",
    "Right Midfield": "W",
    "Left Wing": "W",
    "Right Wing": "W",
    "Center Forward": "ST",
    "Left Center Forward": "ST",
    "Right Center Forward": "ST",
    "Secondary Striker": "ST",
}


def statsbomb_to_metric_coords(raw_x: float, raw_y: float) -> tuple[float, float]:
    """
    Convert StatsBomb coordinates (x in [0, 120], y in [0, 80], origin top-left,
    attacking left-to-right toward x=120) to canonical 105m x 68m coordinates.
    """
    norm_x = round((raw_x / SB_PITCH_X) * PITCH_LENGTH_M, 4)
    norm_y = round((raw_y / SB_PITCH_Y) * PITCH_WIDTH_M, 4)
    return norm_x, norm_y


def normalize_statsbomb_shot_outcome(raw_outcome: str) -> str:
    key = (raw_outcome or "").strip().lower()
    if key == "goal":
        return "Goal"
    if key in {"saved", "saved to post"}:
        return "Saved"
    if key in {"off t", "post", "wayward", "saved off target"}:
        return "Missed"
    if key == "blocked":
        return "Blocked"
    return "Other"


def _is_progressive(start_x: float, start_y: float, end_x: float, end_y: float) -> bool:
    """
    Standard football analytics definition of a progressive pass/carry:
    moves the ball at least 25% closer to the opponent's goal (120, 40) from the start point,
    or completes into the opponent penalty box (x >= 102, 18 <= y <= 62) from outside it,
    with minimum forward progression of 10 yards.
    """
    if end_x <= start_x:
        return False
    dist_start = math.hypot(SB_PITCH_X - start_x, 40.0 - start_y)
    dist_end = math.hypot(SB_PITCH_X - end_x, 40.0 - end_y)
    if dist_start <= 0:
        return False
    into_box = (
        (end_x >= 102.0 and 18.0 <= end_y <= 62.0)
        and not (start_x >= 102.0 and 18.0 <= start_y <= 62.0)
    )
    return into_box or ((dist_start - dist_end) >= max(10.0, 0.25 * dist_start))


def _parse_sb_timestamp(date_str: str | None, kick_off: str | None) -> datetime | None:
    if not date_str:
        return None
    combined = f"{date_str} {kick_off[:8]}" if kick_off else f"{date_str} 00:00:00"
    try:
        return datetime.strptime(combined, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except ValueError:
        try:
            return datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError:
            return None


def parse_season_start_year(season_name: str) -> int:
    head = (season_name or "").split("/")[0].strip()
    return int(head)


@dataclass
class StatsBombEventRecord:
    external_event_id: str
    external_player_id: str
    player_name: str
    external_match_id: str
    event_type: str  # Pass, Carry, Tackle, Interception, Clearance, Block, Ball Recovery, Dribble, Goalkeeper, Pressure
    outcome: str | None
    minute: int | None
    raw_x: float | None
    raw_y: float | None
    norm_x: float | None
    norm_y: float | None
    end_norm_x: float | None
    end_norm_y: float | None
    qualifiers: dict[str, Any] = field(default_factory=dict)


@dataclass
class StatsBombMatchBundle:
    competition_code: str
    competition_name: str
    country: str | None
    season_year: int
    season_label: str
    external_match_id: str
    match_date: datetime | None
    home_team: str
    away_team: str
    home_goals: int | None
    away_goals: int | None
    player_stats: list[tuple[str, str, ProviderMatchStat, dict[str, Any]]]  # (ext_pid, name, stat, pos_metrics)
    shots: list[tuple[str, str, ProviderShot]]  # (ext_pid, name, shot)
    events: list[StatsBombEventRecord]
    retrieved_at: datetime


class StatsBombOpenDataProvider:
    """
    Official free StatsBomb Open Data provider (GitHub raw JSON).
    Supplies verified event-stream coordinates across ALL 8 positions (GK, CB, FB, CDM, CM, CAM, W, ST).
    Mandatory attribution: StatsBomb Open Data (https://github.com/statsbomb/open-data).
    """

    source_name = "statsbomb_open_data"

    def __init__(self, timeout_sec: float = 30.0):
        self.timeout_sec = timeout_sec

    async def _fetch_json(self, rel_path: str) -> Any:
        url = f"{STATSBOMB_RAW_BASE}/{rel_path.lstrip('/')}"
        async with httpx.AsyncClient(follow_redirects=True, timeout=self.timeout_sec) as client:
            resp = await client.get(url)
        if resp.status_code != 200:
            raise ProviderError(
                f"StatsBomb Open Data returned HTTP {resp.status_code} for {rel_path}",
                status_code=resp.status_code,
                source=self.source_name,
            )
        return resp.json()

    async def list_competitions(self) -> list[dict[str, Any]]:
        data = await self._fetch_json("competitions.json")
        return [
            {
                "competition_id": c["competition_id"],
                "season_id": c["season_id"],
                "competition_name": c["competition_name"],
                "country_name": c.get("country_name"),
                "season_name": c["season_name"],
                "gender": c.get("competition_gender"),
                "competition_code": f"SB_{c['competition_id']}",
                "season_year": parse_season_start_year(c["season_name"]),
            }
            for c in data
        ]

    async def list_matches(self, competition_id: int, season_id: int) -> list[dict[str, Any]]:
        return await self._fetch_json(f"matches/{competition_id}/{season_id}.json")

    async def fetch_match_bundle(
        self, match_meta: dict[str, Any], *, competition_code: str
    ) -> StatsBombMatchBundle:
        match_id = str(match_meta["match_id"])
        retrieved_at = datetime.now(timezone.utc)

        raw_events = await self._fetch_json(f"events/{match_id}.json")
        raw_lineups = await self._fetch_json(f"lineups/{match_id}.json")

        comp_name = match_meta["competition"]["competition_name"]
        country = match_meta["competition"].get("country_name")
        season_name = match_meta["season"]["season_name"]
        season_year = parse_season_start_year(season_name)
        home_team = match_meta["home_team"]["home_team_name"]
        away_team = match_meta["away_team"]["away_team_name"]
        home_goals = match_meta.get("home_score")
        away_goals = match_meta.get("away_score")
        match_date = _parse_sb_timestamp(match_meta.get("match_date"), match_meta.get("kick_off"))

        # Determine match end minute from events (exclude penalty shootouts period == 5)
        regulation_events = [e for e in raw_events if (e.get("period") or 1) <= 4]
        max_minute = max((int(e.get("minute", 0)) for e in regulation_events), default=90)
        max_minute = max(90, min(max_minute + 1, 130))

        # Parse lineups to compute exact minutes & positions played per player
        player_info: dict[str, dict[str, Any]] = {}
        for team_entry in raw_lineups:
            t_name = team_entry["team_name"]
            venue = "Home" if t_name == home_team else "Away"
            opponent = away_team if venue == "Home" else home_team
            for p in team_entry.get("lineup", []):
                pid = str(p["player_id"])
                p_name = p.get("player_nickname") or p["player_name"]
                positions = p.get("positions", [])
                if not positions:
                    continue  # Unused substitute
                total_mins = 0
                pos_durations: dict[str, int] = {}
                for seg in positions:
                    start_m = _parse_clock_minute(seg.get("from"))
                    end_m = _parse_clock_minute(seg.get("to")) if seg.get("to") else max_minute
                    dur = max(0, end_m - start_m)
                    total_mins += dur
                    pos_name = seg.get("position") or "Unknown"
                    pos_durations[pos_name] = pos_durations.get(pos_name, 0) + dur
                total_mins = max(1, min(total_mins, 130))
                primary_raw_pos = max(pos_durations, key=pos_durations.get) if pos_durations else None
                player_info[pid] = {
                    "name": p_name,
                    "team": t_name,
                    "opponent": opponent,
                    "venue": venue,
                    "minutes": total_mins,
                    "raw_position": primary_raw_pos,
                    "canonical_position": STATSBOMB_POSITION_MAP.get(primary_raw_pos or "", None),
                }

        # Pre-index pass assists -> xA from shot key_pass_id
        pass_to_xg: dict[str, float] = {}
        pass_is_goal_assist: set[str] = set()
        for ev in regulation_events:
            if ev.get("type", {}).get("name") == "Shot":
                shot = ev.get("shot", {})
                kp_id = shot.get("key_pass_id")
                if kp_id:
                    pass_to_xg[kp_id] = float(shot.get("statsbomb_xg", 0.0))
                    if shot.get("outcome", {}).get("name") == "Goal":
                        pass_is_goal_assist.add(kp_id)

        # Accumulate rich all-position metrics per player
        agg: dict[str, dict[str, Any]] = {}
        for pid in player_info:
            agg[pid] = {
                "goals": 0,
                "npg": 0,
                "assists": 0,
                "shots": 0,
                "shots_on_target": 0,
                "key_passes": 0,
                "xg": 0.0,
                "npxg": 0.0,
                "xa": 0.0,
                # Passing & progression
                "passes_attempted": 0,
                "passes_completed": 0,
                "progressive_passes": 0,
                "passes_into_final_third": 0,
                "passes_into_box": 0,
                "crosses_attempted": 0,
                "crosses_completed": 0,
                "through_balls": 0,
                "long_balls_attempted": 0,
                "long_balls_completed": 0,
                "progressive_carries": 0,
                # Dribbling & attacking touches
                "dribbles_attempted": 0,
                "dribbles_completed": 0,
                "touches_in_box": 0,
                # Defending
                "tackles": 0,
                "tackles_won": 0,
                "interceptions": 0,
                "clearances": 0,
                "blocks": 0,
                "ball_recoveries": 0,
                "pressures": 0,
                "aerial_duels_won": 0,
                "aerial_duels_lost": 0,
                "errors": 0,
                # Goalkeeping (Note: StatsBomb Open Data supplies pre-shot xG, NOT true Post-Shot xG)
                "gk_saves": 0,
                "gk_goals_conceded": 0,
                "gk_shots_on_target_faced": 0,
                "gk_xg_faced_all_shots": 0.0,
                "gk_sweeper_actions": 0,
            }

        shots_out: list[tuple[str, str, ProviderShot]] = []
        events_out: list[StatsBombEventRecord] = []

        # Map team -> goalkeeper on pitch for shots-faced attribution
        team_gk: dict[str, str] = {
            info["team"]: pid
            for pid, info in player_info.items()
            if info["canonical_position"] == "GK"
        }

        for ev in regulation_events:
            ev_id = str(ev.get("id", ""))
            ev_type = ev.get("type", {}).get("name", "")
            player_obj = ev.get("player")
            if not player_obj:
                continue
            pid = str(player_obj["id"])
            if pid not in agg:
                continue
            p_meta = player_info[pid]
            m = agg[pid]
            minute = int(ev.get("minute", 0))
            period = int(ev.get("period", 1))
            loc = ev.get("location")
            raw_x = float(loc[0]) if isinstance(loc, list) and len(loc) >= 2 else None
            raw_y = float(loc[1]) if isinstance(loc, list) and len(loc) >= 2 else None
            norm_x, norm_y = (
                statsbomb_to_metric_coords(raw_x, raw_y)
                if raw_x is not None and raw_y is not None
                else (None, None)
            )

            # Touches inside opponent penalty box (x >= 102, 18 <= y <= 62)
            if raw_x is not None and raw_y is not None and raw_x >= 102.0 and 18.0 <= raw_y <= 62.0:
                if ev_type in {"Pass", "Shot", "Carry", "Dribble", "Ball Receipt*"}:
                    m["touches_in_box"] += 1

            if ev_type == "Shot":
                shot_obj = ev.get("shot", {})
                xg = float(shot_obj.get("statsbomb_xg", 0.0))
                raw_outcome = shot_obj.get("outcome", {}).get("name", "Unknown")
                outcome = normalize_statsbomb_shot_outcome(raw_outcome)
                shot_type = shot_obj.get("body_part", {}).get("name")
                situation = shot_obj.get("type", {}).get("name") or ev.get("play_pattern", {}).get("name")
                is_pen = (shot_obj.get("type", {}).get("name") or "").lower() == "penalty"

                m["shots"] += 1
                m["xg"] += xg
                if not is_pen:
                    m["npxg"] += xg
                if outcome == "Goal":
                    m["goals"] += 1
                    m["shots_on_target"] += 1
                    if not is_pen:
                        m["npg"] += 1
                elif outcome == "Saved":
                    m["shots_on_target"] += 1

                if raw_x is not None and raw_y is not None and norm_x is not None and norm_y is not None:
                    shots_out.append(
                        (
                            pid,
                            p_meta["name"],
                            ProviderShot(
                                external_shot_id=ev_id,
                                external_match_id=match_id,
                                season_year=season_year,
                                match_date=match_date,
                                home_team=home_team,
                                away_team=away_team,
                                venue=p_meta["venue"],
                                opponent=p_meta["opponent"],
                                minute=minute,
                                half="1st Half" if period == 1 else "2nd Half",
                                raw_x=round(raw_x / SB_PITCH_X, 6),
                                raw_y=round(raw_y / SB_PITCH_Y, 6),
                                norm_x=norm_x,
                                norm_y=norm_y,
                                xg=round(xg, 6),
                                raw_outcome=raw_outcome,
                                outcome=outcome,
                                shot_type=shot_type,
                                situation=situation,
                                assisted_by=None,
                                last_action=shot_obj.get("technique", {}).get("name"),
                                home_goals_at_match=home_goals,
                                away_goals_at_match=away_goals,
                                source=self.source_name,
                                retrieved_at=retrieved_at,
                            ),
                        )
                    )

                # Credit opposing goalkeeper with shots faced & pre-shot xG faced
                # (StatsBomb Open Data does NOT expose Post-Shot xG; we track full pre-shot xG faced honestly)
                opp_gk = team_gk.get(p_meta["opponent"])
                if opp_gk and opp_gk in agg:
                    agg[opp_gk]["gk_xg_faced_all_shots"] += xg
                    if outcome in {"Goal", "Saved"}:
                        agg[opp_gk]["gk_shots_on_target_faced"] += 1
                        if outcome == "Goal":
                            agg[opp_gk]["gk_goals_conceded"] += 1
                        elif outcome == "Saved":
                            agg[opp_gk]["gk_saves"] += 1

            elif ev_type == "Pass":
                pass_obj = ev.get("pass", {})
                # Exclude non-pass set-piece restarts like throw-ins? Keep standard passes
                m["passes_attempted"] += 1
                completed = pass_obj.get("outcome") is None
                if completed:
                    m["passes_completed"] += 1

                end_loc = pass_obj.get("end_location")
                end_x = float(end_loc[0]) if isinstance(end_loc, list) and len(end_loc) >= 2 else None
                end_y = float(end_loc[1]) if isinstance(end_loc, list) and len(end_loc) >= 2 else None
                end_nx, end_ny = (
                    statsbomb_to_metric_coords(end_x, end_y)
                    if end_x is not None and end_y is not None
                    else (None, None)
                )

                pass_len = float(pass_obj.get("length", 0.0))
                if pass_len >= 30.0:
                    m["long_balls_attempted"] += 1
                    if completed:
                        m["long_balls_completed"] += 1

                is_cross = bool(pass_obj.get("cross"))
                if is_cross:
                    m["crosses_attempted"] += 1
                    if completed:
                        m["crosses_completed"] += 1

                if pass_obj.get("technique", {}).get("name") == "Through Ball":
                    m["through_balls"] += 1

                if ev_id in pass_to_xg:
                    m["key_passes"] += 1
                    m["xa"] += pass_to_xg[ev_id]
                if ev_id in pass_is_goal_assist:
                    m["assists"] += 1

                is_prog = False
                if completed and raw_x is not None and raw_y is not None and end_x is not None and end_y is not None:
                    if _is_progressive(raw_x, raw_y, end_x, end_y):
                        m["progressive_passes"] += 1
                        is_prog = True
                    if raw_x < 80.0 and end_x >= 80.0:
                        m["passes_into_final_third"] += 1
                    if not (raw_x >= 102.0 and 18.0 <= raw_y <= 62.0) and (end_x >= 102.0 and 18.0 <= end_y <= 62.0):
                        m["passes_into_box"] += 1

                # Store key/progressive/cross passes in events table for midfield/winger spatial maps
                if is_prog or is_cross or ev_id in pass_to_xg:
                    rec_obj = pass_obj.get("recipient") or {}
                    rec_id = str(rec_obj["id"]) if rec_obj.get("id") is not None else None
                    rec_name = rec_obj.get("name")
                    events_out.append(
                        StatsBombEventRecord(
                            external_event_id=ev_id,
                            external_player_id=pid,
                            player_name=p_meta["name"],
                            external_match_id=match_id,
                            event_type="Pass",
                            outcome="Complete" if completed else "Incomplete",
                            minute=minute,
                            raw_x=raw_x,
                            raw_y=raw_y,
                            norm_x=norm_x,
                            norm_y=norm_y,
                            end_norm_x=end_nx,
                            end_norm_y=end_ny,
                            qualifiers={
                                "progressive": is_prog,
                                "cross": is_cross,
                                "key_pass": ev_id in pass_to_xg,
                                "assist": ev_id in pass_is_goal_assist,
                                "xa": round(pass_to_xg.get(ev_id, 0.0), 4),
                                "recipient_id": rec_id,
                                "recipient_name": rec_name,
                            },
                        )
                    )

            elif ev_type == "Carry":
                carry_obj = ev.get("carry", {})
                end_loc = carry_obj.get("end_location")
                if raw_x is not None and raw_y is not None and isinstance(end_loc, list) and len(end_loc) >= 2:
                    end_x, end_y = float(end_loc[0]), float(end_loc[1])
                    if _is_progressive(raw_x, raw_y, end_x, end_y):
                        m["progressive_carries"] += 1
                        end_nx, end_ny = statsbomb_to_metric_coords(end_x, end_y)
                        events_out.append(
                            StatsBombEventRecord(
                                external_event_id=ev_id,
                                external_player_id=pid,
                                player_name=p_meta["name"],
                                external_match_id=match_id,
                                event_type="ProgressiveCarry",
                                outcome="Complete",
                                minute=minute,
                                raw_x=raw_x,
                                raw_y=raw_y,
                                norm_x=norm_x,
                                norm_y=norm_y,
                                end_norm_x=end_nx,
                                end_norm_y=end_ny,
                            )
                        )

            elif ev_type == "Dribble":
                m["dribbles_attempted"] += 1
                d_out = ev.get("dribble", {}).get("outcome", {}).get("name")
                if d_out == "Complete":
                    m["dribbles_completed"] += 1
                events_out.append(
                    StatsBombEventRecord(
                        external_event_id=ev_id,
                        external_player_id=pid,
                        player_name=p_meta["name"],
                        external_match_id=match_id,
                        event_type="Dribble",
                        outcome=d_out,
                        minute=minute,
                        raw_x=raw_x,
                        raw_y=raw_y,
                        norm_x=norm_x,
                        norm_y=norm_y,
                        end_norm_x=None,
                        end_norm_y=None,
                    )
                )

            elif ev_type == "Duel":
                duel_obj = ev.get("duel", {})
                d_type = duel_obj.get("type", {}).get("name", "")
                d_out = duel_obj.get("outcome", {}).get("name", "")
                if d_type == "Tackle":
                    m["tackles"] += 1
                    won = d_out in {"Won", "Success", "Success In Play", "Success Out"}
                    if won:
                        m["tackles_won"] += 1
                    events_out.append(
                        StatsBombEventRecord(
                            external_event_id=ev_id,
                            external_player_id=pid,
                            player_name=p_meta["name"],
                            external_match_id=match_id,
                            event_type="Tackle",
                            outcome="Won" if won else "Lost",
                            minute=minute,
                            raw_x=raw_x,
                            raw_y=raw_y,
                            norm_x=norm_x,
                            norm_y=norm_y,
                            end_norm_x=None,
                            end_norm_y=None,
                        )
                    )
                elif d_type == "Aerial Lost":
                    m["aerial_duels_lost"] += 1

            elif ev_type == "Interception":
                m["interceptions"] += 1
                int_out = ev.get("interception", {}).get("outcome", {}).get("name")
                events_out.append(
                    StatsBombEventRecord(
                        external_event_id=ev_id,
                        external_player_id=pid,
                        player_name=p_meta["name"],
                        external_match_id=match_id,
                        event_type="Interception",
                        outcome=int_out,
                        minute=minute,
                        raw_x=raw_x,
                        raw_y=raw_y,
                        norm_x=norm_x,
                        norm_y=norm_y,
                        end_norm_x=None,
                        end_norm_y=None,
                    )
                )

            elif ev_type == "Clearance":
                m["clearances"] += 1
                if ev.get("clearance", {}).get("aerial_won"):
                    m["aerial_duels_won"] += 1

            elif ev_type == "Block":
                m["blocks"] += 1

            elif ev_type == "Ball Recovery":
                if not ev.get("ball_recovery", {}).get("recovery_failure"):
                    m["ball_recoveries"] += 1
                    events_out.append(
                        StatsBombEventRecord(
                            external_event_id=ev_id,
                            external_player_id=pid,
                            player_name=p_meta["name"],
                            external_match_id=match_id,
                            event_type="BallRecovery",
                            outcome="Complete",
                            minute=minute,
                            raw_x=raw_x,
                            raw_y=raw_y,
                            norm_x=norm_x,
                            norm_y=norm_y,
                            end_norm_x=None,
                            end_norm_y=None,
                        )
                    )

            elif ev_type == "Pressure":
                m["pressures"] += 1

            elif ev_type == "Error":
                m["errors"] += 1

            elif ev_type == "Goal Keeper":
                gk_obj = ev.get("goalkeeper", {})
                gk_type = gk_obj.get("type", {}).get("name")
                if raw_x is not None and raw_x > 18.0:
                    m["gk_sweeper_actions"] += 1
                events_out.append(
                    StatsBombEventRecord(
                        external_event_id=ev_id,
                        external_player_id=pid,
                        player_name=p_meta["name"],
                        external_match_id=match_id,
                        event_type="Goalkeeper",
                        outcome=gk_obj.get("outcome", {}).get("name"),
                        minute=minute,
                        raw_x=raw_x,
                        raw_y=raw_y,
                        norm_x=norm_x,
                        norm_y=norm_y,
                        end_norm_x=None,
                        end_norm_y=None,
                        qualifiers={"gk_type": gk_type},
                    )
                )

        # Build ProviderMatchStat rows with rich position_metrics JSON
        player_stats_out: list[tuple[str, str, ProviderMatchStat, dict[str, Any]]] = []
        for pid, p_meta in player_info.items():
            m = agg[pid]
            stat = ProviderMatchStat(
                external_match_id=match_id,
                season_year=season_year,
                match_date=match_date,
                home_team=home_team,
                away_team=away_team,
                home_goals=home_goals,
                away_goals=away_goals,
                team_name=p_meta["team"],
                opponent_name=p_meta["opponent"],
                venue=p_meta["venue"],
                position_played=p_meta["raw_position"],
                minutes=p_meta["minutes"],
                goals=m["goals"],
                assists=m["assists"],
                shots=m["shots"],
                key_passes=m["key_passes"],
                xg=round(m["xg"], 6),
                npxg=round(m["npxg"], 6),
                npg=m["npg"],
                xa=round(m["xa"], 6),
                xg_chain=None,
                xg_buildup=None,
                roster_id=None,
                source=self.source_name,
                retrieved_at=retrieved_at,
            )
            pos_metrics = {
                k: (round(v, 4) if isinstance(v, float) else v)
                for k, v in m.items()
                if k not in {"goals", "npg", "assists", "shots", "key_passes", "xg", "npxg", "xa"}
            }
            # Clean sheet for GK who played >= 60 mins and conceded 0 goals
            if p_meta["canonical_position"] == "GK":
                conceded = away_goals if p_meta["venue"] == "Home" else home_goals
                pos_metrics["clean_sheet"] = 1 if (conceded == 0 and p_meta["minutes"] >= 60) else 0
            player_stats_out.append((pid, p_meta["name"], stat, pos_metrics))

        return StatsBombMatchBundle(
            competition_code=competition_code,
            competition_name=comp_name,
            country=country,
            season_year=season_year,
            season_label=season_name,
            external_match_id=match_id,
            match_date=match_date,
            home_team=home_team,
            away_team=away_team,
            home_goals=home_goals,
            away_goals=away_goals,
            player_stats=player_stats_out,
            shots=shots_out,
            events=events_out,
            retrieved_at=retrieved_at,
        )


def _parse_clock_minute(clock: str | None) -> int:
    if not clock:
        return 0
    parts = clock.split(":")
    try:
        return int(parts[0])
    except ValueError:
        return 0
