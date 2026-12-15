"""Offline rebuild for the small, dated Lichess sample. No PGN, player or game IDs are saved."""
import collections
import datetime
import hashlib
import io
import json
from pathlib import Path
import re
import time

import chess
import pyarrow.parquet as pq
import requests

REPO = 'Lichess/standard-chess-games'
REV = 'de4e636eddf568a9394cc01fb0b9e1da04a6babf'
MONTH = 'data/year=2025/month=09'
TARGET = Path('data/sources/rapid.json')
COLUMNS = ['Event', 'Site', 'WhiteElo', 'BlackElo', 'WhiteTitle', 'BlackTitle',
           'UTCDate', 'UTCTime', 'Termination', 'Result', 'movetext']
OUTCOMES = ('1-0', '1/2-1/2', '0-1')
BANDS = (1200, 1600, 2000)
PLIES = 16
GROUPS = 64
SOURCE = 'https://huggingface.co/datasets/' + REPO
session = requests.Session()


def fetch(url, start, stop, size):
    for attempt in range(4):
        try:
            with session.get(url, headers={'Range': f'bytes={start}-{stop - 1}'},
                             timeout=(15, 90), stream=True) as response:
                if response.status_code != 206 or response.headers.get('Content-Range') != f'bytes {start}-{stop - 1}/{size}':
                    raise ValueError(f'Expected a byte range, received HTTP {response.status_code}')
                content = response.content
                if len(content) != stop - start:
                    raise ValueError('Incomplete range')
                return content
        except (requests.RequestException, ValueError):
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))


class Slice(io.BytesIO):
    """Expose a contiguous group of rows at their absolute Parquet byte offsets."""
    def __init__(self, data, offset):
        super().__init__(data)
        self.offset = offset

    def tell(self):
        return self.offset + super().tell()

    def seek(self, pos, whence=0):
        if whence == 0:
            pos -= self.offset
        return super().seek(pos, whence) + self.offset


def load(file, first):
    size = file['size']
    url = SOURCE + '/resolve/' + REV + '/' + file['path']
    footer = fetch(url, size - 8_000_000, size, size)
    md = pq.read_metadata(io.BytesIO(b'PAR1' + footer))
    def offset(group):
        c = md.row_group(group).column(0)
        return c.dictionary_page_offset or c.data_page_offset
    begin, end = offset(first), offset(first + GROUPS)
    block = fetch(url, begin, end, size)
    reader = pq.ParquetFile(Slice(block, begin), metadata=md)
    info = {'file': file['path'], 'sha256': file['lfs']['oid'], 'firstGroup': first,
            'groups': GROUPS, 'sampleSha256': hashlib.sha256(block).hexdigest()}
    rows = reader.read_row_groups(list(range(first, first + GROUPS)), columns=COLUMNS)
    return info, rows


def key(board):
    return board.epd(en_passant='legal')


def main():
    url = 'https://huggingface.co/api/datasets/' + REPO + '/tree/' + REV + '/' + MONTH
    response = session.get(url, timeout=35)
    response.raise_for_status()
    files = sorted((f for f in response.json() if f['path'].endswith('.parquet')), key=lambda x: x['path'])
    assert len(files) == 62
    wanted = set(json.loads(Path('public/data/openings.json').read_text(encoding='utf8'))['positions'])
    for reply in ('Bc5', 'Be7'):
        position = chess.Board()
        for token in ('e4 e5 Nf3 Nc6 Bc4 ' + reply + ' Ng5').split():
            position.push_san(token)
        wanted.add(key(position))

    # Compute legal FEN including castling and capturable en passant. Compare identical
    # positions reached by different move orders, counting the first occurrence only.
    positions = {}
    for fen in wanted:
        board = chess.Board(fen)
        positions[board._transposition_key()] = fen
    totals = collections.Counter()
    sources, seen, counts = [], set(), collections.defaultdict(collections.Counter)
    for i in range(12):
        shard = ((2 * i + 1) * len(files)) // 24
        first = (137 + i * 379) % 1230
        info, table = load(files[shard], first)
        assert table.num_rows == 64000
        for batch in table.to_batches(1000):
            for row in batch.to_pylist():
                stamp = row['UTCDate'].isoformat() + 'T' + row['UTCTime'].isoformat() + 'Z'
                info['start'] = min(info.get('start', stamp), stamp)
                info['end'] = max(info.get('end', stamp), stamp)
                if row['Event'] != 'Rated Rapid game':
                    totals['otherEvent'] += 1
                    continue
                if row['Result'] not in OUTCOMES or row['Termination'] not in ('Normal', 'Time forfeit'):
                    totals['otherEnd'] += 1
                    continue
                if 'BOT' in (row['WhiteTitle'], row['BlackTitle']):
                    totals['bot'] += 1
                    continue
                ratings = row['WhiteElo'], row['BlackElo']
                if not all(isinstance(r, int) and r > 0 for r in ratings):
                    totals['invalidRating'] += 1
                    continue
                if not row['Site'] or row['Site'] in seen:
                    totals['duplicateOrMissingId'] += 1
                    continue
                seen.add(row['Site'])
                cleaned = re.sub(r'\{[^}]*\}|\d+\.+', ' ', row['movetext']).split()
                if not cleaned or cleaned[-1] != row['Result'] or len(cleaned) == 1:
                    totals['incomplete'] += 1
                    continue
                board, visited, events = chess.Board(), set(), []
                try:
                    for ply, token in enumerate(cleaned[:-1][:PLIES]):
                        fen = positions.get(board._transposition_key())
                        # Computer-annotated exports also append ?! or !! after the SAN.
                        move = board.push_san(token.rstrip('?!'))
                        if not move:
                            raise ValueError('null move')
                        if fen and fen not in visited:
                            visited.add(fen)
                            band = sum(ratings[ply % 2] >= cut for cut in BANDS)
                            events.append((fen, move.uci(), band))
                except ValueError:
                    totals['invalidLine'] += 1
                    continue
                for fen, uci, band in events:
                    counts[fen][uci, band, OUTCOMES.index(row['Result'])] += 1
                totals['accepted'] += 1
        sources.append(info)
        print(shard, info['start'], info['end'], dict(totals), flush=True)
    assert sum(totals.values()) == 768000 and totals['accepted'] > 20000
    snapshot = {}
    for fen, tally in sorted(counts.items()):
        if sum(tally.values()) < 200:
            continue
        snapshot[fen] = {uci: [tally[uci, band, outcome] for band in range(4) for outcome in range(3)]
                         for uci in sorted({event[0] for event in tally})}
    result = dict(source=SOURCE + '/tree/' + REV + '/' + MONTH, license='CC0-1.0',
                  collected=datetime.datetime.now(datetime.timezone.utc).date().isoformat(),
                  event='Rated Rapid game', plies=PLIES, bands=BANDS, totals=totals, sources=sources,
                  positions=snapshot)
    TARGET.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf8')
    print(len(snapshot), 'positions')


if __name__ == '__main__':
    main()
