"""Read the original monthly G.17 publications, not today's revised time series."""
import datetime as dt
import hashlib
import html
import json
import os
import re
import subprocess
import time
from pathlib import Path

root = Path(__file__).resolve().parents[2] / 'evaluation/g11/production'
os.umask(0o077)
root.mkdir(exist_ok=True, parents=True)
base = 'https://www.federalreserve.gov/releases/g17/'


def get(path):
    time.sleep(0.45)
    return subprocess.check_output(['curl', '-q', '-fsS', '--max-time', '15', base + path]).decode('utf-8-sig')


def clean(cell):
    return ' '.join(html.unescape(re.sub('<[^>]+>', '', cell)).split())


def parse(raw):
    table = next(t for t in raw.split('</table>') if 'Percent&nbsp;change' in t and 'Industrial&nbsp;production' in t)
    years = [clean(th) for th in re.findall(r'<th[^>]*rowspan=2[^>]*>(.*?)</th>', table, re.S | re.I) if 'to<br' in th.lower()]
    if not years:
        raise ValueError('no year interval')
    month = years[0].split()[0].lower().strip('.')[:3]
    result = {}
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', table, re.S | re.I):
        headers = re.findall(r'<th\b[^>]*>(.*?)</th>', row, re.S | re.I)
        data = re.findall(r'<td\b[^>]*>(.*?)</td>', row, re.S | re.I)
        if not headers or len(data) != 13:
            continue
        try:
            previous, latest, yearly = (float(clean(v)) for v in data[-3:])
        except ValueError:
            continue
        result[clean(headers[-1])] = [previous, latest, yearly]
    if not result:
        raise ValueError('no comparable data')
    return month, result


if __name__ == '__main__':
    dates = sorted(set(re.findall(r'href="(202[56]\d{4})/"', get(''))))
    for date in dates:
        if not '20251201' <= date < dt.date.today().strftime('%Y%m%d'):
            continue
        path = root / (date + '.json')
        if path.exists() and json.loads(path.read_text()).get('header_verified'):
            continue
        try:
            raw = get(date + '/')
            month, result = parse(raw)
            day = dt.datetime.strptime(date, '%Y%m%d').date().isoformat()
            previous = dt.date.fromisoformat(day).replace(day=1) - dt.timedelta(days=1)
            if previous.strftime('%b').lower() != month:
                raise ValueError('unusual month')
            if path.exists() and json.loads(path.read_text())['series'] != result:
                raise ValueError('revised data')
            info = dict(header_verified=True, day=day, url=base + date + '/', month=month, series=result,
                        observed=dt.datetime.now(dt.timezone.utc).isoformat(),
                        digest=hashlib.sha256(raw.encode()).hexdigest())
            path.write_text(json.dumps(info))
            print(day, month, len(result), flush=True)
        except (StopIteration, ValueError, TypeError, subprocess.CalledProcessError):
            print('GAP', date, flush=True)
