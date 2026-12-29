# NYC Airbnb Room Type Predictor

Interactive web UI for [`Model_Pipeline.pkl`](Model_Pipeline.pkl) — a scikit-learn `RandomForestClassifier` pipeline that predicts whether an NYC Airbnb listing is an **Entire home/apt**, **Private room**, or **Shared room**.

**Live Demo:** https://nyc-room-type-predictor-b3l1.onrender.com

> *Hosted on Render Free tier — the first request after inactivity may take ~30–60 seconds to wake up.*

## Features

- **Dark NYC Skyline Predictor UI**
  - Clean two-column glassmorphism layout over a subtle glowing NYC skyline backdrop
  - Borough dropdown + autocomplete across all **217 NYC neighbourhoods**
  - `Try an example` button cycling through 5 real NYC preset listings
  - Custom amber availability slider (`0–365` days/year)
  - Live `API connected` status indicator
  - Animated **3-building lit visualization** (windows illuminate proportionally to class probability) + horizontal probability bars
- **Batch CSV Predictions**
  - Drag-and-drop CSV upload (up to 2,000 rows; handles Excel UTF-8 BOM and `$` / `,` formatting)
  - Downloadable sample CSV template, class filter pills, and CSV export
- **Model Insights**
  - Aggregated Gini feature importances across all 230 encoded features
  - Pipeline architecture overview (`SimpleImputer` → `StandardScaler` / `OneHotEncoder` → `RandomForestClassifier`)
  - Stored training statistics (median, mean, std dev)

## Quick Start

```powershell
pip install -r requirements.txt
python app.py
```

Open **http://127.0.0.1:8000** in your browser.

To run on another port:

```powershell
$env:PORT = "8080"
python app.py
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/metadata` | Model metadata, classes, 217 neighbourhoods, presets, feature importances |
| `POST` | `/api/predict` | Single listing prediction with probabilities and confidence tier |
| `POST` | `/api/predict-batch` | Batch prediction for `{ "rows": [...] }` (up to 2,000 rows) |
| `GET` | `/health` | Health check |

## Project Structure

```text
├── Model_Pipeline.pkl   # Trained scikit-learn pipeline (RandomForestClassifier)
├── app.py               # FastAPI server + API routes + sklearn compat shim
├── nyc_geo.py           # 217-neighbourhood borough mapping, coordinates & presets
├── render.yaml          # Render Blueprint deployment config
├── requirements.txt     # Python dependencies
└── static/
    ├── index.html       # UI markup & inline SVG skylines
    ├── styles.css       # Dark midnight theme, glass cards & animations
    └── app.js           # Prediction flow, building lights, CSV parser & insights
```

## Scikit-learn Version Note

`Model_Pipeline.pkl` was serialized with **scikit-learn 1.6.1**. `app.py` includes a minimal in-memory compatibility shim so it loads and runs cleanly on newer versions (such as `1.9.1`) **without modifying `Model_Pipeline.pkl`**. For exact version parity, use `scikit-learn==1.6.1` from [`requirements.txt`](requirements.txt).
