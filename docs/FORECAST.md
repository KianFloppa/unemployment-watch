# Forecast and scenarios

The "Forecast to 2031" section shows the official forecast and lets visitors add what-if effects from AI, robots and global heating. **Scenarios are what-ifs, not predictions.** As of December 2026 no official forecaster (IMF, OECD, ILO) predicts mass unemployment.

## Formula (per country, per year up to 2031)

```
rate(y) = today's figure + [IMF forecast(y) - IMF forecast(this year)]         official path
        + phase(y) x highRiskShare x aiSlider                                   AI and robots
        + (years from now) x (heat2030 - heat1995) / 35 x heatSlider             extra heat losses
```

- `phase(y)` rises linearly from 0 this year to 1 in 2031.
- **Official path:** IMF World Economic Outlook unemployment forecasts (`LUR`), anchored to today's official figure so the line starts where the country is now. Saudi Arabia has no IMF forecast, so it stays flat.
- **AI and robots slider (0-50%):** the share of *high-risk* jobs that are lost for good and not replaced by new work by 2031. High-risk = high AI exposure and low complementarity (IMF definition).
- **Heating slider (0-5x):** 1x = the ILO's projected rise in working hours lost to heat on a 1.5 degree path, scaled to the years ahead. Lost hours are counted fully as unemployment, which is an upper bound (in reality many become lower productivity, not job losses).
- **People:** rates x ILO modelled labour force (`EAP_2EAP_SEX_AGE_NB_A`, projections to 2029, held flat after that). Fetched automatically by `scripts/fetch-data.mjs`.
- "All 20 combined" is weighted by labour force; the chart line is the simple average of the 20 (labour force history is not available that far back).

## Inputs (`public/data/scenario-inputs.json`)

| Input | Source |
|---|---|
| AI exposure: USA 60%, UK 70%, Brazil 41%, India 26% (country figures); others use group averages (advanced 60%, emerging 40%) | IMF Staff Discussion Note SDN/2024/001, *Gen-AI: Artificial Intelligence and the Future of Work* |
| High-risk share = exposure x (33/60) for advanced, x (24/40) for emerging (IMF group shares of high-exposure, low-complementarity jobs) | same |
| Heat: % of working hours lost in 1995 and 2030 per country (India 4.31 to 5.80, Indonesia 2.14 to 2.97, Mexico 0.64 to 0.90, Brazil 0.44 to 0.84, China 0.55 to 0.78; Western/Northern Europe below 0.1, shown as 0) | ILO (2019) *Working on a warmer planet*, country annex |

## Presets

| Preset | AI slider | Heat | Why |
|---|---|---|---|
| Official forecast | 0% | off | IMF only |
| Current pace | 1.5% | 1x | AI's measured effect in the US (about +0.15 pt by mid-2026, Morgan Stanley estimate) continuing at that pace to 2031 gives about +0.5 pt for the US |
| Fast automation | 10% | 1.5x | One in ten high-risk jobs gone for good |
| Mass automation + hot world | 30% | 3x | Worst case for discussion |

## Evidence shown on the page

- IMF (2024): about 40% of global jobs exposed to AI, 60% in advanced economies; about half of exposed jobs may benefit.
- Morgan Stanley (Aug 2026, as reported): AI added about 0.15 pt to US unemployment.
- Stanford Digital Economy Lab (Aug 2026 update): employment of 22-25 year olds in the most exposed jobs about 19% below trend.
- WEF Future of Jobs 2025: 170 million jobs created, 92 million displaced by 2030 (net +78 million).
- ILO (2019): 2.2% of working hours lost to heat in 2030 worldwide, 5.8% in India.
- IFR World Robotics (Nov 2026): South Korea has the highest robot density (1,066 per 10,000 manufacturing workers) and one of the lowest unemployment rates.

Updating: the IMF forecasts and labour force refresh automatically. The AI and heat inputs are static; update `public/data/scenario-inputs.json` when new studies come out (IMF and ILO publish new versions every year or two).
