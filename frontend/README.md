# PitchScope Frontend (React 19 + TypeScript + Vite + Tailwind CSS v4)

Editorial telemetry frontend with dynamic competition broadcast theming, interactive FIFA-proportioned SVG pitches, and 1-click PNG scouting card exports.

## Component Structure

```text
frontend/src/
├── api/client.ts                  # Typed REST client
├── theme/competitionThemes.ts     # 9 competition palettes (EPL Light-White + 8 Dark Broadcast)
├── types/api.ts                   # Complete API TypeScript contracts
├── utils/format.ts                # Ordinal & currency formatters
└── components/
    ├── BestXIWorkspace.tsx        # Vertical tactical formation pitch (4-3-3 / 4-2-3-1 / 3-4-2-1)
    ├── CommandPalette.tsx         # ⌘K / '/' instant cross-league player search
    ├── ComparePanel.tsx           # Up-to-4 player radar & Cosine Similarity lookalikes
    ├── ContextAdjustedPanel.tsx   # StatsBomb PAdj & Drawing/Leading/Trailing splits
    ├── ExpectationsPanel.tsx      # Positional percentile radar & sustainability audit
    ├── FinancialPanel.tsx         # Transfer history & market value curve
    ├── FormPeakPanel.tsx          # Rolling form trend & career timeline
    ├── MatchLogTable.tsx          # Match-by-match trajectory & ledger
    ├── MatchStoryModal.tsx        # Cumulative xG race, dual shotmap & team passing network
    ├── PassSonarWidget.tsx        # 12-sector Pass Sonar, 5-Lane, 12×8 xT grid & Chance Vectors
    ├── PitchCanvas.tsx            # Interactive Shotmap, KDE Heatmap & Spatial Event Stream
    ├── PositionMetricsGrid.tsx    # Adaptive 8-role telemetry grid
    ├── ReportPanel.tsx            # 7-section scouting report with Markdown export
    ├── ScatterWorkspace.tsx       # 2D Moneyball scatter quadrants with median crosshairs
    ├── ScoutingCardModal.tsx      # 1200×675 HTML5 Canvas broadcast PNG card exporter
    ├── ScoutingWorkspace.tsx      # K-Means archetypes & transfer recommender
    ├── TeamWorkspace.tsx          # Squad depth matrix & recruitment gap targets
    └── WatchlistDrawer.tsx        # Persistent SQLite scouting shortlist drawer
```

## Commands

```bash
npm install
npm run dev       # Vite dev server (http://127.0.0.1:5173, proxies /api -> :8000)
npm run build     # TypeScript check + production code-split bundle
```
