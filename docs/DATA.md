# Data sources and definitions

Checked and set up on 2026-12-17.

## Countries

The 19 G20 member countries plus Spain (a permanent G20 guest), so the list covers the 20 most important economies with official data.

| Country | Headline source | Frequency | Notes |
|---|---|---|---|
| United States, Canada, Mexico | OECD | Monthly | Seasonally adjusted |
| Germany, France, Italy, Spain, United Kingdom, Turkey | OECD | Monthly | UK figures lag about 2 months longer (ONS 3-month averages) |
| Japan, South Korea, Australia | OECD | Monthly | |
| Brazil | IBGE SIDRA table 6381 | Monthly | Rolling 3-month average, age 14+ |
| Argentina | INDEC via datos.gob.ar | Quarterly | 31 urban areas only |
| South Africa, Saudi Arabia, India | ILOSTAT | Quarterly | National labour force surveys |
| Russia | ILOSTAT | Monthly | Russia's own releases have reached ILOSTAT with a long delay |
| China, Indonesia | IMF World Economic Outlook | Annual | No open data feed from their statistics offices (China's site blocks automated access) |

The updater does not hard-code this table: for every country it asks all sources that cover it and uses whichever has the newest period. If, for example, ILOSTAT starts publishing monthly figures for India, the site switches automatically.

## Endpoints

| Source | Endpoint |
|---|---|
| OECD | `https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0/<countries>.UNE_LF_M...Y._T.Y_GE15..M?startPeriod=2015-01&format=csvfile` |
| IBGE | `https://apisidra.ibge.gov.br/values/t/6381/n1/all/v/4099/p/last%20150` |
| INDEC | `https://apis.datos.gob.ar/series/api/series/?ids=45.2_ECTDT_0_T_33&limit=200&format=json` |
| ILOSTAT | `https://rplumber.ilo.org/data/indicator/?id=UNE_DEAP_SEX_AGE_RT_Q&ref_area=<countries>&sex=SEX_T&classif1=AGE_YTHADULT_YGE15&timefrom=2012&type=code&format=.csv` (also `_M` for monthly) |
| IMF | `https://www.imf.org/external/datamapper/api/v1/LUR/<countries>` |

All are free and need no API key.

## Definitions

Unemployment rate = people without a job who are available and actively looking for one, as a share of the labour force (employed + unemployed), following the ILO definition. Countries still differ in details (age limits, survey design, Argentina urban only, Brazil age 14+), so small gaps between countries should be read with care. Trends within one country are reliable.

- **Change in a year:** newest figure minus the figure 12 months earlier in the same series, in percentage points.
- **Average of the 20:** simple, unweighted average of the newest figures (not weighted by population).
- **Time machine:** IMF annual averages for every country, so all countries use the same method. Years after last year are IMF forecasts and are only shown (dashed) in the country charts.

## Release timing ("Coming up next")

The updater records the day it first saw each new figure (`firstSeen`). The next release is estimated as `firstSeen` + one period (about 30 days for monthly, 91 for quarterly, 365 for annual). On the very first run the publication day was estimated from typical delays per source. The ring on each row fills up as that date gets closer and turns amber when the figure is due.

## Output format (`public/data/unemployment.json`)

```jsonc
{
  "generated": "ISO time of the last check",
  "lastChange": "ISO time when any figure last changed",
  "countries": [{
    "iso3": "USA", "iso2": "US", "name": "United States", "region": "Americas",
    "source": "oecd", "freq": "M", "label": "Monthly, seasonally adjusted",
    "latest": { "p": "2026-11", "v": 4.0 }, "previous": { "p": "2026-10", "v": 4.1 },
    "yearAgo": 4.5, "firstSeen": "2026-12-17", "nextExpected": "2027-01-16",
    "history": [{ "p": "2015-12", "v": 5.0 }],            // up to 11 years
    "annual": { "points": [...], "projections": [...] },    // IMF, 2000 to last year (+3 forecast years)
    "sourcesTried": [{ "source": "oecd", "freq": "M", "latest": "2026-11" }]
  }],
  "reference": { "EU": {}, "OECD": {}, "G7": {} },
  "sources": { "oecd": { "name": "", "url": "", "note": "" } },
  "errors": []                                              // sources that failed in the last check
}
```

Periods: `YYYY-MM` monthly, `YYYY-Qn` quarterly, `YYYY` annual.
