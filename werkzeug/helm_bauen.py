"""FOXWERK · Helm-System FW-H1: echte, druckbare Teile um das Visier MK I.
Erzeugt je Teil eine wasserdichte STL (mm) und Schnittlagen für die Anzeige im Werkgerät.
Koordinaten wie das Visier: Ursprung = Mitte des Visier-Hüllquaders, x rechts, y oben, z nach vorn.
Aufruf: python3 helm_bauen.py <site-ordner>"""
import sys, json, numpy as np, trimesh
from skimage import measure
from scipy.ndimage import map_coordinates
import fast_simplification

SITE = sys.argv[1]
H = 1.25                                   # Rasterweite in mm
x = np.arange(-138, 138 + H, H, dtype=np.float32); y = np.arange(-92, 300 + H, H, dtype=np.float32); z = np.arange(-262, 84 + H, H, dtype=np.float32)
X, Y, Z = np.meshgrid(x, y, z, indexing='ij', sparse=True)
C = np.array([0, 45, -70], np.float32); R = np.array([104, 135, 122], np.float32); WAND = 4.0; FUGE = 0.6

def ell(off=0.0):
    r = R + off
    px, py, pz = (X - C[0]), (Y - C[1]), (Z - C[2])
    k0 = np.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2)
    k1 = np.sqrt((px / r[0] ** 2) ** 2 + (py / r[1] ** 2) ** 2 + (pz / r[2] ** 2) ** 2) + 1e-9
    return (k0 * (k0 - 1) / k1).astype(np.float32)
def und(*a):
    r = a[0]
    for b in a[1:]: r = np.maximum(r, b)
    return r
def oder(*a):
    r = a[0]
    for b in a[1:]: r = np.minimum(r, b)
    return r
def sm(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
voll = lambda a: np.broadcast_to(a, (len(x), len(y), len(z))).astype(np.float32)

E0, EI = ell(0), ell(-WAND)
schale_roh = und(E0, -EI)
YC = 35 + 70 * sm((Z + 110) / 90)                      # Unterkante der Kuppel: vorn an der Visier-Oberkante, hinten tiefer
# Hinterkante des Visiers z(y) (aus daten/visier.json gemessen)
ZR = np.interp(Y, [-110, -78, -47, -16, 16, 47, 78, 110], [28.9, 20.8, 15.8, -0.3, -19.5, -30.0, -13.2, -15.5]).astype(np.float32)
NACKEN_Z = -95.0; UNTEN = -75.0

teile = {}
# ── H1 Kuppel: Schale mit Ringspant, Stirnschirm und Längsträger
kuppel = und(schale_roh, YC - Y)
ring = und(ell(2.5), -EI, YC - Y, Y - (YC + 12))
schirm = und(ell(7.0), -EI, YC - Y, Y - (YC + 15), -(Z + 22), np.abs(X) - 84)
traeger = und(ell(2.5), -EI, np.abs(X) - 13, YC - Y)
teile['h1'] = dict(name='FW-H1 Kuppel', feld=oder(kuppel, ring, schirm, traeger), schale=True)
# ── W1 Wangenplatten mit Lagernabe (rechts; links gespiegelt)
rr = np.sqrt((Y - 36) ** 2 + (Z + 62) ** 2)
def wange(seite):
    sx = X * seite
    platte = und(schale_roh, Y - (YC - FUGE), UNTEN - Y, Z - (ZR - FUGE), (NACKEN_Z + FUGE) - Z, 20 - sx)
    kante = und(ell(2.0), -EI, Y - (YC - FUGE), UNTEN - Y, Z - (ZR - FUGE), (ZR - 9) - Z, 20 - sx)       # Falz zum Visier
    nabe = und(rr - 24, ell(7.0), -EI, 20 - sx)
    rille = und(np.abs(rr - 15.5) - 1.3, -ell(5.0))
    kern = und(rr - 6.5, -ell(4.0))
    return und(oder(platte, kante, nabe), -rille, -kern)
teile['w1'] = dict(name='Wangenplatte A', feld=oder(wange(1), wange(-1)), schale=True, stl={'w1_rechts': wange(1), 'w1_links': wange(-1)})
# ── L3 Nackenschutz: drei überlappende Lamellen
def lamelle(off, oben, unten, off_vor=None):
    aussen, innen = ell(off), ell(off - WAND)
    band = und(aussen, -innen, Y - oben, unten - Y, Z - (NACKEN_Z - FUGE))
    if off_vor is not None:                                   # Steg: verbindet mit der Lamelle darüber
        steg = und(aussen, -ell(off_vor - WAND), Y - oben, (oben - 8) - Y, Z - (NACKEN_Z - FUGE))
        band = oder(band, steg)
    return band
teile['l3'] = dict(name='Lamelle 3-fach', feld=oder(lamelle(0, YC - FUGE, 0), lamelle(3, 8, -38, 0), lamelle(6, -30, UNTEN, 3)), schale=True)
# ── KA Kamm: Gitterfinne auf dem Längsträger
TH = np.arctan2(Y - C[1], -(Z - C[2]))                       # Winkel in der Mittelebene: 0 = hinten, 90° = oben
hoehe = 6 + 24 * sm((TH - 0.55) / 0.5) * sm((2.55 - TH) / 0.6)
EH = ell(0); k0h = None
def ell_var(off):                                            # Ellipsoid mit ortsabhängigem Aufmaß (Näherung über das Grundfeld)
    return (E0 - off).astype(np.float32)
finne = und(np.abs(X) - 3.6, ell_var(hoehe), -ell(2.5 - 0.6), 0.5 - TH, TH - 2.6)
fuss = und(np.abs(X) - 9, ell(6.0), -ell(2.5), 0.5 - TH, TH - 2.6)
loecher = None
for th in np.arange(0.95, 2.3, 0.27):
    my = C[1] + (R[1] + 15) * np.sin(th); mz = C[2] - (R[2] + 15) * np.cos(th)
    l = np.sqrt((Y - my) ** 2 + (Z - mz) ** 2) - 6.5
    loecher = l if loecher is None else np.minimum(loecher, l)
teile['kamm'] = dict(name='Kamm', feld=oder(und(finne, -voll(loecher)), fuss), schale=False)
# ── AN Antenne: Fuß rechts hinten, Stab
fp = np.array([62.0, 0, -128.0]); t = 1 - ((fp[0] - C[0]) / R[0]) ** 2 - ((fp[2] - C[2]) / R[2]) ** 2; fp[1] = C[1] + R[1] * np.sqrt(t)
ri = np.array([0.12, 0.9, -0.42]); ri /= np.linalg.norm(ri)
def kapsel(a, b, r):
    ab = b - a; L2 = float(ab @ ab)
    tt = np.clip(((X - a[0]) * ab[0] + (Y - a[1]) * ab[1] + (Z - a[2]) * ab[2]) / L2, 0, 1)
    return np.sqrt((X - a[0] - ab[0] * tt) ** 2 + (Y - a[1] - ab[1] * tt) ** 2 + (Z - a[2] - ab[2] * tt) ** 2) - r
sockel = und(np.sqrt((X - fp[0]) ** 2 + (Y - fp[1]) ** 2 + (Z - fp[2]) ** 2) - 15, -ell(-0.6 + 0.6), ell(11.0))
stab = kapsel(fp + ri * 4, fp + ri * 118, 2.8); kopf = kapsel(fp + ri * 112, fp + ri * 122, 4.6); manschette = kapsel(fp + ri * 8, fp + ri * 22, 5.2)
teile['antenne'] = dict(name='Antenne', feld=oder(sockel, stab, kopf, manschette), schale=False)
# ── OH Ohrmodul: Aufsatz auf beide Lagernaben
def ohr(seite):
    sx = X * seite
    topf = und(rr - 29, ell(20.0), -ell(7.0 + FUGE), 20 - sx)
    stutzen = und(np.sqrt((Y - 58) ** 2 + (Z + 76) ** 2) - 8, ell(30.0), -ell(10.0), 20 - sx)
    return oder(topf, stutzen)
teile['ohr'] = dict(name='Ohrmodul', feld=oder(ohr(1), ohr(-1)), schale=False, stl={'ohr_rechts': ohr(1), 'ohr_links': ohr(-1)})

def netz(feld, ziel=45000):
    v, f, _, _ = measure.marching_cubes(np.ascontiguousarray(feld), level=0.0, spacing=(H, H, H))
    v += np.array([x[0], y[0], z[0]])
    m = trimesh.Trimesh(v, f, process=True)
    if m.volume < 0: m.invert()
    teile_ = m.split(only_watertight=False)
    if len(teile_) > 1:                                      # Krümel entfernen
        gross = max(t.volume for t in teile_); m = trimesh.util.concatenate([t for t in teile_ if t.volume > gross * 0.02])
    if len(m.faces) > ziel:
        v2, f2 = fast_simplification.simplify(m.vertices.astype(np.float32), m.faces, target_count=ziel)
        m2 = trimesh.Trimesh(v2, f2, process=True)
        if m2.is_watertight: m = m2
    return m

def lagen(feld, schale, schritt=3.5):
    """Schnittlinien je Höhe; bei Schalen nur die Außenhaut (Innenwand würde durchscheinen)."""
    aus = []
    ys = np.arange(np.ceil(y[0] / schritt) * schritt, y[-1], schritt)
    for yy in ys:
        j = (yy - y[0]) / H; j0 = int(np.floor(j)); a = j - j0
        if j0 + 1 >= len(y): break
        s2 = feld[:, j0, :] * (1 - a) + feld[:, j0 + 1, :] * a
        if s2.min() > 0: continue
        linien = []
        for c in measure.find_contours(s2, 0.0):
            px = x[0] + c[:, 0] * H; pz = z[0] + c[:, 1] * H
            halten = np.ones(len(c), bool)
            if schale:
                rx, rz = px - C[0], pz - C[2]; n = np.hypot(rx, rz) + 1e-6
                qx = (px + rx / n * 2.2 - x[0]) / H; qz = (pz + rz / n * 2.2 - z[0]) / H
                halten = map_coordinates(s2, [qx, qz], order=1, mode='nearest') > 0
            start = None
            for i in range(len(c) + 1):
                ok = i < len(c) and halten[i]
                if ok and start is None: start = i
                if (not ok) and start is not None:
                    if i - start >= 4:
                        pts = np.stack([px[start:i], pz[start:i]], 1)
                        pts = vereinfachen(pts, 0.35)
                        linien.append({'t': 0, 'p': [int(round(v * 10)) for v in pts.ravel()]})
                    start = None
        if linien: aus.append({'y': int(round(yy * 10)), 'z': linien})
    return aus

def vereinfachen(p, tol):
    from shapely.geometry import LineString
    return np.array(LineString(p).simplify(tol).coords)

FIL = 0.02405  # cm² Querschnitt 1,75 mm
bericht = {}; anzeige = {}
for kid, t in teile.items():
    feld = voll(t['feld'])
    stls = t.get('stl') or {kid: feld}
    vol = 0; dateien = []; dicht = True; mins = []; maxs = []
    for name, f in stls.items():
        m = netz(voll(f))
        dicht &= bool(m.is_watertight); vol += float(m.volume) / 1000
        mins.append(m.bounds[0]); maxs.append(m.bounds[1])
        pfad = f'modelle/fw-h1_{name}.stl'; m.export(f'{SITE}/{pfad}'); dateien.append(pfad)
        print(kid, name, 'Dreiecke', len(m.faces), 'dicht', m.is_watertight, 'Volumen cm³', round(m.volume / 1000, 1), 'Maße', np.round(m.extents, 1))
    mass = (np.max(maxs, 0) - np.min(mins, 0))
    bericht[kid] = dict(name=t['name'], masse=[round(float(v), 1) for v in mass], volumen=round(vol, 1), filament=int(round(vol / FIL / 100)), dicht=dicht, stl=dateien,
                        schichten=int(round(mass[1] / 0.2)), teile=len(stls))
    anzeige[kid] = [dict(lagen=lagen(voll(f), t['schale']), seite=(-1 if name.endswith('links') else 1 if name.endswith('rechts') else 0)) for name, f in stls.items()]
    print('   Lagen', [len(a['lagen']) for a in anzeige[kid]])
json.dump(dict(einheit='0,1 mm, Ursprung = Mitte des Visier-Hüllquaders; Lagen: [x, z]', norm='FW-H1', werkzeug='werkzeug/modelle/helm_bauen.py', kopf='KU 58', wand=WAND, teile=bericht, anzeige=anzeige),
          open(f'{SITE}/daten/helm.json', 'w'), separators=(',', ':'))
print('FERTIG')
