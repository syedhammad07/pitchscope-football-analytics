import asyncio
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.cache import is_cache_fresh, record_fetch_log
from app.models.entities import (
    Competition,
    Event,
    MarketValue,
    Match,
    Player,
    PlayerExternalId,
    PlayerMatchStat,
    PlayerSeasonMetric,
    PlayerSeasonSummary,
    Season,
    Shot,
    Team,
    Transfer,
)
from app.providers.base import (
    ProviderError,
    ProviderLeaguePlayer,
    ProviderMatchStat,
    ProviderPlayerBundle,
    ProviderShot,
    normalize_name,
    normalize_position,
)
from app.providers.statsbomb import (
    STATSBOMB_POSITION_MAP,
    StatsBombMatchBundle,
    StatsBombOpenDataProvider,
)
from app.providers.transfermarkt import TransfermarktProvider
from app.providers.understat import SUPPORTED_UNDERSTAT_LEAGUES, UnderstatProvider
from app.validation.validator import compute_per90, compute_xg_per_shot, validate_player_season_data


def format_season_label(start_year: int) -> str:
    return f"{start_year}/{str(start_year + 1)[-2:]}"


def _is_historical_season(start_year: int) -> bool:
    now = datetime.now(timezone.utc)
    # Football seasons starting in August run through May of start_year + 1
    current_season_start = now.year if now.month >= 7 else now.year - 1
    return start_year < current_season_start


class IngestionService:
    """
    Coordinates provider fetches, caching freshness checks, idempotent database upserts,
    and automated validation. Preserves historical seasons and full data provenance.
    """

    def __init__(
        self,
        db: Session,
        understat: UnderstatProvider | None = None,
        statsbomb: StatsBombOpenDataProvider | None = None,
        transfermarkt: TransfermarktProvider | None = None,
    ):
        self.db = db
        self.understat = understat or UnderstatProvider()
        self.statsbomb = statsbomb or StatsBombOpenDataProvider()
        self.transfermarkt = transfermarkt or TransfermarktProvider()

    # --- Entity lookup / upsert helpers ---

    def _get_or_create_competition(
        self, code: str, *, name: str | None = None, country: str | None = None, tier: int | None = None
    ) -> Competition:
        comp = self.db.execute(select(Competition).where(Competition.code == code)).scalar_one_or_none()
        if comp:
            return comp
        meta = SUPPORTED_UNDERSTAT_LEAGUES.get(
            code, {"name": name or code, "country": country, "tier": tier}
        )
        comp = Competition(
            code=code,
            name=name or meta["name"],
            country=country if country is not None else meta.get("country"),
            tier=tier if tier is not None else meta.get("tier"),
        )
        self.db.add(comp)
        self.db.flush()
        return comp

    def _get_or_create_season(
        self,
        competition_code: str,
        start_year: int,
        *,
        competition_name: str | None = None,
        country: str | None = None,
        label: str | None = None,
    ) -> Season:
        comp = self._get_or_create_competition(
            competition_code, name=competition_name, country=country
        )
        season = self.db.execute(
            select(Season).where(Season.competition_id == comp.id, Season.start_year == start_year)
        ).scalar_one_or_none()
        if season:
            return season
        season = Season(
            competition_id=comp.id,
            label=label or format_season_label(start_year),
            start_year=start_year,
        )
        self.db.add(season)
        self.db.flush()
        return season

    def _get_or_create_team(self, team_name: str, country: str | None = None) -> Team | None:
        cleaned = (team_name or "").strip()
        if not cleaned:
            return None
        # Understat sometimes joins multiple clubs in a season with commas ("Chelsea,Arsenal")
        primary_name = cleaned.split(",")[0].strip()
        norm = normalize_name(primary_name)
        if not norm:
            return None
        team = self.db.execute(select(Team).where(Team.normalized_name == norm)).scalar_one_or_none()
        if team:
            return team
        team = Team(name=primary_name, normalized_name=norm, country=country, external_ids={})
        self.db.add(team)
        self.db.flush()
        return team

    def _get_or_create_player_by_external_id(
        self,
        *,
        source: str,
        external_id: str,
        full_name: str | None,
        raw_position: str | None = None,
        team: Team | None = None,
    ) -> Player:
        mapping = self.db.execute(
            select(PlayerExternalId).where(
                PlayerExternalId.source == source,
                PlayerExternalId.external_id == external_id,
            )
        ).scalar_one_or_none()

        primary_pos, secondary_pos = normalize_position(raw_position)

        if mapping:
            player = self.db.get(Player, mapping.player_id)
            assert player is not None
            if full_name and (not player.full_name or player.full_name.startswith("Player #")):
                player.full_name = full_name
                player.normalized_name = normalize_name(full_name)
            if primary_pos and not player.primary_position:
                player.primary_position = primary_pos
            if raw_position and not player.raw_position:
                player.raw_position = raw_position
            if secondary_pos:
                existing = set(player.secondary_positions or [])
                existing.update(p for p in secondary_pos if p != player.primary_position)
                player.secondary_positions = sorted(existing)
            if team is not None:
                player.current_team_id = team.id
            return player

        display_name = full_name or f"Player #{external_id}"
        player = Player(
            full_name=display_name,
            normalized_name=normalize_name(display_name),
            primary_position=primary_pos,
            raw_position=raw_position,
            secondary_positions=secondary_pos,
            current_team_id=team.id if team else None,
        )
        self.db.add(player)
        self.db.flush()

        ext = PlayerExternalId(
            player_id=player.id,
            source=source,
            external_id=external_id,
            match_confidence=1.0,
            verified=True,
        )
        self.db.add(ext)
        self.db.flush()
        return player

    # --- Sync League Players ---

    async def sync_understat_league(
        self, league_code: str, season_year: int, *, force: bool = False
    ) -> dict[str, Any]:
        entity_key = f"{league_code}:{season_year}"
        fresh, latest = is_cache_fresh(
            self.db,
            source="understat",
            entity_type="league_players",
            entity_key=entity_key,
            force=force,
        )
        if fresh and latest is not None:
            return {
                "cached": True,
                "source": "understat",
                "league": league_code,
                "season_year": season_year,
                "records_ingested": latest.records_ingested,
                "last_updated": latest.fetched_at.isoformat(),
            }

        try:
            rows, http_status = await self.understat.fetch_league_players(league_code, season_year)
        except ProviderError as exc:
            record_fetch_log(
                self.db,
                source="understat",
                entity_type="league_players",
                entity_key=entity_key,
                status="failed",
                http_status=exc.status_code,
                error_message=str(exc),
            )
            self.db.commit()
            raise

        count = self._persist_league_players(league_code, season_year, rows)
        log = record_fetch_log(
            self.db,
            source="understat",
            entity_type="league_players",
            entity_key=entity_key,
            status="success",
            http_status=http_status,
            records_ingested=count,
            validation_passed=True,
            validation_summary={"players_synced": count},
            is_historical=_is_historical_season(season_year),
        )
        self.db.commit()
        return {
            "cached": False,
            "source": "understat",
            "league": league_code,
            "season_year": season_year,
            "records_ingested": count,
            "last_updated": log.fetched_at.isoformat(),
        }

    def _persist_league_players(
        self, league_code: str, season_year: int, rows: list[ProviderLeaguePlayer]
    ) -> int:
        season = self._get_or_create_season(league_code, season_year)
        country = SUPPORTED_UNDERSTAT_LEAGUES.get(league_code, {}).get("country")
        count = 0

        for row in rows:
            team = self._get_or_create_team(row.team_name, country=country)
            player = self._get_or_create_player_by_external_id(
                source=row.source,
                external_id=row.external_player_id,
                full_name=row.player_name,
                raw_position=row.raw_position,
                team=team if not _is_historical_season(season_year) else None,
            )
            primary_pos, _ = normalize_position(row.raw_position)
            self._upsert_season_summary(
                player=player,
                season=season,
                team=team,
                team_name=row.team_name,
                raw_position=row.raw_position,
                canonical_position=primary_pos,
                matches=row.matches,
                minutes=row.minutes,
                goals=row.goals,
                assists=row.assists,
                shots=row.shots,
                key_passes=row.key_passes,
                xg=row.xg,
                npxg=row.npxg,
                npg=row.npg,
                xa=row.xa,
                xg_chain=row.xg_chain,
                xg_buildup=row.xg_buildup,
                yellow_cards=row.yellow_cards,
                red_cards=row.red_cards,
                source=row.source,
                retrieved_at=row.retrieved_at,
            )
            count += 1
        return count

    def _upsert_season_summary(
        self,
        *,
        player: Player,
        season: Season,
        team: Team | None,
        team_name: str | None,
        raw_position: str | None,
        canonical_position: str | None,
        matches: int | None,
        minutes: int | None,
        goals: int | None,
        assists: int | None,
        shots: int | None,
        key_passes: int | None,
        xg: float | None,
        npxg: float | None,
        npg: int | None,
        xa: float | None,
        xg_chain: float | None,
        xg_buildup: float | None,
        yellow_cards: int | None,
        red_cards: int | None,
        source: str,
        retrieved_at: datetime,
    ) -> PlayerSeasonSummary:
        team_id = team.id if team else None
        existing = self.db.execute(
            select(PlayerSeasonSummary).where(
                PlayerSeasonSummary.player_id == player.id,
                PlayerSeasonSummary.season_id == season.id,
                PlayerSeasonSummary.team_id == team_id,
                PlayerSeasonSummary.source == source,
            )
        ).scalar_one_or_none()

        if existing is None:
            existing = PlayerSeasonSummary(
                player_id=player.id,
                season_id=season.id,
                team_id=team_id,
                source=source,
            )
            self.db.add(existing)

        existing.team_name = team_name
        existing.raw_position = raw_position
        existing.canonical_position = canonical_position
        existing.matches = matches
        existing.minutes = minutes
        existing.goals = goals
        existing.assists = assists
        existing.shots = shots
        existing.key_passes = key_passes
        existing.xg = xg
        existing.npxg = npxg
        existing.npg = npg
        existing.xa = xa
        existing.xg_chain = xg_chain
        existing.xg_buildup = xg_buildup
        existing.yellow_cards = yellow_cards
        existing.red_cards = red_cards
        existing.retrieved_at = retrieved_at

        # Also upsert standardized provenanced metric rows for cross-provider analytics
        self._upsert_provenanced_metrics(
            player_id=player.id,
            season_id=season.id,
            team_id=team_id,
            source=source,
            retrieved_at=retrieved_at,
            metrics=[
                ("goals", goals, "count", "Total league goals scored"),
                ("assists", assists, "count", "Total league assists"),
                ("shots", shots, "count", "Total shots attempted"),
                ("xg", xg, "expected_goals", "Understat Expected Goals (xG) model"),
                ("npxg", npxg, "expected_goals", "Understat Non-Penalty Expected Goals (npxG)"),
                ("xa", xa, "expected_assists", "Understat Expected Assists (xA)"),
                ("key_passes", key_passes, "count", "Passes leading directly to a shot"),
                ("xg_chain", xg_chain, "expected_goals", "Total xG of every possession the player was involved in"),
                ("xg_buildup", xg_buildup, "expected_goals", "Total xG of possessions excluding shots and key passes"),
                ("xg_per_shot", compute_xg_per_shot(xg, shots), "xG/shot", "Average expected goal value per shot"),
                ("goals_minus_xg", round(goals - xg, 4) if goals is not None and xg is not None else None, "goals", "Goals minus Expected Goals (finishing over/underperformance)"),
                ("goals_per_90", compute_per90(goals, minutes), "per_90", "Goals scored per 90 minutes played"),
                ("xg_per_90", compute_per90(xg, minutes), "per_90", "Expected goals per 90 minutes played"),
                ("xa_per_90", compute_per90(xa, minutes), "per_90", "Expected assists per 90 minutes played"),
            ],
        )
        return existing

    def _upsert_provenanced_metrics(
        self,
        *,
        player_id: int,
        season_id: int,
        team_id: int | None,
        source: str,
        retrieved_at: datetime,
        metrics: list[tuple[str, float | int | None, str, str]],
    ) -> None:
        existing_rows = {
            row.metric_key: row
            for row in self.db.execute(
                select(PlayerSeasonMetric).where(
                    PlayerSeasonMetric.player_id == player_id,
                    PlayerSeasonMetric.season_id == season_id,
                    PlayerSeasonMetric.source == source,
                )
            ).scalars()
        }
        for key, val, unit, definition in metrics:
            row = existing_rows.get(key)
            if row is None:
                row = PlayerSeasonMetric(
                    player_id=player_id,
                    season_id=season_id,
                    team_id=team_id,
                    metric_key=key,
                    source=source,
                )
                self.db.add(row)
            row.team_id = team_id
            row.metric_value = float(val) if val is not None else None
            row.unit = unit
            row.definition = definition
            row.retrieved_at = retrieved_at

    # --- Sync Full Player History, Matches & Shot Coordinates ---

    async def sync_understat_player(
        self,
        *,
        player_id: int | None = None,
        external_player_id: str | None = None,
        force: bool = False,
    ) -> dict[str, Any]:
        if external_player_id is None:
            if player_id is None:
                raise ValueError("Either player_id or external_player_id must be provided.")
            mapping = self.db.execute(
                select(PlayerExternalId).where(
                    PlayerExternalId.player_id == player_id,
                    PlayerExternalId.source == "understat",
                )
            ).scalar_one_or_none()
            if mapping is None:
                raise ProviderError(
                    f"Player {player_id} does not have a mapped Understat ID.",
                    source="understat",
                )
            external_player_id = mapping.external_id

        entity_key = f"player:{external_player_id}"
        fresh, latest = is_cache_fresh(
            self.db,
            source="understat",
            entity_type="player_full",
            entity_key=entity_key,
            force=force,
        )
        if fresh and latest is not None:
            player_row = self.db.execute(
                select(Player)
                .join(PlayerExternalId)
                .where(
                    PlayerExternalId.source == "understat",
                    PlayerExternalId.external_id == external_player_id,
                )
            ).scalar_one_or_none()
            return {
                "cached": True,
                "source": "understat",
                "player_id": player_row.id if player_row else player_id,
                "external_player_id": external_player_id,
                "records_ingested": latest.records_ingested,
                "validation_passed": latest.validation_passed,
                "validation_summary": latest.validation_summary,
                "last_updated": latest.fetched_at.isoformat(),
            }

        try:
            bundle = await self.understat.fetch_player_bundle(external_player_id)
        except ProviderError as exc:
            record_fetch_log(
                self.db,
                source="understat",
                entity_type="player_full",
                entity_key=entity_key,
                status="failed",
                http_status=exc.status_code,
                error_message=str(exc),
            )
            self.db.commit()
            raise

        player, total_records, validation_by_season, all_passed = self._persist_player_bundle(bundle)
        log = record_fetch_log(
            self.db,
            source="understat",
            entity_type="player_full",
            entity_key=entity_key,
            status="success",
            http_status=bundle.http_status,
            records_ingested=total_records,
            validation_passed=all_passed,
            validation_summary=validation_by_season,
        )
        self.db.commit()
        return {
            "cached": False,
            "source": "understat",
            "player_id": player.id,
            "player_name": player.full_name,
            "external_player_id": external_player_id,
            "records_ingested": total_records,
            "validation_passed": all_passed,
            "validation_summary": validation_by_season,
            "last_updated": log.fetched_at.isoformat(),
        }

    def _persist_player_bundle(
        self, bundle: ProviderPlayerBundle
    ) -> tuple[Player, int, dict[str, Any], bool]:
        # Determine most recent position & club from season history (sorted descending by year)
        sorted_seasons = sorted(bundle.seasons, key=lambda s: s.season_year, reverse=True)
        latest_season = sorted_seasons[0] if sorted_seasons else None
        latest_team = self._get_or_create_team(latest_season.team_name) if latest_season else None

        # Infer primary position from most-played position across match logs if season group omits it
        inferred_raw_pos = latest_season.raw_position if latest_season else None
        if not inferred_raw_pos and bundle.matches:
            pos_minutes: dict[str, int] = {}
            for m in bundle.matches:
                if m.position_played and m.position_played.lower() != "sub":
                    pos_minutes[m.position_played] = pos_minutes.get(m.position_played, 0) + (m.minutes or 0)
            if pos_minutes:
                inferred_raw_pos = max(pos_minutes, key=pos_minutes.get)

        player = self._get_or_create_player_by_external_id(
            source=bundle.source,
            external_id=bundle.external_player_id,
            full_name=bundle.player_name,
            raw_position=inferred_raw_pos,
            team=latest_team,
        )

        # Refine primary/secondary positions using match-level tactical codes (more specific than league 'F'/'M'/'D')
        if bundle.matches:
            canon_minutes: dict[str, int] = {}
            for m in bundle.matches:
                cpos, _ = normalize_position(m.position_played)
                if cpos:
                    canon_minutes[cpos] = canon_minutes.get(cpos, 0) + (m.minutes or 0)
            if canon_minutes:
                ranked = [k for k, _ in sorted(canon_minutes.items(), key=lambda kv: kv[1], reverse=True)]
                player.primary_position = ranked[0]
                player.secondary_positions = ranked[1:4]

        # Map season_year -> existing Season row for this player (if synced via league) else UNDERSTAT_HISTORY
        season_by_year: dict[int, Season] = {}
        existing_summaries = self.db.execute(
            select(PlayerSeasonSummary, Season)
            .join(Season, PlayerSeasonSummary.season_id == Season.id)
            .where(
                PlayerSeasonSummary.player_id == player.id,
                PlayerSeasonSummary.source == bundle.source,
            )
        ).all()
        for _pss, s_row in existing_summaries:
            season_by_year[s_row.start_year] = s_row

        for s_hist in bundle.seasons:
            season_row = season_by_year.get(s_hist.season_year)
            if season_row is None:
                season_row = self._get_or_create_season("UNDERSTAT", s_hist.season_year)
                season_by_year[s_hist.season_year] = season_row
            team = self._get_or_create_team(s_hist.team_name)
            cpos, _ = normalize_position(s_hist.raw_position)
            self._upsert_season_summary(
                player=player,
                season=season_row,
                team=team,
                team_name=s_hist.team_name,
                raw_position=s_hist.raw_position,
                canonical_position=cpos or player.primary_position,
                matches=s_hist.matches,
                minutes=s_hist.minutes,
                goals=s_hist.goals,
                assists=s_hist.assists,
                shots=s_hist.shots,
                key_passes=s_hist.key_passes,
                xg=s_hist.xg,
                npxg=s_hist.npxg,
                npg=s_hist.npg,
                xa=s_hist.xa,
                xg_chain=s_hist.xg_chain,
                xg_buildup=s_hist.xg_buildup,
                yellow_cards=s_hist.yellow_cards,
                red_cards=s_hist.red_cards,
                source=s_hist.source,
                retrieved_at=s_hist.retrieved_at,
            )

        # Upsert matches and player_match_stats
        match_id_map: dict[str, Match] = {}
        for m in bundle.matches:
            season_row = season_by_year.get(m.season_year)
            if season_row is None:
                season_row = self._get_or_create_season("UNDERSTAT", m.season_year)
                season_by_year[m.season_year] = season_row

            match_row = self.db.execute(
                select(Match).where(
                    Match.source == m.source,
                    Match.external_match_id == m.external_match_id,
                )
            ).scalar_one_or_none()

            home_team = self._get_or_create_team(m.home_team)
            away_team = self._get_or_create_team(m.away_team)

            if match_row is None:
                match_row = Match(
                    source=m.source,
                    external_match_id=m.external_match_id,
                )
                self.db.add(match_row)

            match_row.season_id = season_row.id
            match_row.match_date = m.match_date
            match_row.home_team_id = home_team.id if home_team else None
            match_row.away_team_id = away_team.id if away_team else None
            match_row.home_team_name = m.home_team
            match_row.away_team_name = m.away_team
            match_row.home_goals = m.home_goals
            match_row.away_goals = m.away_goals
            match_row.retrieved_at = m.retrieved_at
            self.db.flush()
            match_id_map[m.external_match_id] = match_row

            pms = self.db.execute(
                select(PlayerMatchStat).where(
                    PlayerMatchStat.player_id == player.id,
                    PlayerMatchStat.match_id == match_row.id,
                    PlayerMatchStat.source == m.source,
                )
            ).scalar_one_or_none()
            if pms is None:
                pms = PlayerMatchStat(
                    player_id=player.id,
                    match_id=match_row.id,
                    source=m.source,
                )
                self.db.add(pms)

            player_team = self._get_or_create_team(m.team_name) if m.team_name else None
            cpos, _ = normalize_position(m.position_played)

            pms.season_id = season_row.id
            pms.team_id = player_team.id if player_team else None
            pms.team_name = m.team_name
            pms.opponent_name = m.opponent_name
            pms.venue = m.venue
            pms.match_date = m.match_date
            pms.position_played = m.position_played
            pms.canonical_position = cpos
            pms.minutes = m.minutes
            pms.goals = m.goals
            pms.assists = m.assists
            pms.shots = m.shots
            pms.key_passes = m.key_passes
            pms.xg = m.xg
            pms.npxg = m.npxg
            pms.npg = m.npg
            pms.xa = m.xa
            pms.xg_chain = m.xg_chain
            pms.xg_buildup = m.xg_buildup
            pms.roster_id = m.roster_id
            pms.retrieved_at = m.retrieved_at

        # Upsert shots (strictly deduplicated by source + external_shot_id)
        for s in bundle.shots:
            season_row = season_by_year.get(s.season_year)
            match_row = match_id_map.get(s.external_match_id)
            shot_row = self.db.execute(
                select(Shot).where(
                    Shot.source == s.source,
                    Shot.external_shot_id == s.external_shot_id,
                )
            ).scalar_one_or_none()
            if shot_row is None:
                shot_row = Shot(
                    source=s.source,
                    external_shot_id=s.external_shot_id,
                )
                self.db.add(shot_row)

            shot_row.player_id = player.id
            shot_row.match_id = match_row.id if match_row else None
            shot_row.season_id = season_row.id if season_row else None
            shot_row.season_year = s.season_year
            shot_row.external_match_id = s.external_match_id
            shot_row.match_date = s.match_date
            shot_row.home_team = s.home_team
            shot_row.away_team = s.away_team
            shot_row.venue = s.venue
            shot_row.opponent = s.opponent
            shot_row.minute = s.minute
            shot_row.half = s.half
            shot_row.raw_x = s.raw_x
            shot_row.raw_y = s.raw_y
            shot_row.norm_x = s.norm_x
            shot_row.norm_y = s.norm_y
            shot_row.xg = s.xg
            shot_row.raw_outcome = s.raw_outcome
            shot_row.outcome = s.outcome
            shot_row.shot_type = s.shot_type
            shot_row.situation = s.situation
            shot_row.assisted_by = s.assisted_by
            shot_row.last_action = s.last_action
            shot_row.home_goals_at_match = s.home_goals_at_match
            shot_row.away_goals_at_match = s.away_goals_at_match
            shot_row.retrieved_at = s.retrieved_at

        self.db.flush()

        # Run automated Section 21 validation across every season in the bundle
        shots_by_year: dict[int, list] = {}
        for s in bundle.shots:
            shots_by_year.setdefault(s.season_year, []).append(s)

        matches_by_year: dict[int, list] = {}
        for m in bundle.matches:
            matches_by_year.setdefault(m.season_year, []).append(m)

        # Aggregate season totals per year (a player may have played for 2 clubs in one season)
        summary_by_year: dict[int, dict[str, Any]] = {}
        for sh in bundle.seasons:
            agg = summary_by_year.setdefault(
                sh.season_year, {"shots": 0, "goals": 0, "xg": 0.0, "minutes": 0}
            )
            agg["shots"] += sh.shots or 0
            agg["goals"] += sh.goals or 0
            agg["xg"] += sh.xg or 0.0
            agg["minutes"] += sh.minutes or 0

        all_years = sorted(set(shots_by_year) | set(matches_by_year) | set(summary_by_year), reverse=True)
        validation_by_season: dict[str, Any] = {}
        all_passed = True

        for year in all_years:
            agg = summary_by_year.get(year)
            report = validate_player_season_data(
                season_year=year,
                shots=shots_by_year.get(year, []),
                matches=matches_by_year.get(year, []),
                summary_shots=agg["shots"] if agg else None,
                summary_goals=agg["goals"] if agg else None,
                summary_xg=agg["xg"] if agg else None,
                summary_minutes=agg["minutes"] if agg else None,
            )
            validation_by_season[str(year)] = report.to_dict()
            if not report.passed:
                all_passed = False

        total_records = len(bundle.seasons) + len(bundle.matches) + len(bundle.shots)
        return player, total_records, validation_by_season, all_passed

    # --- Sync StatsBomb Open Data Competition Season ---

    async def sync_statsbomb_competition(
        self,
        competition_id: int,
        season_id: int,
        *,
        max_matches: int | None = None,
        team_filter: str | None = None,
        force: bool = False,
    ) -> dict[str, Any]:
        comp_code = f"SB_{competition_id}"
        entity_key = f"{comp_code}:{season_id}:{team_filter or 'all'}:{max_matches or 'all'}"
        fresh, latest = is_cache_fresh(
            self.db,
            source="statsbomb_open_data",
            entity_type="competition_season",
            entity_key=entity_key,
            force=force,
        )
        if fresh and latest is not None:
            return {
                "cached": True,
                "source": "statsbomb_open_data",
                "competition_id": competition_id,
                "season_id": season_id,
                "records_ingested": latest.records_ingested,
                "validation_passed": latest.validation_passed,
                "validation_summary": latest.validation_summary,
                "last_updated": latest.fetched_at.isoformat(),
            }

        try:
            all_matches = await self.statsbomb.list_matches(competition_id, season_id)
        except ProviderError as exc:
            record_fetch_log(
                self.db,
                source="statsbomb_open_data",
                entity_type="competition_season",
                entity_key=entity_key,
                status="failed",
                http_status=exc.status_code,
                error_message=str(exc),
            )
            self.db.commit()
            raise

        selected = all_matches
        if team_filter:
            tf = normalize_name(team_filter)
            selected = [
                m
                for m in selected
                if tf in normalize_name(m["home_team"]["home_team_name"])
                or tf in normalize_name(m["away_team"]["away_team_name"])
            ]
        if max_matches is not None:
            selected = selected[:max_matches]

        if not selected:
            raise ProviderError(
                f"No StatsBomb matches found for competition={competition_id}, season={season_id} "
                f"with filter={team_filter!r}.",
                source="statsbomb_open_data",
            )

        sem = asyncio.Semaphore(6)

        async def _load_one(meta: dict[str, Any]) -> StatsBombMatchBundle:
            async with sem:
                return await self.statsbomb.fetch_match_bundle(meta, competition_code=comp_code)

        bundles = await asyncio.gather(*(_load_one(m) for m in selected))
        stats = self._persist_statsbomb_bundles(bundles)

        log = record_fetch_log(
            self.db,
            source="statsbomb_open_data",
            entity_type="competition_season",
            entity_key=entity_key,
            status="success",
            http_status=200,
            records_ingested=stats["total_records"],
            validation_passed=stats["validation_passed"],
            validation_summary=stats["validation_summary"],
            is_historical=True,
        )
        self.db.commit()
        return {
            "cached": False,
            "source": "statsbomb_open_data",
            "competition_id": competition_id,
            "season_id": season_id,
            "competition_code": comp_code,
            "competition_name": bundles[0].competition_name,
            "season_label": bundles[0].season_label,
            "season_year": bundles[0].season_year,
            "matches_ingested": len(bundles),
            "players_ingested": stats["players_count"],
            "shots_ingested": stats["shots_count"],
            "events_ingested": stats["events_count"],
            "records_ingested": stats["total_records"],
            "validation_passed": stats["validation_passed"],
            "validation_summary": stats["validation_summary"],
            "last_updated": log.fetched_at.isoformat(),
        }

    def _persist_statsbomb_bundles(self, bundles: list[StatsBombMatchBundle]) -> dict[str, Any]:
        first = bundles[0]
        season_row = self._get_or_create_season(
            first.competition_code,
            first.season_year,
            competition_name=first.competition_name,
            country=first.country,
            label=first.season_label,
        )

        # Accumulate per-(player_id, team_id) season totals across all persisted matches for this season
        touched_players: dict[int, Player] = {}
        player_ext_to_obj: dict[str, Player] = {}
        shots_by_player: dict[int, list[ProviderShot]] = {}
        matches_by_player: dict[int, list[ProviderMatchStat]] = {}
        total_shots = 0
        total_events = 0

        for bundle in bundles:
            home_team = self._get_or_create_team(bundle.home_team, country=bundle.country)
            away_team = self._get_or_create_team(bundle.away_team, country=bundle.country)

            match_row = self.db.execute(
                select(Match).where(
                    Match.source == "statsbomb_open_data",
                    Match.external_match_id == bundle.external_match_id,
                )
            ).scalar_one_or_none()
            if match_row is None:
                match_row = Match(
                    source="statsbomb_open_data",
                    external_match_id=bundle.external_match_id,
                )
                self.db.add(match_row)
            match_row.season_id = season_row.id
            match_row.match_date = bundle.match_date
            match_row.home_team_id = home_team.id if home_team else None
            match_row.away_team_id = away_team.id if away_team else None
            match_row.home_team_name = bundle.home_team
            match_row.away_team_name = bundle.away_team
            match_row.home_goals = bundle.home_goals
            match_row.away_goals = bundle.away_goals
            match_row.competition_code = bundle.competition_code
            match_row.retrieved_at = bundle.retrieved_at
            self.db.flush()

            for ext_pid, p_name, stat, pos_metrics in bundle.player_stats:
                team = self._get_or_create_team(stat.team_name or "", country=bundle.country)
                cpos = STATSBOMB_POSITION_MAP.get(stat.position_played or "", None)
                player = self._get_or_create_player_by_external_id(
                    source="statsbomb_open_data",
                    external_id=ext_pid,
                    full_name=p_name,
                    raw_position=cpos or stat.position_played,
                    team=team,
                )
                if cpos and not player.primary_position:
                    player.primary_position = cpos
                player_ext_to_obj[ext_pid] = player
                touched_players[player.id] = player
                matches_by_player.setdefault(player.id, []).append(stat)

                pms = self.db.execute(
                    select(PlayerMatchStat).where(
                        PlayerMatchStat.player_id == player.id,
                        PlayerMatchStat.match_id == match_row.id,
                        PlayerMatchStat.source == "statsbomb_open_data",
                    )
                ).scalar_one_or_none()
                if pms is None:
                    pms = PlayerMatchStat(
                        player_id=player.id,
                        match_id=match_row.id,
                        source="statsbomb_open_data",
                    )
                    self.db.add(pms)
                pms.season_id = season_row.id
                pms.team_id = team.id if team else None
                pms.team_name = stat.team_name
                pms.opponent_name = stat.opponent_name
                pms.venue = stat.venue
                pms.match_date = stat.match_date
                pms.position_played = stat.position_played
                pms.canonical_position = cpos
                pms.minutes = stat.minutes
                pms.goals = stat.goals
                pms.assists = stat.assists
                pms.shots = stat.shots
                pms.key_passes = stat.key_passes
                pms.xg = stat.xg
                pms.npxg = stat.npxg
                pms.npg = stat.npg
                pms.xa = stat.xa
                pms.position_metrics = pos_metrics
                pms.retrieved_at = stat.retrieved_at

            for ext_pid, _p_name, shot in bundle.shots:
                player = player_ext_to_obj.get(ext_pid)
                if player is None:
                    continue
                shots_by_player.setdefault(player.id, []).append(shot)
                total_shots += 1
                shot_row = self.db.execute(
                    select(Shot).where(
                        Shot.source == "statsbomb_open_data",
                        Shot.external_shot_id == shot.external_shot_id,
                    )
                ).scalar_one_or_none()
                if shot_row is None:
                    shot_row = Shot(
                        source="statsbomb_open_data",
                        external_shot_id=shot.external_shot_id,
                    )
                    self.db.add(shot_row)
                shot_row.player_id = player.id
                shot_row.match_id = match_row.id
                shot_row.season_id = season_row.id
                shot_row.season_year = shot.season_year
                shot_row.external_match_id = shot.external_match_id
                shot_row.match_date = shot.match_date
                shot_row.home_team = shot.home_team
                shot_row.away_team = shot.away_team
                shot_row.venue = shot.venue
                shot_row.opponent = shot.opponent
                shot_row.minute = shot.minute
                shot_row.half = shot.half
                shot_row.raw_x = shot.raw_x
                shot_row.raw_y = shot.raw_y
                shot_row.norm_x = shot.norm_x
                shot_row.norm_y = shot.norm_y
                shot_row.xg = shot.xg
                shot_row.raw_outcome = shot.raw_outcome
                shot_row.outcome = shot.outcome
                shot_row.shot_type = shot.shot_type
                shot_row.situation = shot.situation
                shot_row.assisted_by = shot.assisted_by
                shot_row.last_action = shot.last_action
                shot_row.home_goals_at_match = shot.home_goals_at_match
                shot_row.away_goals_at_match = shot.away_goals_at_match
                shot_row.retrieved_at = shot.retrieved_at

            for ev in bundle.events:
                player = player_ext_to_obj.get(ev.external_player_id)
                if player is None:
                    continue
                total_events += 1
                ev_row = self.db.execute(
                    select(Event).where(
                        Event.source == "statsbomb_open_data",
                        Event.external_event_id == ev.external_event_id,
                    )
                ).scalar_one_or_none()
                if ev_row is None:
                    ev_row = Event(
                        source="statsbomb_open_data",
                        external_event_id=ev.external_event_id,
                    )
                    self.db.add(ev_row)
                ev_row.player_id = player.id
                ev_row.match_id = match_row.id
                ev_row.season_id = season_row.id
                ev_row.event_type = ev.event_type
                ev_row.outcome = ev.outcome
                ev_row.minute = ev.minute
                ev_row.raw_x = ev.raw_x
                ev_row.raw_y = ev.raw_y
                ev_row.norm_x = ev.norm_x
                ev_row.norm_y = ev.norm_y
                ev_row.end_norm_x = ev.end_norm_x
                ev_row.end_norm_y = ev.end_norm_y
                ev_row.qualifiers = ev.qualifiers
                ev_row.retrieved_at = bundle.retrieved_at

        self.db.flush()

        # Recompute clean season summaries from ALL persisted PlayerMatchStat rows for this season
        validation_errors = 0
        validation_warnings = 0
        validated_players = 0
        for pid, player in touched_players.items():
            pms_rows = self.db.execute(
                select(PlayerMatchStat).where(
                    PlayerMatchStat.player_id == pid,
                    PlayerMatchStat.season_id == season_row.id,
                    PlayerMatchStat.source == "statsbomb_open_data",
                )
            ).scalars().all()
            if not pms_rows:
                continue

            # Determine primary & secondary positions weighted by minutes
            pos_mins: dict[str, int] = {}
            raw_pos_mins: dict[str, int] = {}
            extra_totals: dict[str, float] = {}
            for r in pms_rows:
                mins = r.minutes or 0
                if r.canonical_position:
                    pos_mins[r.canonical_position] = pos_mins.get(r.canonical_position, 0) + mins
                if r.position_played:
                    raw_pos_mins[r.position_played] = raw_pos_mins.get(r.position_played, 0) + mins
                for k, v in (r.position_metrics or {}).items():
                    if isinstance(v, (int, float)):
                        extra_totals[k] = extra_totals.get(k, 0.0) + float(v)

            ranked_pos = [k for k, _ in sorted(pos_mins.items(), key=lambda kv: kv[1], reverse=True)]
            if ranked_pos:
                player.primary_position = ranked_pos[0]
                player.secondary_positions = ranked_pos[1:4]
            top_raw_pos = max(raw_pos_mins, key=raw_pos_mins.get) if raw_pos_mins else None

            # Derived percentages with safe denominators (never fabricated as 0)
            derived_extra: dict[str, Any] = {
                k: int(v) if k != "gk_xg_faced_all_shots" else round(v, 4)
                for k, v in extra_totals.items()
            }
            if extra_totals.get("passes_attempted", 0) > 0:
                derived_extra["pass_accuracy_pct"] = round(
                    100.0 * extra_totals.get("passes_completed", 0) / extra_totals["passes_attempted"], 2
                )
            if extra_totals.get("long_balls_attempted", 0) > 0:
                derived_extra["long_ball_accuracy_pct"] = round(
                    100.0 * extra_totals.get("long_balls_completed", 0) / extra_totals["long_balls_attempted"], 2
                )
            if extra_totals.get("dribbles_attempted", 0) > 0:
                derived_extra["take_on_success_pct"] = round(
                    100.0 * extra_totals.get("dribbles_completed", 0) / extra_totals["dribbles_attempted"], 2
                )
            if extra_totals.get("gk_shots_on_target_faced", 0) > 0:
                derived_extra["gk_save_pct"] = round(
                    100.0 * extra_totals.get("gk_saves", 0) / extra_totals["gk_shots_on_target_faced"], 2
                )
            if extra_totals.get("gk_xg_faced_all_shots", 0.0) > 0:
                # Explicitly labelled as pre-shot xG differential (NOT PSxG prevented)
                derived_extra["gk_xg_faced_minus_conceded"] = round(
                    extra_totals.get("gk_xg_faced_all_shots", 0.0) - extra_totals.get("gk_goals_conceded", 0.0), 4
                )

            team = self.db.get(Team, pms_rows[-1].team_id) if pms_rows[-1].team_id else None
            total_goals = sum(r.goals or 0 for r in pms_rows)
            total_assists = sum(r.assists or 0 for r in pms_rows)
            total_shots_p = sum(r.shots or 0 for r in pms_rows)
            total_kp = sum(r.key_passes or 0 for r in pms_rows)
            total_mins = sum(r.minutes or 0 for r in pms_rows)
            total_xg = round(sum(r.xg or 0.0 for r in pms_rows), 4)
            total_npxg = round(sum(r.npxg or 0.0 for r in pms_rows), 4)
            total_npg = sum(r.npg or 0 for r in pms_rows)
            total_xa = round(sum(r.xa or 0.0 for r in pms_rows), 4)

            pss = self._upsert_season_summary(
                player=player,
                season=season_row,
                team=team,
                team_name=pms_rows[-1].team_name,
                raw_position=top_raw_pos,
                canonical_position=player.primary_position,
                matches=len(pms_rows),
                minutes=total_mins,
                goals=total_goals,
                assists=total_assists,
                shots=total_shots_p,
                key_passes=total_kp,
                xg=total_xg,
                npxg=total_npxg,
                npg=total_npg,
                xa=total_xa,
                xg_chain=None,
                xg_buildup=None,
                yellow_cards=None,
                red_cards=None,
                source="statsbomb_open_data",
                retrieved_at=first.retrieved_at,
            )
            pss.extra_metrics = derived_extra

            # Validate shots/matches ingested for this player in this batch
            batch_shots = shots_by_player.get(pid, [])
            batch_matches = matches_by_player.get(pid, [])
            v_report = validate_player_season_data(
                season_year=first.season_year,
                shots=batch_shots,
                matches=batch_matches,
                summary_shots=sum(m.shots or 0 for m in batch_matches),
                summary_goals=sum(m.goals or 0 for m in batch_matches),
                summary_xg=sum(m.xg or 0.0 for m in batch_matches),
                summary_minutes=sum(m.minutes or 0 for m in batch_matches),
            )
            validated_players += 1
            if not v_report.passed:
                validation_errors += len(v_report.errors)
            validation_warnings += len(v_report.warnings)

        self.db.flush()
        return {
            "players_count": len(touched_players),
            "shots_count": total_shots,
            "events_count": total_events,
            "total_records": len(bundles) + len(touched_players) + total_shots + total_events,
            "validation_passed": validation_errors == 0,
            "validation_summary": {
                "players_validated": validated_players,
                "validation_errors": validation_errors,
                "validation_warnings": validation_warnings,
            },
        }

    # --- Sync Transfermarkt Transfers & Historical Market Values (Phase 6) ---

    async def sync_transfermarkt_player(
        self, player_id: int, *, force: bool = False
    ) -> dict[str, Any]:
        player = self.db.get(Player, player_id)
        if player is None:
            raise ValueError(f"Player {player_id} not found.")

        entity_key = f"player:{player.id}"
        fresh, latest = is_cache_fresh(
            self.db,
            source="transfermarkt",
            entity_type="player_financials",
            entity_key=entity_key,
            force=force,
        )
        if fresh and latest is not None:
            return {
                "cached": True,
                "source": "transfermarkt",
                "player_id": player.id,
                "player_name": player.full_name,
                "records_ingested": latest.records_ingested,
                "last_updated": latest.fetched_at.isoformat(),
            }

        existing_ext = self.db.execute(
            select(PlayerExternalId).where(
                PlayerExternalId.player_id == player.id,
                PlayerExternalId.source == "transfermarkt",
            )
        ).scalar_one_or_none()

        club_hint = player.current_team.name if player.current_team else None
        if not club_hint:
            latest_pss = self.db.execute(
                select(PlayerSeasonSummary)
                .where(PlayerSeasonSummary.player_id == player.id)
                .order_by(PlayerSeasonSummary.minutes.desc())
                .limit(1)
            ).scalar_one_or_none()
            if latest_pss:
                club_hint = latest_pss.team_name

        try:
            bundle = await self.transfermarkt.fetch_player_financials(
                player.full_name,
                external_id=existing_ext.external_id if existing_ext else None,
                club_hint=club_hint,
            )
        except ProviderError as exc:
            record_fetch_log(
                self.db,
                source="transfermarkt",
                entity_type="player_financials",
                entity_key=entity_key,
                status="failed",
                http_status=exc.status_code,
                error_message=str(exc),
            )
            self.db.commit()
            raise

        # Store Transfermarkt external ID mapping
        if existing_ext is None:
            self.db.add(
                PlayerExternalId(
                    player_id=player.id,
                    source="transfermarkt",
                    external_id=bundle.external_id,
                    match_confidence=0.95,
                    verified=False,
                )
            )
        if bundle.nationality and not player.nationality:
            player.nationality = bundle.nationality

        # Replace previous Transfermarkt transfers for this player cleanly to avoid duplicates
        old_transfers = self.db.execute(
            select(Transfer).where(
                Transfer.player_id == player.id,
                Transfer.source == "transfermarkt",
            )
        ).scalars().all()
        for ot in old_transfers:
            self.db.delete(ot)
        self.db.flush()

        for tr in bundle.transfers:
            self.db.add(
                Transfer(
                    player_id=player.id,
                    from_club=tr.from_club,
                    to_club=tr.to_club,
                    transfer_date=tr.transfer_date,
                    age_at_transfer=tr.age_at_transfer,
                    fee_eur=tr.fee_eur,
                    fee_type=tr.fee_type,
                    fee_reliability=tr.fee_reliability,
                    source="transfermarkt",
                    retrieved_at=bundle.retrieved_at,
                )
            )

        # Upsert historical market value observations
        for mv in bundle.valuations:
            existing_mv = self.db.execute(
                select(MarketValue).where(
                    MarketValue.player_id == player.id,
                    MarketValue.observation_date == mv.observation_date,
                    MarketValue.source == "transfermarkt",
                )
            ).scalar_one_or_none()
            if existing_mv is None:
                existing_mv = MarketValue(
                    player_id=player.id,
                    observation_date=mv.observation_date,
                    source="transfermarkt",
                )
                self.db.add(existing_mv)
            existing_mv.value_eur = mv.value_eur
            existing_mv.club_at_date = mv.club_at_date
            existing_mv.retrieved_at = bundle.retrieved_at

        total_records = len(bundle.transfers) + len(bundle.valuations)
        log = record_fetch_log(
            self.db,
            source="transfermarkt",
            entity_type="player_financials",
            entity_key=entity_key,
            status="success",
            http_status=200,
            records_ingested=total_records,
            validation_passed=True,
            validation_summary={
                "external_id": bundle.external_id,
                "matched_name": bundle.matched_name,
                "transfers_count": len(bundle.transfers),
                "valuations_count": len(bundle.valuations),
            },
        )
        self.db.commit()
        return {
            "cached": False,
            "source": "transfermarkt",
            "player_id": player.id,
            "player_name": player.full_name,
            "matched_name": bundle.matched_name,
            "external_id": bundle.external_id,
            "transfers_ingested": len(bundle.transfers),
            "valuations_ingested": len(bundle.valuations),
            "records_ingested": total_records,
            "last_updated": log.fetched_at.isoformat(),
        }
