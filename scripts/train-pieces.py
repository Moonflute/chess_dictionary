"""Optional offline retraining: numpy, scipy, scikit-learn, node dependencies,
DejaVu Sans, DejaVu Sans Mono and Noto Sans Symbols 2. Run from repo root.
The shipped quantized classifier runs locally in a browser without Python.
"""
from pathlib import Path
from subprocess import check_output
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from sklearn.neural_network import MLPClassifier

rng = np.random.default_rng(45)
glyphs = np.frombuffer(check_output(['node', 'scripts/piece-glyphs.mjs']), dtype='u1')
glyphs = glyphs.reshape(-1, 12, 80, 80, 4) / 255
coords = np.mgrid[:20, :20] + .5
data, labels = [], []
for family in glyphs:
    for i, glyph in enumerate(family):
        y, x = np.where(glyph[:, :, 3] > .3)
        if not x.size:
            raise ValueError('missing glyph')
        center = np.array([y.min()+y.max(), x.min()+x.max()]) / 2
        for j in range(490):
            bg = rng.uniform(.42, 1)
            tile = np.full((20, 20), bg)
            if j % 12:
                h = rng.uniform(.52, .89) * (.82 if i % 6 == 5 else 1)
                size = np.array([h, h * rng.uniform(.84, 1.14)])
                off = np.array([rng.uniform(-1.1, 1.25), rng.uniform(-.7, .7)])
                indices = center[:,None,None] + (coords - 10 - off[:,None,None]) * (y.max()-y.min()+1) / (20*size[:,None,None])
                opacity = map_coordinates(glyph[:,:,3], indices, order=1)
                ink = map_coordinates(glyph[:,:,0], indices, order=1)
                tile = bg*(1-opacity) + ink*rng.uniform(bg,1) + (opacity-ink)*rng.uniform(0,.18)
            tile += rng.normal(0, rng.uniform(0,.055), tile.shape)
            if j%4 == 0:
                tile[rng.choice([0,-1]),:] *= rng.random()
            if j%3 == 0:
                tile[:,rng.choice([0,-1])] *= rng.random()
            tile = gaussian_filter(tile, rng.uniform(.06, .73))
            data.append(((bg-tile)/max(bg,.43)).ravel())
            labels.append(i+1 if j%12 else 0)
model = MLPClassifier(hidden_layer_sizes=(96,48), random_state=42, batch_size=128,
                      max_iter=60, early_stopping=True, n_iter_no_change=8, learning_rate_init=.002)
model.fit(np.array(data, dtype='f'), labels)
print('Synthetic validation score', model.best_validation_score_)
with Path('src/learning/pieces.bin').open('wb') as output:
    for weight, bias in zip(model.coefs_, model.intercepts_):
        block = np.vstack([weight, bias])
        factor = np.max(np.abs(block))/127
        output.write(np.array([factor], dtype='<f4').tobytes())
        output.write(np.round(block/factor).astype('i1').tobytes())
