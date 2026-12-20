"""Try one frame against a built index:  python -m lungloc.query INDEX_DIR IMAGE"""

from __future__ import annotations

import argparse
import json

from PIL import Image

from .encoder import DinoV2Encoder
from .index import ReferenceIndex
from .localizer import Localizer


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("index", help="directory written by lungloc.build_index")
    parser.add_argument("image", help="frame to localize")
    parser.add_argument("--device", default=None)
    args = parser.parse_args()

    localizer = Localizer(ReferenceIndex.load(args.index), DinoV2Encoder(args.device))
    with Image.open(args.image) as im:
        result = localizer.observe(im.convert("RGB"))
    print(json.dumps(result.to_dict(), indent=2))


if __name__ == "__main__":
    main()
