"""The only entry point the server should call with live frames."""

from __future__ import annotations

import numpy as np
from PIL import Image

from .encoder import Encoder
from .index import ReferenceIndex
from .retrieve import Result, retrieve


class Localizer:
    """Pixels in, ranked branch candidates out.

    It accepts only pixel data. It keeps no memory between frames, so there
    is nothing to clear when the camera is relocated and nothing that can
    leak the previous location. File paths are refused because a file name
    could give the answer away.
    """

    def __init__(self, index: ReferenceIndex, encoder: Encoder, **retrieve_options):
        self.index = index
        self.encoder = encoder
        self.retrieve_options = retrieve_options

    def embed(self, image: Image.Image | np.ndarray) -> np.ndarray:
        if isinstance(image, np.ndarray):
            if image.ndim != 3 or image.shape[2] != 3 or image.dtype != np.uint8:
                raise ValueError("array frames must be HxWx3 uint8 RGB")
            image = Image.fromarray(image)
        elif not isinstance(image, Image.Image):
            raise TypeError("frame must be a PIL image or an HxWx3 uint8 array, not a path")
        return self.encoder.encode([image])[0]

    def observe(self, image: Image.Image | np.ndarray) -> Result:
        return retrieve(self.embed(image), self.index, **self.retrieve_options)
