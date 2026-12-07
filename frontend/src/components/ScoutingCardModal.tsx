import { useEffect, useRef } from "react";
import { Download, X } from "lucide-react";
import type { CompetitionTheme } from "../theme/competitionThemes";
import type {
  ExpectationsResponse,
  PlayerProfileResponse,
  PlayerSeasonDashboardResponse,
  ShotItem,
} from "../types/api";
import { ordinal } from "../utils/format";

interface ScoutingCardModalProps {
  open: boolean;
  onClose: () => void;
  profile: PlayerProfileResponse;
  dashboard: PlayerSeasonDashboardResponse;
  expectations: ExpectationsResponse | null;
  shots: ShotItem[];
  theme: CompetitionTheme;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function ScoutingCardModal({
  open,
  onClose,
  profile,
  dashboard,
  expectations,
  shots,
  theme,
}: ScoutingCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 1200;
    const H = 675;
    canvas.width = W;
    canvas.height = H;
    const isLight = theme.mode === "light";
    const inkPrimary = isLight ? "#240029" : "#fafafa";
    const inkSecondary = isLight ? "#5e4366" : "#a1a1aa";
    const inkMuted = isLight ? "#7a6382" : "#71717a";
    const cardStroke = isLight ? "rgba(55,0,60,0.14)" : "rgba(255,255,255,0.09)";
    const pitchDotAccent = theme.pitchAccent ?? theme.accent;

    // 1. Background canvas + subtle top ambient glow
    ctx.fillStyle = theme.canvas;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W * 0.18, 0, 20, W * 0.18, 0, 520);
    glow.addColorStop(0, theme.ambientGlow);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Outer broadcast frame border
    ctx.strokeStyle = theme.accentBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 18, 18, W - 36, H - 36, 16);
    ctx.stroke();

    // Top accent bar
    ctx.fillStyle = theme.accent;
    ctx.fillRect(48, 42, 72, 4);

    // Brand + Competition pill
    ctx.font = "700 13px 'IBM Plex Mono', monospace";
    ctx.fillStyle = inkSecondary;
    ctx.fillText("PITCHSCOPE · BROADCAST SCOUTING DOSSIER", 48, 70);

    // Competition badge top right
    const badgeText = `${theme.shortLabel} · ${dashboard.season_label}`;
    ctx.font = "700 13px 'IBM Plex Mono', monospace";
    const badgeW = ctx.measureText(badgeText).width + 28;
    drawRoundedRect(ctx, W - 48 - badgeW, 44, badgeW, 30, 6);
    ctx.fillStyle = theme.accent;
    ctx.fill();
    ctx.fillStyle = theme.accentInk;
    ctx.fillText(badgeText, W - 48 - badgeW + 14, 64);

    // Player name & metadata
    ctx.font = "700 46px 'Space Grotesk', system-ui, sans-serif";
    ctx.fillStyle = inkPrimary;
    ctx.fillText(profile.full_name, 48, 126);

    ctx.font = "500 17px 'DM Sans', system-ui, sans-serif";
    ctx.fillStyle = inkSecondary;
    const subtitle = `${dashboard.team_name ?? profile.current_team ?? "Club"}  ·  ${
      dashboard.position_evaluated ?? profile.primary_position ?? "Role"
    } (${dashboard.position_label ?? ""})  ·  ${dashboard.season_totals.matches_played ?? 0} apps · ${
      dashboard.season_totals.minutes_played ?? 0
    }'`;
    ctx.fillText(subtitle, 48, 158);

    // Classification badge
    if (expectations) {
      const verdictText = `${expectations.classification.toUpperCase()}${
        expectations.composite_percentile !== null
          ? ` · ${ordinal(expectations.composite_percentile).toUpperCase()} PERCENTILE`
          : ""
      }`;
      ctx.font = "600 12px 'IBM Plex Mono', monospace";
      const vw = ctx.measureText(verdictText).width + 24;
      drawRoundedRect(ctx, 48, 174, vw, 26, 5);
      ctx.fillStyle = theme.accentSoft;
      ctx.fill();
      ctx.strokeStyle = theme.accentBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = theme.accent;
      ctx.fillText(verdictText, 60, 191);
    }

    // 4 Headline KPI boxes
    const st = dashboard.season_totals;
    const pm = dashboard.position_metrics;
    const pos = dashboard.position_evaluated;
    const kpis =
      pos === "GK"
        ? [
            { label: "CLEAN SHEETS", val: String(pm.clean_sheet ?? "N/A") },
            { label: "SAVES", val: String(pm.gk_saves ?? "N/A") },
            {
              label: "SAVE %",
              val: typeof pm.gk_save_pct === "number" ? `${pm.gk_save_pct.toFixed(1)}%` : "N/A",
            },
            { label: "CONCEDED", val: String(pm.gk_goals_conceded ?? "N/A") },
          ]
        : pos === "CB" || pos === "CDM" || pos === "CM" || pos === "FB"
          ? [
              { label: "PROG PASSES", val: String(pm.progressive_passes ?? "N/A") },
              { label: "PROG CARRIES", val: String(pm.progressive_carries ?? "N/A") },
              { label: "TOTAL xA", val: st.total_xa !== null ? st.total_xa.toFixed(2) : "N/A" },
              {
                label: "PASS ACC",
                val:
                  typeof pm.pass_accuracy_pct === "number"
                    ? `${pm.pass_accuracy_pct.toFixed(1)}%`
                    : "N/A",
              },
            ]
          : [
              { label: "GOALS", val: String(st.goals ?? "N/A") },
              { label: "ASSISTS", val: String(st.assists ?? "N/A") },
              { label: "TOTAL xG", val: st.total_xg !== null ? st.total_xg.toFixed(2) : "N/A" },
              {
                label: "GOALS − xG",
                val:
                  st.goals_minus_xg !== null
                    ? `${st.goals_minus_xg >= 0 ? "+" : ""}${st.goals_minus_xg.toFixed(2)}`
                    : "N/A",
              },
            ];

    const kpiY = 222;
    const kpiW = 262;
    const kpiGap = 18;
    kpis.forEach((k, idx) => {
      const x = 48 + idx * (kpiW + kpiGap);
      drawRoundedRect(ctx, x, kpiY, kpiW, 86, 10);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.strokeStyle = cardStroke;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = "600 11px 'IBM Plex Mono', monospace";
      ctx.fillStyle = inkMuted;
      ctx.fillText(k.label, x + 18, kpiY + 28);

      ctx.font = "700 34px 'Space Grotesk', system-ui, sans-serif";
      ctx.fillStyle = idx === 0 ? theme.accent : inkPrimary;
      ctx.fillText(k.val, x + 18, kpiY + 68);
    });

    // Lower Left: Top 6 Positional Peer Percentile Bars
    const leftX = 48;
    const panelY = 330;
    const leftW = 590;
    const panelH = 264;
    drawRoundedRect(ctx, leftX, panelY, leftW, panelH, 10);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.strokeStyle = cardStroke;
    ctx.stroke();

    ctx.font = "600 11px 'IBM Plex Mono', monospace";
    ctx.fillStyle = inkSecondary;
    ctx.fillText(
      `POSITIONAL PEER PERCENTILES (${expectations?.cohort.peer_count ?? 0} ${
        dashboard.position_evaluated ?? ""
      } PEERS)`,
      leftX + 20,
      panelY + 28
    );

    const bars = (expectations?.metric_percentiles ?? []).slice(0, 6);
    bars.forEach((m, i) => {
      const rowY = panelY + 54 + i * 33;
      ctx.font = "500 13px 'DM Sans', system-ui, sans-serif";
      ctx.fillStyle = inkPrimary;
      ctx.fillText(m.label.slice(0, 26), leftX + 20, rowY + 12);

      const barX = leftX + 225;
      const barW = 250;
      drawRoundedRect(ctx, barX, rowY + 2, barW, 11, 5);
      ctx.fillStyle = isLight ? "rgba(55,0,60,0.09)" : "rgba(255,255,255,0.07)";
      ctx.fill();

      const fillW = Math.max(8, (m.percentile / 100) * barW);
      drawRoundedRect(ctx, barX, rowY + 2, fillW, 11, 5);
      ctx.fillStyle = m.percentile >= 70 ? theme.accent : m.percentile >= 40 ? theme.secondary : "#71717a";
      ctx.fill();

      ctx.font = "600 12px 'IBM Plex Mono', monospace";
      ctx.fillStyle = inkPrimary;
      ctx.fillText(ordinal(m.percentile), barX + barW + 14, rowY + 12);

      ctx.fillStyle = inkMuted;
      ctx.fillText(m.value.toFixed(2), barX + barW + 58, rowY + 12);
    });

    // Lower Right: Verified Half-Pitch Shotmap
    const rightX = 660;
    const rightW = 492;
    drawRoundedRect(ctx, rightX, panelY, rightW, panelH, 10);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.strokeStyle = cardStroke;
    ctx.stroke();

    ctx.font = "600 11px 'IBM Plex Mono', monospace";
    ctx.fillStyle = inkSecondary;
    ctx.fillText(`VERIFIED SHOTMAP (${shots.length} SHOTS · EXACT COORDINATES)`, rightX + 20, panelY + 28);

    // Draw attacking half pitch inside [rightX+20, panelY+42, 452, 204]
    const px = rightX + 20;
    const py = panelY + 42;
    const pw = 452;
    const ph = 204;
    ctx.fillStyle = theme.pitchBase;
    drawRoundedRect(ctx, px, py, pw, ph, 6);
    ctx.fill();

    // Map x in [50..105] -> [px..px+pw], y in [0..68] -> [py..py+ph]
    const mapX = (x: number) => px + ((Math.max(50, Math.min(105, x)) - 50) / 55) * pw;
    const mapY = (y: number) => py + (Math.max(0, Math.min(68, y)) / 68) * ph;

    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px, py, pw, ph);
    // Penalty box (x=88.5..105, y=13.84..54.16)
    ctx.strokeRect(
      mapX(88.5),
      mapY(13.84),
      mapX(105) - mapX(88.5),
      mapY(54.16) - mapY(13.84)
    );
    // 6-yard box
    ctx.strokeRect(
      mapX(99.5),
      mapY(24.84),
      mapX(105) - mapX(99.5),
      mapY(43.16) - mapY(24.84)
    );

    // Plot genuine shot coordinates
    shots.forEach((s) => {
      if (s.norm_x < 50) return;
      const sx = mapX(s.norm_x);
      const sy = mapY(s.norm_y);
      const r = Math.max(4, Math.min(13, 3.5 + Math.sqrt(s.xg) * 11));
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      if (s.outcome === "Goal") {
        ctx.fillStyle = pitchDotAccent;
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = s.outcome === "Saved" ? theme.secondary : "rgba(255,255,255,0.28)";
        ctx.globalAlpha = 0.72;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    });

    // Footer provenance line
    ctx.font = "500 11px 'IBM Plex Mono', monospace";
    ctx.fillStyle = inkMuted;
    ctx.fillText(
      `SOURCE: ${dashboard.provenance.source.toUpperCase()}  ·  COMPETITION: ${dashboard.competition_name}  ·  ZERO SIMULATED METRICS`,
      48,
      H - 34
    );
    ctx.fillStyle = theme.accent;
    ctx.fillText("pitchscope.analytics", W - 184, H - 34);
  }, [open, profile, dashboard, expectations, shots, theme]);

  if (!open) return null;

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement("a");
    const slug = profile.full_name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    link.download = `pitchscope-${slug}-${dashboard.season_year}.png`;
    link.href = canvasRef.current.toDataURL("image/png");
    link.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl overflow-hidden rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--theme-border)] px-5 py-3.5">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
              1-Click Broadcast Graphic Export · 1200×675 PNG
            </div>
            <div className="mt-0.5 text-sm font-semibold text-zinc-100">
              {profile.full_name} · {theme.label} Scouting Card
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleDownload}
              className="theme-accent-bg inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              Download PNG
            </button>
            <button
              onClick={onClose}
              aria-label="Close card preview"
              className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-center bg-black/50 p-5">
          <canvas
            ref={canvasRef}
            className="h-auto w-full max-w-[960px] rounded-lg border border-white/10 shadow-2xl"
          />
        </div>
      </div>
    </div>
  );
}
