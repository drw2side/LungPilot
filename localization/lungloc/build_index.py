"""Build the reference index:  python -m lungloc.build_index ALBUM_DIR OUT_DIR"""

from __future__ import annotations

import argparse

from .encoder import DinoV2Encoder
from .index import build_index


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("album", help="simulator album folder (or its views.jsonl)")
    parser.add_argument("out", help="directory to write the index into")
    parser.add_argument("--device", default=None, help="cuda, mps or cpu (default: best available)")
    parser.add_argument("--batch-size", type=int, default=32)
    args = parser.parse_args()

    encoder = DinoV2Encoder(args.device)
    index = build_index(args.album, encoder, args.batch_size)
    index.save(args.out)
    branches = {v.branch_id for v in index.viewpoints}
    print(f"indexed {len(index)} viewpoints across {len(branches)} branches on {encoder.device} -> {args.out}")


if __name__ == "__main__":
    main()
