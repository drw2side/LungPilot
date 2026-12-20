"""Synthetic chest CT (NIfTI-1, int16 HU) built from the bundled BronchSim airway and the 3 synthetic nodules."""
import gzip, json, struct, sys, urllib.request
import numpy as np

root, out = sys.argv[1], sys.argv[2]
sim = json.load(open(f"{root}/sim/airway_graph_mm.json"))
nod = json.load(urllib.request.urlopen("http://localhost:8001/nodules"))
pts = np.array([c["p"] + [c["r"]] for b in sim["branches"] for c in b["centerline"]])
VOX = 2.0
cx = 0.5 * (pts[:, 0].min() + pts[:, 0].max())
# volume box in graph mm (LPS-like: +x left, +y posterior, +z superior)
x0, x1 = cx - 165, cx + 165
y0, y1 = pts[:, 1].min() - 75, pts[:, 1].max() + 75
z0, z1 = pts[:, 2].min() - 70, pts[:, 2].max() + 15
nx, ny, nz = [int(round((b - a) / VOX)) for a, b in ((x0, x1), (y0, y1), (z0, z1))]
X, Y, Z = np.meshgrid(x0 + VOX * np.arange(nx), y0 + VOX * np.arange(ny), z0 + VOX * np.arange(nz), indexing="ij")
rng = np.random.default_rng(7)
vol = np.full((nx, ny, nz), -1000.0, np.float32)
cy = 0.5 * (y0 + y1)
body = ((X - cx) / 155) ** 2 + ((Y - cy) / 115) ** 2 <= 1
vol[body] = 35
lz0, lz1 = pts[:, 2].min() - 60, pts[:, 2].max() - 25   # lung top below the upper trachea
for side in (-1, 1):
    lx = cx + side * 75
    t = np.clip((Z - lz0) / (lz1 - lz0), 0, 1)          # lungs narrow toward the apex
    rx, ry = 62 * (1 - 0.45 * t ** 2), 85 * (1 - 0.45 * t ** 2)
    lung = (((X - lx) / rx) ** 2 + ((Y - cy) / ry) ** 2 <= 1) & (Z >= lz0) & (Z <= lz1)
    vol[lung] = -860
spine = ((X - cx) ** 2 + (Y - (cy + 80)) ** 2 <= 18 ** 2)
vol[spine & body] = 650
for p in pts:   # airway wall then lumen
    d2 = (X - p[0]) ** 2 + (Y - p[1]) ** 2 + (Z - p[2]) ** 2
    vol[(d2 <= (p[3] + 1.6) ** 2) & (vol < 0) & (vol > -999)] = 80
for p in pts:
    d2 = (X - p[0]) ** 2 + (Y - p[1]) ** 2 + (Z - p[2]) ** 2
    vol[d2 <= p[3] ** 2] = -1000
for n in nod:   # solid nodules
    c = n["position"]
    vol[(X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2 <= (n["size_mm"] / 2) ** 2] = 30
vol += rng.normal(0, 12, vol.shape).astype(np.float32)
vol = np.clip(vol, -1024, 3000).astype("<i2")

# NIfTI-1 header; world = RAS, so flip x and y of the graph's LPS-like axes
hdr = bytearray(348)
struct.pack_into("<i", hdr, 0, 348)
struct.pack_into("<8h", hdr, 40, 3, nx, ny, nz, 1, 1, 1, 1)
struct.pack_into("<hh", hdr, 70, 4, 16)                    # datatype int16, bitpix
struct.pack_into("<8f", hdr, 76, 1, VOX, VOX, VOX, 0, 0, 0, 0)
struct.pack_into("<f", hdr, 108, 352)                      # vox_offset
struct.pack_into("<ff", hdr, 112, 1, 0)                    # scl_slope, scl_inter
struct.pack_into("<B", hdr, 123, 2 | 8)                    # mm, sec
desc = b"LungPilot synthetic chest CT (BronchSim airway)"
hdr[148:148 + len(desc)] = desc
struct.pack_into("<hh", hdr, 252, 0, 1)                    # qform 0, sform scanner
struct.pack_into("<4f", hdr, 280, -VOX, 0, 0, -x0)
struct.pack_into("<4f", hdr, 296, 0, -VOX, 0, -y0)
struct.pack_into("<4f", hdr, 312, 0, 0, VOX, z0)
hdr[344:348] = b"n+1\0"
data = bytes(hdr) + b"\0" * 4 + vol.tobytes(order="F")
with gzip.open(out, "wb", compresslevel=9) as f:
    f.write(data)
print(out, (nx, ny, nz), f"{len(data)/1e6:.1f} MB raw")
