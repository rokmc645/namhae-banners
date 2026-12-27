#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
남해한판 — 기상청 공식 예보 수집 스크립트 (표준 라이브러리만 사용)

  · 단기(1시간 단위 동네예보 RSS, 남해읍 X=77 Y=68 zone=4884025000)
        https://www.weather.go.kr/w/rss/dfs/hr1-forecast.do?zone=4884025000
  · 중기(4~10일 권역별 요약표, 경남권 stnId1=159 → '경남남서부' 행)
        https://www.weather.go.kr/w/forecast/overall/mid-term.do?stnId1=159&mIdx=2
  · 관측(AWS 남해 stn=295, 남해군 이동면 다정리 — 지난 12시간 강수량·체감온도·현재 기온)
        https://www.weather.go.kr/w/observation/land/aws-obs-data.do?db=MINDB_60M&stnId=295...
  · 일극값(AWS 남해 stn=295, 오늘 하루 일최저·일최고 → todayMin/todayMax)
        https://www.weather.go.kr/w/observation/land/aws-obs-data.do?db=DAYDB&stnId=295...

출력: hanpan/data/weather_kma.json
사용:
    python3 scripts/update_kma_weather.py
    python3 scripts/update_kma_weather.py --out hanpan/data/weather_kma.json
    python3 scripts/update_kma_weather.py --dry-run        # 파일을 쓰지 않고 요약만 출력
"""

import argparse
import io
import json
import os
import re
import sys
import time
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))

ZONE_CODE = '4884025000'
ZONE_NAME = '경상남도 남해군 남해읍'
ZONE_NX, ZONE_NY = 77, 68

SHORT_URL = 'https://www.weather.go.kr/w/rss/dfs/hr1-forecast.do?zone=%s' % ZONE_CODE
MID_URL = 'https://www.weather.go.kr/w/forecast/overall/mid-term.do?stnId1=159&mIdx=2'
MID_STN_ID = '159'
MID_REGION = '경남남서부'
MID_FALLBACK_REGION = '부산.울산.경상남도'
AWS_URL = ('https://www.weather.go.kr/w/observation/land/aws-obs-data.do'
           '?db=MINDB_60M&stnId=295&sidoCode=4800000000&sort=&config=')
AWS_DAY_URL = ('https://www.weather.go.kr/w/observation/land/aws-obs-data.do'
               '?db=DAYDB&stnId=295&sidoCode=4800000000&sort=&config=')
AWS_STN_ID = 295

UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/120.0 Safari/537.36')

DOW_KO = ['월', '화', '수', '목', '금', '토', '일']  # datetime.weekday() 0=월
# 우리 화면의 요일 인덱스는 일요일=0 (JS Date.getDay) → 아래 함수로 변환
def js_dow(d):
    return (d.weekday() + 1) % 7  # 일=0, 월=1, ... 토=6


def fetch(url, accept=None, retries=3, timeout=25):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={
                'User-Agent': UA,
                'Accept': accept or '*/*',
                'Accept-Language': 'ko-KR,ko;q=0.9',
                'Cache-Control': 'no-cache',
            })
            with urllib.request.urlopen(req, timeout=timeout) as res:
                raw = res.read()
                charset = res.headers.get_content_charset() or 'utf-8'
                return raw.decode(charset, errors='replace')
        except Exception as e:  # noqa: BLE001
            last = e
            if attempt + 1 < retries:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError('요청 실패: %s (%s)' % (url, last))


def to_float(v):
    if v is None:
        return None
    s = str(v).strip().replace(',', '')
    if s in ('', '-', '&nbsp;', 'null', 'None'):
        return None
    m = re.search(r'-?\d+(?:\.\d+)?', s)
    if not m:
        return None
    return float(m.group(0))


def to_int(v):
    f = to_float(v)
    return None if f is None else int(round(f))


def valid_temp(v):
    """기상청 결측값(-999.0 등)은 None."""
    if v is None:
        return None
    if v <= -900 or v >= 900:
        return None
    return round(v, 1)


# ────────────────────────── 단기예보 RSS ──────────────────────────
def parse_short(xml_text):
    root = ET.fromstring(xml_text)
    ch = root.find('channel')
    item = ch.find('item')
    desc = item.find('description')
    header = desc.find('header')
    tm = (header.findtext('tm') or '').strip()          # 예: 202612251100
    x = to_int(header.findtext('x'))
    y = to_int(header.findtext('y'))

    if len(tm) >= 12:
        base_dt = datetime(int(tm[0:4]), int(tm[4:6]), int(tm[6:8]),
                           int(tm[8:10]), int(tm[10:12]), tzinfo=KST)
    else:
        raise ValueError('단기예보 발표시각(tm)을 읽지 못했습니다: %r' % tm)
    pub_short = base_dt.strftime('%Y-%m-%d %H:%M')

    body = desc.find('body')
    datas = body.findall('data')
    if not datas:
        raise ValueError('단기예보 data 항목이 없습니다')

    hourly = []
    for d in datas:
        hour = to_int(d.findtext('hour'))
        day = to_int(d.findtext('day'))
        if hour is None or day is None:
            continue
        # day: 발표일 기준 0=오늘, 1.. = 다음날. hour: 1..24 (24 = 다음날 00:00)
        dt = base_dt.replace(hour=0, minute=0) + timedelta(days=day, hours=hour)
        pcp = to_float(d.findtext('pcp'))
        hourly.append({
            'time': dt.strftime('%Y-%m-%dT%H:00'),
            'hour': dt.hour,
            'dayIndex': day,
            'temp': valid_temp(to_float(d.findtext('temp'))),
            'pop': to_int(d.findtext('pop')),
            'pcp': pcp,
            'sno': to_float(d.findtext('sno')),
            'sky': to_int(d.findtext('sky')),
            'pty': to_int(d.findtext('pty')),
            'wf': (d.findtext('wfKor') or '').strip(),
            'ws': (lambda v: None if v is None else round(v, 1))(to_float(d.findtext('ws'))),
            'wd': (d.findtext('wdKor') or '').strip(),
            'reh': to_int(d.findtext('reh')),
            '_tmx': valid_temp(to_float(d.findtext('tmx'))),
            '_tmn': valid_temp(to_float(d.findtext('tmn'))),
        })
    if not hourly:
        raise ValueError('단기예보 시간별 항목이 비어 있습니다')

    # 날짜별 단기 일예보 (최저/최고·대표 하늘상태·최대 강수확률)
    #   주의: 기상청 day 값(0=오늘, 1..)으로 묶는다 — 시간의 날짜(hour 24=다음날 00:00)로 묶으면
    #   하루가 한 시간씩 밀린다.
    by_day = {}
    for h in hourly:
        by_day.setdefault(h['dayIndex'], []).append(h)

    short_daily = []
    for day_idx in sorted(by_day):
        rows = by_day[day_idx]
        d_date = (base_dt + timedelta(days=day_idx)).strftime('%Y-%m-%d')
        date = d_date
        tmx = next((r['_tmx'] for r in rows if r['_tmx'] is not None), None)
        tmn = next((r['_tmn'] for r in rows if r['_tmn'] is not None), None)
        temps = [r['temp'] for r in rows if r['temp'] is not None]
        lo_src, hi_src = 'tmn', 'tmx'
        if tmn is None and temps:
            tmn = min(temps)
            lo_src = 'hourly'
        if tmx is None and temps:
            tmx = max(temps)
            hi_src = 'hourly'
        pops = [r['pop'] for r in rows if r['pop'] is not None]
        pop = max(pops) if pops else None

        # 대표 하늘/강수: 낮 시간(06~17시) 우선 → 강수형태가 있으면 그 시간대, 없으면 하늘상태 최대
        day_rows = [r for r in rows if 6 <= r['hour'] <= 17] or rows
        wet = [r for r in rows if (r['pty'] or 0) > 0]
        if wet:
            rep = max(wet, key=lambda r: (r['pop'] if r['pop'] is not None else -1))
            pty = rep['pty']
            sky = rep['sky']
            wf = rep['wf']
        else:
            rep = max(day_rows, key=lambda r: (r['sky'] or 0, r['pop'] if r['pop'] is not None else -1))
            pty = 0
            sky = rep['sky']
            wf = rep['wf']

        d = datetime(int(date[0:4]), int(date[5:7]), int(date[8:10]), tzinfo=KST)
        short_daily.append({
            'date': date,
            'dow': js_dow(d),
            'source': 'short',
            'sky': sky,
            'skyText': wf,
            'pty': pty,
            'wf': wf,
            'pop': pop,
            'popText': None,
            'min': tmn,
            'max': tmx,
            'minNote': None if lo_src == 'tmn' else '단기예보 오늘 최저 미제공 → 남은 시간대 최저',
            'maxNote': None if hi_src == 'tmx' else '단기예보 최고 미제공 → 시간대 최고',
        })

    # 시간별에서 내부용 필드 제거
    for h in hourly:
        h.pop('_tmx', None)
        h.pop('_tmn', None)

    return {
        'pubDateShort': pub_short,
        'tm': tm,
        'nx': x, 'ny': y,
        'hourly': hourly,
        'daily': short_daily,
    }


# ────────────────────────── 중기예보 (권역별 요약표) ──────────────────────────
def strip_tags(s):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', s)).strip()


def parse_mid(html_text):
    # 발표시각: <p class="nr__summary-table-desc" ...>2026년 12월 24일 목요일 18:00 발표</p>
    m = re.search(r'nr__summary-table-desc[^>]*>\s*([^<]*발표)', html_text)
    pub_raw = strip_tags(m.group(1)) if m else ''
    pm = re.search(r'(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일.*?(\d{1,2}):(\d{2})', pub_raw)
    if not pm:
        raise ValueError('중기예보 발표시각을 읽지 못했습니다: %r' % pub_raw)
    pub_dt = datetime(int(pm.group(1)), int(pm.group(2)), int(pm.group(3)),
                      int(pm.group(4)), int(pm.group(5)), tzinfo=KST)
    pub_mid = pub_dt.strftime('%Y-%m-%d %H:%M')

    # 표 머리글 → 날짜별 열 묶음
    thead_m = re.search(r'<thead>(.*?)</thead>', html_text, re.S)
    if not thead_m:
        raise ValueError('중기예보 표 머리글(thead)이 없습니다')
    thead = thead_m.group(1)
    dates = []
    for cm in re.finditer(r'<th[^>]*scope="colgroup"[^>]*colspan="(\d+)"[^>]*>(.*?)</th>', thead, re.S):
        span = int(cm.group(1))
        label = strip_tags(cm.group(2))          # 예: 12.29(화)
        dm = re.search(r'(\d{1,2})\.(\d{1,2})', label)
        if not dm:
            continue
        mo, dd = int(dm.group(1)), int(dm.group(2))
        year = pub_dt.year
        if mo < pub_dt.month - 6:                 # 연말→연초 넘어갈 때
            year += 1
        d = datetime(year, mo, dd, tzinfo=KST)
        dates.append({'date': d.strftime('%Y-%m-%d'), 'span': span})
    if not dates:
        raise ValueError('중기예보 날짜 열을 읽지 못했습니다')

    # 지역 행 찾기: 경남남서부 → 없으면 부산.울산.경상남도(대표 행)
    rows = re.findall(r'<tr[^>]*class="(?:main|sub)"[^>]*>.*?</tr>', html_text, re.S)
    picked = None
    picked_region = None
    for want in (MID_REGION, MID_FALLBACK_REGION):
        for tr in rows:
            rn = re.search(r'<th[^>]*class="reg"[^>]*>(.*?)</th>', tr, re.S)
            if rn and strip_tags(rn.group(1)) == want:
                picked = tr
                picked_region = want
                break
        if picked:
            break
    if picked is None:
        raise ValueError('중기예보 표에서 %s 행을 찾지 못했습니다' % MID_REGION)

    cells = re.findall(r'<td[^>]*>(.*?)</td>', picked, re.S)
    if len(cells) < sum(x['span'] for x in dates):
        raise ValueError('중기예보 셀 수가 날짜 열 수보다 적습니다: %d' % len(cells))

    pop_rank = {'거의없음': 0, '조금': 1, '보통': 2, '높음': 3}
    sky_rank = {'맑음': 1, '구름조금': 2, '구름많음': 3, '구름': 3, '흐림': 4}

    def sky_to_code(text):
        t = (text or '').strip()
        if '비' in t or '소나기' in t or '눈' in t:
            return None
        if t in sky_rank:
            return sky_rank[t] if t != '구름' else 3
        return None

    def pty_from_text(text):
        t = (text or '').strip()
        if '소나기' in t:
            return 4
        if '비' in t and '눈' in t:
            return 2
        if '눈' in t:
            return 3
        if '비' in t:
            return 1
        return 0

    mid_daily = []
    pos = 0
    for col in dates:
        bucket = []
        for _ in range(col['span']):
            if pos < len(cells):
                bucket.append(cells[pos])
            pos += 1
        lo = hi = None
        best_sky = None
        best_precip = None
        best_cat = -1
        for c in bucket:
            sky_m = re.search(r'nr__cell-sky">([^<]*)', c)
            pr_m = re.search(r'nr__cell-precip">([^<]*)', c)
            sky_txt = (sky_m.group(1).strip() if sky_m else '')
            pr_txt = (pr_m.group(1).strip() if pr_m else '')
            t_m = re.search(r'title="(최[저고]기온)\s*:\s*(-?\d+(?:\.\d+)?)\s*℃', c)
            if t_m:
                if t_m.group(1) == '최저기온':
                    lo = float(t_m.group(2))
                else:
                    hi = float(t_m.group(2))
            cat = pop_rank.get(pr_txt, None)
            if cat is None:
                # 4단계가 아닌 다른 표기(예: 강수없음)면 0으로
                cat = 0 if ('없음' in pr_txt or pr_txt == '') else 1
            rank = (cat, sky_rank.get(sky_txt, 3 if ('비' in sky_txt or '눈' in sky_txt) else 1))
            if best_cat < 0 or rank > (best_cat, sky_rank.get(best_sky, 1)):
                best_cat = cat
                best_sky = sky_txt
                best_precip = pr_txt
        d = datetime(int(col['date'][0:4]), int(col['date'][5:7]), int(col['date'][8:10]), tzinfo=KST)
        mid_daily.append({
            'date': col['date'],
            'dow': js_dow(d),
            'source': 'mid',
            'sky': sky_to_code(best_sky),
            'skyText': best_sky,
            'pty': pty_from_text(best_sky),
            'wf': best_sky,
            'pop': None,                    # 중기예보는 확률 숫자 대신 4단계(거의없음/조금/보통/높음)
            'popText': best_precip,
            'min': lo,
            'max': hi,
            'minNote': None,
            'maxNote': None,
        })

    return {
        'pubDateMid': pub_mid,
        'region': picked_region,
        'dates': [x['date'] for x in dates],
        'daily': mid_daily,
    }


# ────────────────────────── AWS 관측 (남해, 지난 12시간 강수량) ──────────────────────────
def parse_aws(json_text):
    data = json.loads(json_text)
    items = data.get('items') or []
    it = None
    for row in items:
        if str(row.get('awsStnId')) == str(AWS_STN_ID):
            it = row
            break
    if it is None and items:
        it = items[0]
    if it is None:
        raise ValueError('AWS 관측 항목이 없습니다')

    tm_s = str(it.get('tm') or data.get('dataTm') or '')
    obs_time = None
    if len(tm_s) >= 12:
        obs_time = '%s-%s-%s %s:%s' % (tm_s[0:4], tm_s[4:6], tm_s[6:8], tm_s[8:10], tm_s[10:12])

    rain12 = to_float(it.get('awsPcpHr12'))
    rain1 = to_float(it.get('awsPcpHr1'))
    rain_day = to_float(it.get('awsPcpDay'))

    return {
        'station': '남해(%s)' % (it.get('awsAddr') or '남해군'),
        'stnId': str(it.get('awsStnId') or AWS_STN_ID),
        'time': obs_time,
        'temp': to_float(it.get('awsTmp')),
        'feelsLike': to_float(it.get('awsChillTmp')),
        'windSpeed': to_float(it.get('awsWs10')),
        'windDir': (it.get('awsWd10') or '').strip() or None,
        'gust': to_float(it.get('awsWss')),
        'humidity': to_int(it.get('awsReh')),
        'rainPast12h': None if rain12 is None else round(rain12, 1),
        'rain1h': None if rain1 is None else round(rain1, 1),
        'rainDay': None if rain_day is None else round(rain_day, 1),
        'precip': (it.get('awsPty') or '').strip() or None,
    }


def parse_aws_hourly_range(json_text, date_str):
    """AWS 납해(295) 60분 관측(MINDB_60M) items 에서 date_str(YYYY-MM-DD) 하루 관측 기온의 최저·최고.
    일극값(DAYDB)을 받지 못했을 때의 보완 근거 — 실제 관측값끼리 비교해 하루 중 유지·갱신한다."""
    data = json.loads(json_text)
    cdate = date_str.replace('-', '')
    temps = []
    for row in (data.get('items') or []):
        tm = str(row.get('tm') or '')
        if not tm.startswith(cdate):
            continue
        t = valid_temp(to_float(row.get('awsTmp')))
        if t is not None:
            temps.append(t)
    if not temps:
        return None, None
    return min(temps), max(temps)


def parse_aws_day(json_text):
    """AWS 남해(295) 일극값(DAYDB) — 날짜별 일최저·일최고와 그 시각.
    응답 items 는 하루 1건씩: tm=YYYYMMDD, awsTaMin(일 최저기온), awsTaMax(일 최고기온),
    awsTaMinTm / awsTaMaxTm(그 시각). 관측이 없으면 null."""
    data = json.loads(json_text)
    out = {}
    for row in (data.get('items') or []):
        tm = str(row.get('tm') or '').strip()
        if len(tm) != 8 or not tm.isdigit():
            continue
        d = '%s-%s-%s' % (tm[0:4], tm[4:6], tm[6:8])
        out[d] = {
            'date': d,
            'min': valid_temp(to_float(row.get('awsTaMin'))),
            'minTime': (row.get('awsTaMinTm') or '').strip() or None,
            'max': valid_temp(to_float(row.get('awsTaMax'))),
            'maxTime': (row.get('awsTaMaxTm') or '').strip() or None,
        }
    return out


# ────────────────────────── 조합 ──────────────────────────
SKY_TEXT = {1: '맑음', 2: '구름조금', 3: '구름많음', 4: '흐림'}
PTY_TEXT = {0: '없음', 1: '비', 2: '비/눈', 3: '눈', 4: '소나기',
            5: '빗방울', 6: '빗방울눈날림', 7: '눈날림'}


def build(now=None, prev=None):
    """prev: 직전 weather_kma.json 내용(dict) — 같은 날짜의 todayMin/todayMax 를 하루 중 이어 간다."""
    now = now or datetime.now(KST)
    today = now.date()
    today_str = today.strftime('%Y-%m-%d')

    warning = []

    short_text = fetch(SHORT_URL)
    short = parse_short(short_text)

    try:
        mid_html = fetch(MID_URL)
        mid = parse_mid(mid_html)
    except Exception as e:  # 중기 실패해도 단기로 계속
        warning.append('중기예보 수집 실패: %s' % e)
        mid = {'pubDateMid': None, 'region': None, 'dates': [], 'daily': []}

    aws_text = None
    try:
        aws_text = fetch(AWS_URL)
        obs = parse_aws(aws_text)
    except Exception as e:  # 관측 실패해도 예보로 계속
        warning.append('AWS 관측 수집 실패: %s' % e)
        obs = None

    hourly = short['hourly']

    # 가장 가까운(지금 이후 첫) 시간대 예보
    now_wall = now.strftime('%Y-%m-%dT%H')
    fc = None
    for h in hourly:
        if h['time'] >= now_wall:
            fc = h
            break
    if fc is None:
        fc = hourly[-1]

    # 오늘 일예보(최저/최고) — 오늘 날짜 행이 없으면(매일 23:00 발표분은 내일부터 시작) None 그대로 둔다.
    # 내일 행(short['daily'][0])으로 대체하면 내일 최고/최저가 오늘 todayMin·todayMax 로 섞인다.
    today_short = next((d for d in short['daily'] if d['date'] == today_str), None)

    # ── 오늘 하루 전체(00:00~23:59 KST) 최저·최고 ──────────────────────────────
    #  2026-12-27 회장님 지시: 저녁이 되면 단기예보의 '남은 시간대'만으로 오늘 최저·최고를 계산해
    #  '최저 1° / 최고 1°'처럼 하루 전체와 다른 값이 뜨던 문제를 고친다.
    #  ① 기상청 AWS 남해(295) 일극값(DAYDB)의 오늘 값 — 실제 관측 일최저·일최고
    #  ①-2 AWS 남해 60분 관측(MINDB_60M)의 오늘 관측 기온 최저·최고 — 일극값을 못 받을 때 보완
    #  ② 단기예보 오늘 tmn/tmx(발표시각에 따라 제공될 때만)
    #  ③ 기존 weather_kma.json 에 같은 날짜(todayDate)로 저장된 todayMin/todayMax — 하루 중 누적 유지
    #  ④ 현재 AWS 관측 기온
    #  최저는 가장 낮은 값, 최고는 가장 높은 값으로 하루 동안 유지·갱신한다.
    aws_days = {}
    try:
        aws_days = parse_aws_day(fetch(AWS_DAY_URL))
    except Exception as e:  # 일극값 실패해도 다른 근거로 계속
        warning.append('AWS 일극값 수집 실패: %s' % e)

    aws_day_today = aws_days.get(today_str) or {}
    prev_today = {}
    if isinstance(prev, dict) and prev.get('todayDate') == today_str:
        prev_today = {
            'min': valid_temp(to_float(prev.get('todayMin'))),
            'max': valid_temp(to_float(prev.get('todayMax'))),
            'minTime': (prev.get('todayRange') or {}).get('minTime'),
            'maxTime': (prev.get('todayRange') or {}).get('maxTime'),
        }

    hr_min = hr_max = None
    if aws_text:
        try:
            hr_min, hr_max = parse_aws_hourly_range(aws_text, today_str)
        except Exception:
            hr_min = hr_max = None

    tmn = today_short.get('min') if (today_short and today_short.get('minNote') is None) else None
    tmx = today_short.get('max') if (today_short and today_short.get('maxNote') is None) else None
    obs_temp = valid_temp(obs.get('temp')) if (obs and obs.get('temp') is not None) else None

    min_parts, max_parts = [], []       # 우선순위 순 (값, 출처, 시각)
    if aws_day_today.get('min') is not None:
        min_parts.append((aws_day_today['min'], 'aws-day', aws_day_today.get('minTime')))
    if aws_day_today.get('max') is not None:
        max_parts.append((aws_day_today['max'], 'aws-day', aws_day_today.get('maxTime')))
    if hr_min is not None:              # 60분 관측값으로 오늘 하루 최저·최고 보완
        min_parts.append((hr_min, 'aws-60m', None))
    if hr_max is not None:
        max_parts.append((hr_max, 'aws-60m', None))
    if tmn is not None:
        min_parts.append((valid_temp(tmn), 'kma-tmn', None))
    if tmx is not None:
        max_parts.append((valid_temp(tmx), 'kma-tmx', None))
    if prev_today.get('min') is not None:
        min_parts.append((prev_today['min'], 'prev', prev_today.get('minTime')))
    if prev_today.get('max') is not None:
        max_parts.append((prev_today['max'], 'prev', prev_today.get('maxTime')))
    if obs_temp is not None:
        min_parts.append((obs_temp, 'aws-obs', None))
        max_parts.append((obs_temp, 'aws-obs', None))
    if not min_parts and today_short:   # 최후 폴백(예전 동작): 예보의 남은 시간대 값
        if today_short.get('min') is not None:
            min_parts.append((today_short['min'], 'short-hourly', None))
    if not max_parts and today_short:
        if today_short.get('max') is not None:
            max_parts.append((today_short['max'], 'short-hourly', None))

    def _pick(parts, want_min):
        vals = [p for p in parts if p[0] is not None]
        if not vals:
            return None, None, None
        best = (min if want_min else max)(p[0] for p in vals)
        for v, src, tm_ in vals:        # 같은 값이면 우선순위가 높은 출처를 쓴다
            if v == best:
                return best, src, tm_
        return best, None, None

    today_min, today_min_src, today_min_tm = _pick(min_parts, True)
    today_max, today_max_src, today_max_tm = _pick(max_parts, False)
    today_range = {
        'date': today_str,
        'min': today_min, 'minSource': today_min_src, 'minTime': today_min_tm,
        'max': today_max, 'maxSource': today_max_src, 'maxTime': today_max_tm,
        'note': '오늘 하루 전체(00:00~23:59 KST) 최저·최고 — 기상청 AWS 남해(295) 일극값 우선, '
                '없으면 단기예보 tmn/tmx·같은 날짜 기존 저장값·현재 AWS 관측 기온과 비교해 하루 중 유지·갱신',
    }

    # 지난 12시간 강수량 (AWS 관측)
    rain_past = None
    if obs and obs.get('rainPast12h') is not None:
        rain_past = {
            'mm': obs['rainPast12h'],
            'obsTime': obs.get('time'),
            'source': '기상청 AWS %s' % (obs.get('station') or '남해'),
        }

    # now: 관측(기온·체감·풍속·습도) + 예보(하늘·강수형태·확률)
    temps = {
        'obsTime': obs.get('time') if obs else None,
        'fcstTime': fc['time'],
        'temp': obs['temp'] if (obs and obs.get('temp') is not None) else fc['temp'],
        'feelsLike': obs.get('feelsLike') if obs else None,
        'windSpeed': obs['windSpeed'] if (obs and obs.get('windSpeed') is not None) else fc['ws'],
        'windDir': (obs.get('windDir') if obs else None) or fc['wd'],
        'gust': obs.get('gust') if obs else None,
        'humidity': obs.get('humidity') if obs else fc['reh'],
        'sky': fc['sky'],
        'skyText': SKY_TEXT.get(fc['sky'], fc['wf']),
        'pty': fc['pty'],
        'ptyText': PTY_TEXT.get(fc['pty'], ''),
        'wf': fc['wf'],
        'pop': fc['pop'],
        'pcp': fc['pcp'],
    }

    # daily: index 0 = 오늘, index 1..7 = 내일부터 7일 (단기 우선, 없으면 중기)
    short_by_date = {d['date']: d for d in short['daily']}
    mid_by_date = {d['date']: d for d in mid['daily']}
    daily = []
    for k in range(0, 8):
        dt = today + timedelta(days=k)
        ds = dt.strftime('%Y-%m-%d')
        row = short_by_date.get(ds) or mid_by_date.get(ds)
        if row is None:
            daily.append({
                'index': k, 'date': ds, 'dow': js_dow(dt), 'source': None,
                'sky': None, 'skyText': None, 'pty': None, 'wf': None,
                'pop': None, 'popText': None, 'min': None, 'max': None,
                'minNote': None, 'maxNote': None,
            })
        else:
            r = dict(row)
            r['index'] = k
            daily.append(r)

    # 오늘(index 0) 행도 하루 전체 최저·최고(todayMin·todayMax)로 맞춘다 — 남은 시간대 값으로 덮이지 않게
    if today_min is not None or today_max is not None:
        for r in daily:
            if r.get('date') == today_str:
                if today_min is not None:
                    r['min'] = today_min
                if today_max is not None:
                    r['max'] = today_max
                r['minNote'] = None
                r['maxNote'] = None
                r['minSource'] = today_min_src
                r['maxSource'] = today_max_src

    mid_note = None
    if mid.get('daily'):
        mid_note = '중기예보(%s~)는 기상청 %s 권역 값' % (
            mid['daily'][0]['date'][5:].replace('-', '.'),
            mid.get('region') or MID_REGION)
        if mid.get('region') != MID_REGION:
            mid_note += '(%s 대표값)' % (mid.get('region') or '')

    out = {
        'updatedAt': now.strftime('%Y-%m-%dT%H:%M:%S+09:00'),
        'source': '기상청',
        'sourceName': '기상청 날씨누리(weather.go.kr)',
        'zone': {'name': ZONE_NAME, 'code': ZONE_CODE, 'nx': short.get('nx'), 'ny': short.get('ny')},
        'pubDateShort': short['pubDateShort'],
        'pubDateMid': mid.get('pubDateMid'),
        'midTermNote': mid_note,
        'short': {'url': SHORT_URL, 'tm': short.get('tm'), 'pubDate': short['pubDateShort']},
        'mid': {
            'url': MID_URL, 'stnId': MID_STN_ID, 'region': mid.get('region'),
            'regionGroup': '부산·울산·경상남도', 'pubDate': mid.get('pubDateMid'),
            'dates': mid.get('dates'),
        },
        'obs': obs,
        'now': temps,
        'todayDate': today_str,
        'todayMin': today_min,
        'todayMax': today_max,
        'todayRange': today_range,
        'rainPast12h': rain_past,
        'hourly': hourly,
        'daily': daily,
        'notes': [
            '지난 12시간 강수량: 기상청 AWS 남해(남해군 이동면 다정리) 관측 awsPcpHr12',
            '중기예보(4~10일): 기상청 경남남서부 권역 대표값 — 남해군 별도 값이 아닌 권역 값',
            '오늘 최저·최고(todayMin·todayMax): 오늘 하루 전체(00:00~23:59 KST) 값 — 기상청 AWS 남해(295) '
            '일극값(일최저·일최고) 우선, 없으면 단기예보 tmn/tmx·기존 저장값(todayDate==오늘)·현재 AWS 관측 기온과 비교해 유지·갱신',
        ] + warning,
    }
    return out


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    default_out = os.path.abspath(os.path.join(here, '..', 'hanpan', 'data', 'weather_kma.json'))
    ap = argparse.ArgumentParser(description='남해한판 기상청 공식 날씨 JSON 갱신')
    ap.add_argument('--out', default=default_out)
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    out_path = os.path.abspath(args.out)
    prev = None
    if os.path.exists(out_path):
        try:
            with io.open(out_path, encoding='utf-8') as f:
                prev = json.load(f)
        except Exception:  # 기존 파일이 깨져 있어도 새 수집은 계속
            prev = None

    data = build(prev=prev)

    if args.dry_run:
        print(json.dumps({
            'updatedAt': data['updatedAt'],
            'pubDateShort': data['pubDateShort'],
            'pubDateMid': data['pubDateMid'],
            'midTermNote': data['midTermNote'],
            'now': data['now'],
            'todayDate': data['todayDate'],
            'todayMin': data['todayMin'],
            'todayMax': data['todayMax'],
            'todayRange': data['todayRange'],
            'rainPast12h': data['rainPast12h'],
            'daily': data['daily'],
            'warnings': [n for n in data['notes'] if '실패' in n],
        }, ensure_ascii=False, indent=2))
        return 0

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, indent=1) + '\n'

    old = None
    if os.path.exists(out_path):
        with io.open(out_path, encoding='utf-8') as f:
            old = f.read()

    if old == payload:
        print('변경 없음: %s' % out_path)
        return 0
    with io.open(out_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(payload)
    print('저장: %s (%d bytes)' % (out_path, len(payload.encode('utf-8'))))
    print('  단기 발표 %s · 중기 발표 %s · 관측 %s' % (
        data['pubDateShort'], data['pubDateMid'], (data.get('obs') or {}).get('time')))
    print('  오늘 하루 최저·최고: %s° / %s° (%s / %s)' % (
        data.get('todayMin'), data.get('todayMax'),
        (data.get('todayRange') or {}).get('minSource'), (data.get('todayRange') or {}).get('maxSource')))
    return 0


if __name__ == '__main__':
    sys.exit(main())
