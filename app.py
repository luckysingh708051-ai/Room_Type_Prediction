"""FastAPI web server and prediction API for Model_Pipeline.pkl."""

from __future__ import annotations

import os
import time
import warnings
from pathlib import Path
from typing import Any, Optional

import joblib
import numpy as np
import pandas as pd
import sklearn
import sklearn.compose._column_transformer as _ct
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from nyc_geo import (
    BOROUGH_CENTERS,
    NEIGHBOURHOOD_COORDS,
    NEIGHBOURHOOD_TO_BOROUGH,
    NYC_BOUNDS,
    PRESET_LISTINGS,
)

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "Model_Pipeline.pkl"
STATIC_DIR = BASE_DIR / "static"

FEATURE_ORDER = [
    "neighbourhood_group",
    "neighbourhood",
    "latitude",
    "longitude",
    "price",
    "minimum_nights",
    "number_of_reviews",
    "reviews_per_month",
    "calculated_host_listings_count",
    "availability_365",
]

NUMERICAL_FEATURES = [
    "latitude",
    "longitude",
    "price",
    "minimum_nights",
    "number_of_reviews",
    "reviews_per_month",
    "calculated_host_listings_count",
    "availability_365",
]

FEATURE_LABELS = {
    "price": "Price per night",
    "neighbourhood": "Neighbourhood",
    "longitude": "Longitude",
    "latitude": "Latitude",
    "minimum_nights": "Minimum nights",
    "calculated_host_listings_count": "Host listings count",
    "availability_365": "Yearly availability",
    "reviews_per_month": "Reviews per month",
    "number_of_reviews": "Total reviews",
    "neighbourhood_group": "Borough",
}


def _patch_sklearn_compat(obj: Any) -> None:
    """Apply minimal in-memory compatibility patches for sklearn 1.6 -> 1.9+."""
    from sklearn.impute import SimpleImputer

    if isinstance(obj, SimpleImputer) and not hasattr(obj, "_fill_dtype"):
        obj._fill_dtype = obj._fit_dtype
    if hasattr(obj, "named_steps"):
        for step in obj.named_steps.values():
            _patch_sklearn_compat(step)
    if hasattr(obj, "transformers_"):
        for _, transformer, _ in obj.transformers_:
            _patch_sklearn_compat(transformer)


def load_model(path: Path) -> tuple[Any, Optional[str]]:
    """Load Model_Pipeline.pkl without modifying the file on disk."""
    if not path.exists():
        raise FileNotFoundError(f"Model file not found at {path}")

    # sklearn < 1.7 pickles reference _RemainderColsList inside _column_transformer
    if not hasattr(_ct, "_RemainderColsList"):

        class _RemainderColsList(list):
            pass

        _ct._RemainderColsList = _RemainderColsList

    trained_version: Optional[str] = None
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        model = joblib.load(path)
        for item in caught:
            msg = str(item.message)
            if "from version " in msg and " when using version " in msg:
                trained_version = msg.split("from version ")[1].split(" ")[0]
                break

    _patch_sklearn_compat(model)
    return model, trained_version


MODEL, TRAINED_SKLEARN_VERSION = load_model(MODEL_PATH)


def build_metadata() -> dict[str, Any]:
    pre = MODEL.named_steps["preprocessor"]
    clf = MODEL.named_steps["classifier"]

    num_pipe = pre.named_transformers_["numerical"]
    num_imputer = num_pipe.named_steps["impute"]
    num_scaler = num_pipe.named_steps["scale"]

    cat_pipe = pre.named_transformers_["categorical"]
    cat_imputer = cat_pipe.named_steps["impute"]
    cat_encoder = cat_pipe.named_steps["encode"]

    groups = [str(g) for g in cat_encoder.categories_[0]]
    neighbourhoods = [str(n) for n in cat_encoder.categories_[1]]

    neighbourhood_map = {
        name: NEIGHBOURHOOD_TO_BOROUGH.get(name, "Unknown") for name in neighbourhoods
    }
    by_group: dict[str, list[str]] = {g: [] for g in groups}
    for name in neighbourhoods:
        b = neighbourhood_map[name]
        if b in by_group:
            by_group[b].append(name)

    stats: dict[str, dict[str, float]] = {}
    for i, col in enumerate(NUMERICAL_FEATURES):
        stats[col] = {
            "median": round(float(num_imputer.statistics_[i]), 5),
            "mean": round(float(num_scaler.mean_[i]), 5),
            "std": round(float(num_scaler.scale_[i]), 5),
        }

    # Aggregate OHE feature importances back to the 10 original input features
    feat_names = pre.get_feature_names_out()
    agg: dict[str, float] = {}
    for fname, imp in zip(feat_names, clf.feature_importances_):
        clean = str(fname).replace("numerical__", "").replace("categorical__", "")
        for orig in ("neighbourhood_group", "neighbourhood"):
            if clean.startswith(orig + "_"):
                clean = orig
                break
        agg[clean] = agg.get(clean, 0.0) + float(imp)

    importances = [
        {
            "feature": k,
            "label": FEATURE_LABELS.get(k, k),
            "importance": round(v, 5),
        }
        for k, v in sorted(agg.items(), key=lambda kv: kv[1], reverse=True)
    ]

    model_size_mb = round(MODEL_PATH.stat().st_size / (1024 * 1024), 2)

    return {
        "model_file": MODEL_PATH.name,
        "model_size_mb": model_size_mb,
        "algorithm": type(clf).__name__,
        "n_estimators": int(getattr(clf, "n_estimators", 0)),
        "class_weight": getattr(clf, "class_weight", None),
        "min_samples_split": getattr(clf, "min_samples_split", None),
        "encoded_features": int(getattr(clf, "n_features_in_", 0)),
        "classes": [str(c) for c in MODEL.classes_],
        "groups": groups,
        "neighbourhoods": neighbourhoods,
        "neighbourhood_to_group": neighbourhood_map,
        "neighbourhoods_by_group": by_group,
        "borough_centers": {
            k: {"lat": v[0], "lon": v[1]} for k, v in BOROUGH_CENTERS.items()
        },
        "neighbourhood_coords": {
            k: {"lat": v[0], "lon": v[1]} for k, v in NEIGHBOURHOOD_COORDS.items()
        },
        "nyc_bounds": NYC_BOUNDS,
        "numerical_stats": stats,
        "categorical_defaults": {
            "neighbourhood_group": str(cat_imputer.statistics_[0]),
            "neighbourhood": str(cat_imputer.statistics_[1]),
        },
        "feature_importances": importances,
        "presets": PRESET_LISTINGS,
        "sklearn_installed": sklearn.__version__,
        "sklearn_trained": TRAINED_SKLEARN_VERSION or sklearn.__version__,
        "compat_shim_active": bool(
            TRAINED_SKLEARN_VERSION and TRAINED_SKLEARN_VERSION != sklearn.__version__
        ),
    }


METADATA = build_metadata()


class ListingInput(BaseModel):
    neighbourhood_group: Optional[str] = Field(default=None)
    neighbourhood: Optional[str] = Field(default=None)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    price: Optional[float] = Field(default=None, ge=0, le=100000)
    minimum_nights: Optional[float] = Field(default=None, ge=0, le=3650)
    number_of_reviews: Optional[float] = Field(default=None, ge=0, le=100000)
    reviews_per_month: Optional[float] = Field(default=None, ge=0, le=1000)
    calculated_host_listings_count: Optional[float] = Field(default=None, ge=0, le=10000)
    availability_365: Optional[float] = Field(default=None, ge=0, le=365)


class BatchRequest(BaseModel):
    rows: list[ListingInput] = Field(min_length=1, max_length=2000)


def _confidence_tier(top_prob: float) -> str:
    if top_prob >= 0.75:
        return "High"
    if top_prob >= 0.55:
        return "Moderate"
    return "Close call"


def _rows_to_dataframe(rows: list[ListingInput]) -> pd.DataFrame:
    records = []
    for row in rows:
        data = row.model_dump()
        record = {}
        for col in FEATURE_ORDER:
            val = data.get(col)
            if col in NUMERICAL_FEATURES:
                record[col] = np.nan if val is None else float(val)
            else:
                cleaned = val.strip() if isinstance(val, str) else val
                record[col] = None if (cleaned is None or cleaned == "") else cleaned
        records.append(record)
    return pd.DataFrame(records, columns=FEATURE_ORDER)


app = FastAPI(title="Room Type Predictor", version="1.0.0")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "model": MODEL_PATH.name}


@app.get("/api/metadata")
def get_metadata() -> dict[str, Any]:
    return METADATA


@app.post("/api/predict")
def predict_single(listing: ListingInput) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        df = _rows_to_dataframe([listing])
        pred = str(MODEL.predict(df)[0])
        probs_raw = MODEL.predict_proba(df)[0]
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {exc}") from exc

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
    classes = [str(c) for c in MODEL.classes_]
    probabilities = sorted(
        [
            {"label": cls, "probability": round(float(p), 4)}
            for cls, p in zip(classes, probs_raw)
        ],
        key=lambda item: item["probability"],
        reverse=True,
    )
    top_prob = probabilities[0]["probability"]
    margin = (
        round(probabilities[0]["probability"] - probabilities[1]["probability"], 4)
        if len(probabilities) > 1
        else 1.0
    )

    return {
        "prediction": pred,
        "confidence": top_prob,
        "confidence_tier": _confidence_tier(top_prob),
        "margin": margin,
        "probabilities": probabilities,
        "latency_ms": elapsed_ms,
        "used_defaults": [
            col
            for col in FEATURE_ORDER
            if getattr(listing, col) is None
            or (isinstance(getattr(listing, col), str) and not getattr(listing, col).strip())
        ],
    }


@app.post("/api/predict-batch")
def predict_batch(payload: BatchRequest) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        df = _rows_to_dataframe(payload.rows)
        preds = [str(p) for p in MODEL.predict(df)]
        probs_all = MODEL.predict_proba(df)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Batch prediction failed: {exc}") from exc

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
    classes = [str(c) for c in MODEL.classes_]

    results = []
    counts: dict[str, int] = {c: 0 for c in classes}
    for idx, (pred, prob_vec) in enumerate(zip(preds, probs_all)):
        counts[pred] = counts.get(pred, 0) + 1
        prob_map = {cls: round(float(p), 4) for cls, p in zip(classes, prob_vec)}
        top_prob = max(prob_map.values())
        results.append(
            {
                "row": idx + 1,
                "prediction": pred,
                "confidence": top_prob,
                "confidence_tier": _confidence_tier(top_prob),
                "probabilities": prob_map,
                "input": payload.rows[idx].model_dump(),
            }
        )

    return {
        "total": len(results),
        "counts": counts,
        "latency_ms": elapsed_ms,
        "results": results,
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    host = os.environ.get("HOST", "127.0.0.1")
    print(f"\n  Room Type Predictor UI running at http://{host}:{port}\n")
    uvicorn.run(app, host=host, port=port)
