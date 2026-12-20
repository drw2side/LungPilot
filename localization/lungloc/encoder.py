"""Image encoders. An encoder turns a list of RGB images into unit-length rows."""

from __future__ import annotations

from typing import Protocol, Sequence

import numpy as np
from PIL import Image

_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


class Encoder(Protocol):
    def encode(self, images: Sequence[Image.Image]) -> np.ndarray:
        """Return an (N, D) float32 array with L2-normalized rows."""


def l2_normalize(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float32)
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-12)


class DinoV2Encoder:
    """Frozen DINOv2 ViT-S/14. Uses the CLS token (384 numbers per image).

    The whole frame is resized to 224x224 with no cropping, so the full field
    of view is kept. Reference frames and query frames go through this same
    path, so they must come from the same camera settings.
    """

    size = 224

    def __init__(self, device: str | None = None):
        import torch

        self._torch = torch
        if device is None:
            if torch.cuda.is_available():
                device = "cuda"
            elif torch.backends.mps.is_available():
                device = "mps"
            else:
                device = "cpu"
        self.device = device
        model = torch.hub.load("facebookresearch/dinov2", "dinov2_vits14", trust_repo=True)
        self.model = model.eval().to(device)

    def _preprocess(self, image: Image.Image) -> np.ndarray:
        image = image.convert("RGB").resize((self.size, self.size), Image.Resampling.BICUBIC)
        x = np.asarray(image, dtype=np.float32) / 255.0
        return ((x - _MEAN) / _STD).transpose(2, 0, 1)

    def encode(self, images: Sequence[Image.Image]) -> np.ndarray:
        torch = self._torch
        batch = torch.from_numpy(np.stack([self._preprocess(im) for im in images]))
        with torch.inference_mode():
            out = self.model(batch.to(self.device))
        return l2_normalize(out.float().cpu().numpy())
