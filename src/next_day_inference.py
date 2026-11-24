"""Inference with the frozen AirAhead LightGBM release."""

import hashlib
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np


MODEL_DIR = Path(__file__).resolve().parents[1] / "models"
METADATA = json.loads((MODEL_DIR / "aqi_next_day_metadata.json").read_text(encoding="utf-8"))
RELEASE = METADATA["release"]
MODEL_PATH = MODEL_DIR / RELEASE["artifact"]
FEATURES = tuple(METADATA["features"])
SELECTED = METADATA["models"]["LightGBM-tuned"]


RESEARCH = json.loads((MODEL_DIR / "aqi_1_to_30_days_metadata.json").read_text(encoding="utf-8"))
DIRECT_PATH = MODEL_DIR / RESEARCH["model_file"]
CONTRACT = RESEARCH["contract"]
DIRECT_FEATURES = tuple(CONTRACT["ordered_features"])


class AQIModel:
    def __init__(self, path: Path = MODEL_PATH, *, direct=False):
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        self.direct = direct
        self.features = DIRECT_FEATURES if direct else FEATURES
        if digest != (RESEARCH if direct else RELEASE)["sha256"]:
            raise ValueError("LightGBM artifact checksum mismatch.")
        booster = lgb.Booster(model_file=str(path))
        if direct:
            valid = (
                booster.num_trees() == RESEARCH["num_boost_round"] == 1528
                and CONTRACT["dtype"] == "float32"
                and CONTRACT["horizons"] == list(range(1, 31))
                and not CONTRACT["weather_inputs"]
            )
        else:
            valid = (
                booster.num_trees() == SELECTED["trees"] == 1598
                and METADATA["dtype"] == "float32"
                and METADATA["reporting_delay_days"] == 0
                and METADATA["target"] == "aqi_next_day"
            )
        if not (
            valid
            and booster.num_feature() == len(self.features) == 45
            and tuple(booster.feature_name()) == self.features
            and booster.params.get("objective")
            == SELECTED["parameters"]["objective"]
            == "regression_l1"
        ):
            raise ValueError("LightGBM artifact differs from the selected model.")
        self.booster = booster

    def predict(self, names: tuple[str, ...], matrix: np.ndarray, *, threads=1) -> np.ndarray:
        """Return clipped, unrounded AQI. The column names must come from the input."""
        if tuple(names) != self.features:
            raise ValueError("Expected the frozen model's ordered features.")
        if not isinstance(matrix, np.ndarray) or matrix.dtype != METADATA["dtype"]:
            raise TypeError("Expected a float32 NumPy matrix.")
        if matrix.ndim != 2 or not len(matrix) or matrix.shape[1] != len(self.features):
            raise ValueError("Expected one or more rows with 45 columns.")
        if np.isinf(matrix).any() or np.isnan(matrix[:, 0]).any():
            raise ValueError("Inputs require issue-day AQI and cannot contain infinities.")
        if self.direct and not np.isin(matrix[:, -1], CONTRACT["horizons"]).all():
            raise ValueError("Expected an integer horizon from 1 to 30.")
        prediction = self.booster.predict(matrix, num_threads=threads)
        if prediction.shape != (len(matrix),) or not np.isfinite(prediction).all():
            raise ValueError("Expected one finite AQI estimate per row.")
        return np.maximum(prediction, 0, out=prediction)
