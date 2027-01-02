#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
남해한판 통합 찾기(검색) 색인 생성 — hanpan/data/search_index.json

· hanpan/ 안의 실제 데이터에서 자동으로 뽑는다.
  관광(tour PLACES·BARAEGIL) · 맛집(eat RESTAURANTS) · 숙소(stay STAYS)
  소식(wedding.html: 보물초 시세·경조사/행사·향우·군정공지·정부·지자체 공모사업(gov_grants.json)·해저터널·구인·취미)
  뉴스(data/news_links.json) · 생활(data/life_data.json + 주요 섹션)
  교통(traffic.html 노선·주요 섹션) · 파크골프(parkgolf.html)
· 개인정보 보호: 경조사 연락처·계좌·전화번호는 절대 넣지 않는다.
  제목·분류·지역·핵심 키워드·이동 주소만 담는다.
· 금지어(직거래·수수료·남해 한 판·연중 고정/연중고정) 0건, 전화번호처럼 보이는 숫자 0건을 스스로 검사한다.

실행:  python3 scripts/build_search_index.py
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
HP = ROOT / "hanpan"
OUT = HP / "data" / "search_index.json"
VERSION = "hanpan-v244"
KST = timezone(timedelta(hours=9))
NOW = datetime.now(KST)
TODAY = NOW.date().isoformat()

FORBIDDEN = ["직거래", "수수료", "남해 한 판", "연중 고정", "연중고정"]
PHONE_RE = re.compile(r"(?<!\d)(?:0\d{1,2}-\d{3,4}-\d{4}|01\d-\d{3,4}-\d{4}|15\d{2}-\d{4})(?!\d)")

CAT_ORDER = ["tour", "eat", "stay", "local", "news", "life", "traffic", "parkgolf"]
CAT_LABEL = {
    "tour": "관광", "eat": "맛집", "stay": "숙소", "local": "소식",
    "news": "뉴스", "life": "생활", "traffic": "교통", "parkgolf": "파크골프",
}

WEEK_KO = ["일", "월", "화", "수", "목", "금", "토"]

items = []
seen = set()


def read(name: str) -> str:
    return (HP / name).read_text(encoding="utf-8")


def clean(s, maxlen: int | None = None) -> str:
    s = re.sub(r"[\x00-\x1f\x7f]", " ", str(s or ""))
    s = re.sub(r"\s+", " ", s).strip()
    if maxlen and len(s) > maxlen:
        s = s[:maxlen].rstrip() + "…"
    return s


def strip_lead_emoji(s: str) -> str:
    return re.sub(r"^[^\w가-힣]+", "", clean(s)).strip()


def js_json_var(text: str, var: str):
    marker = "var " + var + " = "
    i = text.index(marker) + len(marker)
    obj, _ = json.JSONDecoder().raw_decode(text[i:])
    return obj


def json_script(text: str, sid: str):
    m = re.search(
        r'<script id="%s" type="application/json">(.*?)</script>' % re.escape(sid),
        text, re.S,
    )
    return json.loads(m.group(1)) if m else []


def q(s: str) -> str:
    return quote(str(s), safe="")


def parse_kst_iso(s):
    if not isinstance(s, str) or not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KST)
    return dt


def event_alive(e) -> bool:
    """v241: wedding.html 과 같은 자동 만료 규칙 — 지난 행사(상주 해넘이·선소 떡국 등)는 색인에서 뺀다.
    · wedding: event_at(본식 +2시간) 지나면 제외, 없으면 ceremony_date·reception_date 기준
    · obituary: funeral_date 지나면 제외
    · event·special·hyangwoo: event_end_at 지나면 제외, 없으면 event_date 지나면 제외
    · always_open(로컬푸드 수요특가)은 기간 없이 늘 안내하므로 유지"""
    if not isinstance(e, dict) or e.get("redacted") is True:
        return False
    if e.get("always_open") is True:
        return True
    kind = e.get("kind")
    if kind == "wedding":
        ea = parse_kst_iso(e.get("event_at"))
        if ea is not None:
            return ea > NOW
        d = e.get("ceremony_date") or e.get("reception_date") or ""
        return bool(d) and str(d)[:10] >= TODAY
    if kind == "obituary":
        d = e.get("funeral_date") or ""
        return bool(d) and str(d)[:10] >= TODAY
    end = parse_kst_iso(e.get("event_end_at"))
    if end is not None:
        return end > NOW
    d = e.get("event_date") or ""
    return bool(d) and str(d)[:10] >= TODAY


def attr_alive(attrs: str) -> bool:
    """v241: 기사 태그의 만료 속성(data-expire·data-archive-until)이 지났으면 색인에서 뺀다."""
    for name in ("data-expire", "data-archive-until"):
        m = re.search(name + r'="([^"]+)"', attrs or "")
        if m:
            dt = parse_kst_iso(m.group(1))
            if dt is not None and NOW >= dt:
                return False
    return True


def add(cat: str, title: str, sub: str, kw: str, url: str, ext: bool = False) -> None:
    title = clean(title)
    if not title:
        return
    key = (cat, title, url)
    if key in seen:
        return
    seen.add(key)
    it = {
        "c": cat,
        "t": title,
        "s": clean(sub, 72),
        "k": clean(kw, 300),
        "u": url,
    }
    if ext:
        it["x"] = 1
    items.append(it)


# ───────────────────────── 1. 어디갈래? (관광 60 + 바래길 24) ─────────────────────────
tour_html = read("tour/index.html")
for p in js_json_var(tour_html, "PLACES"):
    kw = " ".join([
        "관광 관광지 여행 명소",
        p.get("searchName", ""),
        p.get("season", ""),
        p.get("category", ""),
        " ".join(p.get("extraCategories") or []),
        p.get("region", ""),
        p.get("summary", ""),
        " ".join(p.get("tags") or []),
    ])
    sub = "%s · %s" % (p.get("region", ""), p.get("category", ""))
    add("tour", p["name"], sub, kw, "tour/?q=" + q(p["name"]))

for c in js_json_var(tour_html, "BARAEGIL"):
    kw = " ".join([
        "관광 남해바래길 바래길 도보 트레킹 코스 걷기",
        c.get("code", ""), c.get("groupLabel", ""), c.get("region", ""),
        c.get("start", ""), c.get("end", ""),
        " ".join(c.get("via") or []),
        c.get("summary", ""), c.get("tips", ""),
        c.get("time", ""), c.get("diffLabel", ""),
    ])
    sub = "남해바래길 %s · %s · %s" % (
        c.get("code", ""), c.get("region", ""), c.get("dist") or (str(c.get("km", "")) + "km"))
    add("tour", c["name"], sub, kw, "tour/?tab=baraegil&q=" + q(c["name"]))

# ───────────────────────── 2. 뭐먹을래? (식당·카페 71) ─────────────────────────
eat_html = read("eat/index.html")
for r in js_json_var(eat_html, "RESTAURANTS"):
    is_cafe = r.get("category") == "카페"
    cat_label = "카페·베이커리" if is_cafe else r.get("category", "")
    menus = " ".join(m.get("name", "") for m in (r.get("menus") or []) if isinstance(m, dict))
    kw = " ".join([
        "맛집 식당 음식점",
        "카페 커피 베이커리" if is_cafe else "",
        r.get("category", ""), r.get("region", ""), r.get("subRegion", ""),
        " ".join(r.get("features") or []), " ".join(r.get("tags") or []),
        menus, r.get("description", ""), r.get("priceRange", ""),
    ])
    sub = "%s%s · %s" % (
        r.get("region", ""),
        (" " + r["subRegion"]) if r.get("subRegion") else "",
        cat_label,
    )
    add("eat", r["name"], sub, kw, "eat/?q=" + q(r["name"]))

# ───────────────────────── 3. 어디서 잘래? (숙소 28) ─────────────────────────
stay_html = read("stay/index.html")
for s in js_json_var(stay_html, "STAYS"):
    kw = " ".join([
        "숙소 숙박 펜션 호텔 리조트",
        s.get("region", ""), s.get("subRegion", ""),
        " ".join(s.get("features") or []), " ".join(s.get("extras") or []),
        " ".join(s.get("tags") or []), s.get("description", ""), s.get("priceText", ""),
    ])
    sub = "%s%s · %s" % (
        s.get("region", ""),
        (" " + s["subRegion"]) if s.get("subRegion") else "",
        " · ".join(s.get("features") or []),
    )
    add("stay", s["name"], sub, kw, "stay/?q=" + q(s["name"]))

# ───────────────────────── 4. 남해 우리동네 소식 (wedding.html) ─────────────────────────
wed = read("wedding.html")
KIND_LABEL = {
    "wedding": "결혼·피로연", "event": "연합회·체육행사", "hyangwoo": "향우회",
    "special": "특별행사·축제",
}
for e in json_script(wed, "weddingData"):
    if not event_alive(e):
        continue
    kind = KIND_LABEL.get(e.get("kind"), "소식")
    date = e.get("event_date") or e.get("ceremony_date") or ""
    venue = e.get("event_venue") or e.get("ceremony_venue") or e.get("venue") or ""
    region = e.get("region") or ""
    title = e.get("title") or "남해 소식"
    kw = " ".join(["소식 행사 우리동네 남해", kind, date, venue, region, title])
    if "김치" in title:
        kw += " 김치축제 김장축제 김치문화 나눔축제"
    if "해맞이" in title or "해넘이" in title:
        kw += " 해맞이 해넘이 일출 새해"
    if "로컬푸드" in title or "수요특가" in title:
        # v174: 외부 버튼 3개(남해몰·공식 인스타그램·실시간 CCTV) 제외에 맞춰 남해몰·enamhae.co.kr·온라인몰 키워드 뺌 · 연중무휴 유지
        kw += " 로컬푸드 수요특가 로컬프레시 로컬데이 직매장 먹깨비 당일배송 농어촌 기본소득 남해사랑상품권 연중무휴"
    sub = " · ".join([x for x in [date, kind, clean(venue, 34)] if x])
    url = "wedding.html#event-namhae-localfood-wed" if e.get("id") == "event-namhae-localfood-wed" else "wedding.html#sec-news"
    add("local", title, sub, kw, url)

for e in json_script(wed, "hyangwooData"):
    if not event_alive(e):
        continue
    org = e.get("org", "")
    date = e.get("event_date", "")
    venue = e.get("venue", "")
    addr = e.get("address", "")
    title = e.get("title") or "향우 소식"
    kw = " ".join(["소식 향우회 향우 " + org, date, venue, addr,
                   " ".join(e.get("badges") or []), e.get("scale", "")])
    sub = " · ".join([x for x in [date, org, venue] if x])
    add("local", title, sub, kw, "wedding.html#sec-hyangwoo")

# 메인 첫 페이지 「📰 남해 소식」 카드 (index.html news-card)
idx_html = read("index.html")
m_news = re.search(r'<section class="card news-card"[^>]*>(.*?)</section>', idx_html, re.S)
if m_news:
    for am in re.finditer(r'<article class="news-item"([^>]*)>(.*?)</article>', m_news.group(1), re.S):
        if not attr_alive(am.group(1)):
            continue
        art = am.group(2)
        tm = re.search(r'<h3 class="news-title">(.*?)</h3>', art, re.S)
        if not tm:
            continue
        ntitle = clean(re.sub(r"<[^>]+>", "", tm.group(1)).replace("&amp;", "&"))
        dm = re.search(r'<span class="news-date">(.*?)</span>', art, re.S)
        ndate = clean(re.sub(r"<[^>]+>", "", dm.group(1))) if dm else ""
        gm = re.search(r'<span class="news-tag[^"]*">(.*?)</span>', art, re.S)
        ntag = clean(re.sub(r"<[^>]+>", "", gm.group(1))) if gm else ""
        sm = re.search(r'<p class="news-summary">(.*?)</p>', art, re.S)
        nsum = clean(re.sub(r"<[^>]+>", "", sm.group(1)).replace("&amp;", "&")) if sm else ""
        nsum = PHONE_RE.sub(" ", nsum)
        kw = " ".join(["소식 남해 우리동네 첫페이지", ntag, ndate, ntitle, nsum])
        sub = " · ".join([x for x in ["남해 소식", ndate, ntag] if x])
        add("local", ntitle, sub, kw, "index.html")

# 보물초 시세
add(
    "local",
    "보물초 시세 — 남해 시금치 오늘 가격",
    "남해 우리동네 소식 · 가락·대전 도매시장 · 대형마트",
    "소식 보물초 시세 시금치 가격 시세표 경매 가락 대전 도매시장 마트 남해 시금치",
    "wedding.html#sec-price",
)
# 섹션 안내
add(
    "local",
    "경조사·모임·체육 — 남해 우리동네 소식",
    "결혼·피로연 · 부고 · 연합회 · 체육행사 · 향우 소식",
    "소식 경조사 결혼식 청첩장 부고 조사 모임 체육행사 연합회 향우회 축제 행사",
    "wedding.html#sec-news",
)
# 해저터널
tun = json.loads(read("data/tunnel_progress.json"))
add(
    "local",
    "남해~여수 해저터널 공사 진척률",
    "남해 우리동네 소식 · 공정률 %s · %s 기준" % (tun.get("progressLabel", ""), tun.get("updated", "")),
    " ".join([
        "소식 해저터널 남해 여수 국도77호선 서면 신덕 공사 공정률 진척률 터널 2031",
        tun.get("project", ""), tun.get("progressLabel", ""),
        "총사업비 %s" % (tun.get("budgetTotal", "") or ""),
        "%.2fkm" % float(tun.get("lengthMainKm") or 0),
    ]),
    "wedding.html#sec-tunnel",
)
# 군정공지
add(
    "local",
    "남해군 군정공지 — 공지·고시·지원사업",
    "남해군청 주요 공지·고시·지원사업",
    "소식 군정공지 공지 고시 남해군청 지원사업 보도자료 인사 발령",
    "wedding.html#sec-gov",
)
for m in re.finditer(r'<div class="ms-card" id="(gov-[^"]+)"[^>]*aria-label="([^"]*)"', wed):
    gid, aria = m.group(1), m.group(2)
    seg = wed[m.start():m.start() + 900]
    tm = re.search(r'<h3 class="ms-title">(.*?)</h3>', seg)
    gtitle = strip_lead_emoji(re.sub(r"<[^>]+>", "", tm.group(1))) if tm else clean(aria, 60)
    add("local", gtitle, "남해군 군정공지 · " + clean(aria, 46), "소식 군정공지 남해군 공지 " + aria, "wedding.html#" + gid)
# 정부·지자체 공모사업 (v184 — hanpan/data/gov_grants.json)
try:
    gg = json.loads(read("data/gov_grants.json"))
except Exception:
    gg = {"groups": []}
add(
    "local",
    "정부·지자체 공모사업 — 남해군 대상 국비·지원사업",
    "남해 우리동네 소식 · %s · %s" % (gg.get("cadence", "매일 오전 10시 갱신"), gg.get("updated_label", "")),
    "소식 공모사업 공모 정부지자체 정부 지자체 국비 지원사업 보조금 남해군 공고 마감 "
    + " ".join("%s %s" % (g.get("label_prefix", ""), g.get("label", "")) for g in gg.get("groups", [])),
    "wedding.html#sec-grants",
)
for g in gg.get("groups", []):
    for it in g.get("items", []):
        if not it.get("id") or not it.get("title"):
            continue
        kw = " ".join([
            "소식 공모사업 공모 정부 지자체 국비 지원사업 신청",
            g.get("label", ""),
            it.get("org", ""), it.get("title", ""), it.get("notice", ""),
            it.get("applicant", ""), it.get("support", ""),
            it.get("eligibility", ""), it.get("fit", ""),
        ])
        sub = " · ".join([x for x in ["정부·지자체 공모사업", it.get("org", ""), clean(it.get("period", ""), 40)] if x])
        add("local", it.get("title", ""), sub, kw, "wedding.html#" + it["id"])
# 구인·일손
add(
    "local",
    "구인·일손 — 남해 일자리·자원봉사 모집",
    "남해 지역 가게·농가·업체 구인 · 일손 · 봉사 모집",
    "소식 구인 구직 일손 일자리 알바 아르바이트 농사 일손 봉사 자원봉사 모집",
    "wedding.html#sec-jobs",
)
if NOW < datetime(2027, 1, 5, 15, 0, tzinfo=KST):
    add(
        "local",
        "남해 김치문화 나눔축제 자원봉사자 모집",
        "2027-01-05 (화) 09:30~15:00 · 창원대학교 남해캠퍼스 정문",
        "소식 김치 김장 축제 김치축제 자원봉사 봉사 모집 남해 김치문화 나눔축제",
        "wedding.html#jobVolKimchi",
    )
# 취미·동호회
add(
    "local",
    "취미·동호회 — 파크골프·축구·족구·음악동우회·댄스동우회",
    "남해 취미·동호인 게시판",
    "소식 취미 동호회 동우회 파크골프 축구 족구 음악동우회 댄스동우회 40대 50대 60대 게시판",
    "wedding.html#sec-hobby",
)
for t, kw in [
    ("파크골프 동호인 게시판", "취미 동호회 파크골프 게시판 108홀 모임"),
    ("축구 동호인 게시판 (40·50·60대)", "취미 동호회 축구 40대 50대 60대 친선 회원모집"),
    ("족구 동호인 게시판", "취미 동호회 족구 친선 회원모집"),
    ("음악동우회 동호인 게시판", "취미 동호회 음악동우회 음악 공연 회원모집"),
    ("댄스동우회 동호인 게시판", "취미 동호회 댄스동우회 댄스 공연 회원모집"),
]:
    add("local", t, "남해 우리동네 소식 · 취미·동호회", "소식 " + kw, "wedding.html#sec-hobby")
add(
    "local",
    "남해한판 자유 게시판 — 동호인·생활 이야기",
    "취미·동호인 실시간 자유 게시판",
    "소식 게시판 자유게시판 커뮤니티 글쓰기 동호인",
    "board.html",
)

# ───────────────────────── 5. 남해·농사 뉴스 ─────────────────────────
news_data = json.loads(read("data/news_links.json"))
NEWS_CAT = {"namhae": "남해군", "farm": "농사", "gov": "정부·경남도"}
add(
    "news",
    "남해·농사 뉴스 — 남해군·농사·정부·경남도 새 소식",
    "매일 06·12·18·00시 자동 갱신 · %s" % news_data.get("updated", ""),
    "뉴스 소식 기사 남해군 농사 정부 경남도 보물초 시금치 시금치축제",
    "news.html",
)
for it in news_data.get("items", []):
    cat_label = NEWS_CAT.get(it.get("cat"), "소식")
    add(
        "news", it.get("title", ""),
        "%s · %s · %s" % (cat_label, it.get("date", ""), it.get("source", "")),
        "뉴스 기사 " + " ".join([cat_label, it.get("summary", ""), it.get("source", "")]),
        it.get("url", "news.html"), ext=True,
    )

# ───────────────────────── 6. 생활·편의 ─────────────────────────
life = json.loads(read("data/life_data.json"))


def region_of(addr: str) -> str:
    m = re.match(r"^(남해읍|서면|이동면|삼동면|상주면|미조면|남면|창선면|설천면|고현면)", str(addr or ""))
    return m.group(1) if m else "남해군"


add("life", "병원·약국 — 응급실·당번약국·약국 19곳",
    "생활·편의 · 남해군 병원·약국·보건소",
    "생활 편의 병원 약국 응급실 응급의료기관 당번약국 공공심야약국 심야약국 휴일 약국 의원 치과 한의원 보건소 보건지소 보건진료소 진료",
    "life.html#med")
add("life", "공공심야약국 — 밤늦게 문 여는 약국",
    "생활·편의 · 남해읍 건강약국",
    "생활 편의 공공심야약국 심야약국 밤 약국 건강약국 휴일 약국",
    "life.html#med")
add("life", "토·일 당번약국 — 주말·공휴일 문 여는 약국",
    "생활·편의 · 남해군 당번약국 안내",
    "생활 편의 당번약국 주말 약국 토요일 일요일 공휴일 휴일 약국",
    "life.html#med")
for h in life.get("hospitals", []):
    add("life", h.get("name", ""),
        "생활·편의 · %s · 병원" % region_of(h.get("addr")),
        "생활 편의 병원 의료기관 " + " ".join(h.get("tags") or []),
        "life.html#med")
for p in life.get("pharmacies", []):
    add("life", p.get("name", ""),
        "생활·편의 · %s · 약국%s" % (region_of(p.get("addr")), (" · " + " ".join(p["tags"])) if p.get("tags") else ""),
        "생활 편의 약국 약 조제 당번약국 심야약국 " + " ".join(p.get("tags") or []),
        "life.html#med")
for p in life.get("clinics", []):
    add("life", p.get("name", ""),
        "생활·편의 · %s · 의원" % region_of(p.get("addr")),
        "생활 편의 병원 의원 진료 내과 외과 소아과 산부인과 이비인후과 안과 피부과 비뇨기과 정형외과 신경외과",
        "life.html#med")
for p in life.get("dental", []):
    add("life", p.get("name", ""),
        "생활·편의 · %s · 치과" % region_of(p.get("addr")),
        "생활 편의 치과 치과의원 임플란트 교정",
        "life.html#med")
for p in life.get("oriental", []):
    add("life", p.get("name", ""),
        "생활·편의 · %s · 한의원" % region_of(p.get("addr")),
        "생활 편의 한의원 한방 침 한약",
        "life.html#med")
pub = life.get("publicHealth", {})
office = pub.get("office") or {}
if office:
    add("life", office.get("name", "남해군보건소"),
        "생활·편의 · %s · 보건소" % region_of(office.get("addr")),
        "생활 편의 보건소 남해군보건소 예방접종 일반진료 치과 물리치료",
        "life.html#med")
for p in pub.get("jiso", []):
    add("life", p.get("name", ""),
        "생활·편의 · %s · 보건지소" % region_of(p.get("addr")),
        "생활 편의 보건지소 보건소 진료 " + str(p.get("subject", "")),
        "life.html#med")
for p in pub.get("jinryoso", []):
    add("life", p.get("name", ""),
        "생활·편의 · %s · 보건진료소" % region_of(p.get("addr")),
        "생활 편의 보건진료소 진료소 보건소 진료",
        "life.html#med")

waste = life.get("waste", {})
add("life", "쓰레기 배출요일 — 10개 읍·면",
    "생활·편의 · 가연성·불연성·재활용·음식물",
    "생활 편의 쓰레기 배출요일 배출 분리수거 수거일 재활용 음식물 가연성 불연성 종량제봉투 불연성마대 대형폐기물",
    "life.html#waste")
for z in waste.get("zones", []):
    add("life", "쓰레기 배출요일 — %s" % z.get("label", ""),
        "생활·편의 · %s · %s" % (z.get("town", ""), z.get("sub", "")),
        " ".join(["생활 편의 쓰레기 배출요일 배출 분리수거 수거일 재활용 음식물 가연성 불연성",
                  z.get("label", ""), z.get("town", ""), z.get("villages", ""), z.get("place", "")]),
        "life.html#waste")
add("life", "대형폐기물 배출일·신고",
    "생활·편의 · 읍·면별 배출 요일과 품목별 요금",
    "생활 편의 대형폐기물 가구 침대 장롱 소파 배출 신고 스티커 요금",
    "life.html#waste")
add("life", "생활·응급 전화번호",
    "남해한판 첫 페이지 · 기관명·읍면·번호 검색",
    "생활 편의 생활전화 응급전화 긴급번호 119 112 남해군청 보건소 경찰서 소방서 관공서 전화번호",
    "index.html?open=phone")
add("life", "장날·5일장 (제철 특산물)",
    "남해한판 첫 페이지 · 끝자리 2·7 / 4·9 / 5·10",
    "생활 편의 장날 5일장 시장 남해읍 시장 날짜 제철 특산물 시금치",
    "index.html?open=market")
add("life", "주차·화장실 팁",
    "남해한판 첫 페이지 · 주차장·공중화장실 안내",
    "생활 편의 주차 화장실 공영주차장 주차장 공중화장실 팁",
    "index.html?open=park")
add("life", "오늘 남해 날씨 — 기상청 예보",
    "남해한판 첫 페이지 · 현재 시간부터 7일·시간대별",
    "생활 편의 날씨 기온 강수 비 바람 미세먼지 예보 기상청 남해 날씨",
    "index.html#wxCard")
add("life", "남해 지원금·마감 소식",
    "남해한판 · 공모사업·보조금 신청 마감",
    "생활 편의 지원금 보조금 공모사업 신청 마감 남해군 지원사업",
    "support.html")
add("life", "남해 동네가게",
    "남해한판 · 동네 가게·업체 안내",
    "생활 편의 동네가게 가게 업체 상점",
    "shops.html")
add("life", "남해한판 제보방 (카카오톡 오픈채팅)",
    "오류·추천 장소·소식·경조사 제보",
    "생활 편의 제보 제보방 오류 추천 장소 소식 경조사 제보 카카오톡 오픈채팅",
    "https://open.kakao.com/o/soHlwN2i", ext=True)

# ───────────────────────── 7. 교통 ─────────────────────────
add("traffic", "서울↔KTX↔남해 — 열차 시간표",
    "교통 · 서울발·용산발·수서발 ↔ 순천·구례구·진주",
    "교통 KTX 기차 열차 시간표 서울 용산 수서 순천역 구례구역 진주역",
    "traffic.html#ktx")
for st in [
    ("순천역", "교통 · KTX 열차 시간표 · 여수·광양 방면", "교통 순천역 기차 KTX 열차 환승 여수 광양"),
    ("구례구역", "교통 · KTX 열차 시간표 · 구례·지리산 방면", "교통 구례구역 기차 KTX 열차 구례"),
    ("진주역", "교통 · KTX 열차 시간표 · 진주 방면", "교통 진주역 기차 KTX 열차 진주"),
]:
    add("traffic", st[0], st[1], st[2], "traffic.html#ktx")
add("traffic", "남해공용터미널 ↔ 서울남부터미널 직행버스",
    "교통 · 서울발 직행버스 시간·요금",
    "교통 서울 직행버스 서울남부 고속버스 우등 프리미엄 진교",
    "traffic.html#ktx")
add("traffic", "사천공항 — 김포·제주 항공편",
    "교통 · 사천 → 김포 하루 6편 · 사천 ↔ 제주 주 5회",
    "교통 사천공항 공항 비행기 김포 제주 대한항공",
    "traffic.html#airport")
add("traffic", "여수공항 — 김포 매일 운항",
    "교통 · 여수 ↔ 김포 하루 3편",
    "교통 여수공항 공항 비행기 김포",
    "traffic.html#airport")
add("traffic", "농어촌버스 — 마을·읍면 노선 시간표",
    "교통 · 노선번호·마을 검색",
    "교통 농어촌버스 버스 시내버스 노선 시간표 마을 정류장",
    "traffic.html#bus")

tr = read("traffic.html")
i_r, i_i = tr.index("var RURAL"), tr.index("var INTER")
for m in re.finditer(
    r"\{\s*id:\s*'([^']+)',\s*short:\s*'([^']+)',\s*name:\s*'([^']+)'(?:,\s*nums:\s*'([^']*)')?",
    tr[i_r:i_i],
):
    rid, short, name, nums = m.group(1), m.group(2), m.group(3), m.group(4) or ""
    add("traffic", "농어촌버스 %s (%s)" % (name, nums) if nums else "농어촌버스 %s" % name,
        "교통 · %s · 노선번호 %s" % (short, nums),
        "교통 농어촌버스 버스 노선 시간표 정류장 %s %s %s" % (name, short, nums),
        "traffic.html#bus")

add("traffic", "시외버스 — 서울·부산·대전·진주·마산·창원",
    "교통 · 남해공용터미널 출발 시외버스",
    "교통 시외버스 고속버스 시외 시간표 노선 버스",
    "traffic.html#bus")
i_s = tr.index("var state", i_i)
for m in re.finditer(r"id:\s*'([^']+)',\s*name:\s*'([^']+)'", tr[i_i:i_s]):
    iid, name = m.group(1), m.group(2)
    add("traffic", "시외버스 %s" % name,
        "교통 · 시외버스 시간표",
        "교통 시외버스 고속버스 시간표 노선 " + name,
        "traffic.html#bus")

add("traffic", "실시간 버스 위치 — 주요 마을·읍면",
    "교통 · 카카오맵 실시간 버스 위치",
    "교통 실시간 버스 위치 정류장 도착 카카오맵",
    "traffic.html#bus")
add("traffic", "남해 도로·날씨 CCTV 실시간",
    "교통 · 도로 CCTV 65대 실시간",
    "교통 CCTV 도로 교통 실시간 카메라 날씨 도로상황",
    "cctv.html")
add("traffic", "여수·삼천포 물때 — 오늘 만조·간조",
    "남해한판 첫 페이지 · 국립해양조사원 조석예보",
    "교통 물때 여수 삼천포 물때표 만조 간조 조석 조수 갯벌 체험",
    "index.html#wxCard")

# 메인 여행 코스·영상
add("tour", "남해 여행 추천 코스 3선",
    "남해한판 첫 페이지 · 1박2일·2박3일·당일치기",
    "관광 여행 코스 추천 일정 1박2일 2박3일 당일치기",
    "index.html#courseSection")
add("tour", "남해 쇼츠·영상 — 남해 관광 영상 모음",
    "남해한판 유튜브·쇼츠·릴스",
    "관광 영상 쇼츠 릴스 유튜브 해맞이 관광지",
    "index.html#shortsSec")

# ───────────────────────── 8. 파크골프 ─────────────────────────
add("parkgolf", "남해 파크골프 — 4곳 5구장 108홀",
    "파크골프 · 오늘 열린 구장 · 예약 · 스케줄",
    "파크골프 골프 4곳 5구장 108홀 남해군민 2,000원 관외 예약 nhsports 스포츠클럽",
    "parkgolf.html")
pk = read("parkgolf.html")
for m in re.finditer(r"name:\s*'([^']+)',\s*closedDay:\s*(\d)", pk):
    name, cd = m.group(1), int(m.group(2))
    region = name.split()[0]
    add("parkgolf", "남해 파크골프 %s" % name,
        "파크골프 · %s · 매주 %s 휴장" % (region, WEEK_KO[cd % 7]),
        "파크골프 골프 구장 골프장 %s %s %s휴장 예약" % (region, name, WEEK_KO[cd % 7]),
        "parkgolf.html#sec-courses")
add("parkgolf", "파크골프 오늘 열린 구장",
    "파크골프 · 시간당 강수량 3mm 이상 시 휴장",
    "파크골프 오늘 열린 구장 영업 휴장 날씨",
    "parkgolf.html#sec-today")
add("parkgolf", "파크골프 요일별 스케줄·예약 기준",
    "파크골프 · 관외 온라인 예약 · 남해군민 2,000원 / 타지역 5,000원",
    "파크골프 스케줄 예약 요일 휴장 관외 온라인 예약 nhsports 요금 2000 5000",
    "parkgolf.html#sec-schedule")
add("parkgolf", "파크골프 라운딩 끝나고 남해 관광",
    "파크골프 · 주변 맛집·숙소·관광",
    "파크골프 주변 맛집 숙소 관광 코스 연계",
    "parkgolf.html#sec-near")

# ───────────────────────── 정렬·검증·저장 ─────────────────────────
cat_idx = {c: i for i, c in enumerate(CAT_ORDER)}
items.sort(key=lambda it: cat_idx.get(it["c"], 99))  # 같은 분류 안에서는 원래 순서 유지(파이썬 정렬 안정)

blob_items = json.dumps(items, ensure_ascii=False)
problems = []
for w in FORBIDDEN:
    if w in blob_items:
        problems.append("금지어 발견: " + w)
phones = PHONE_RE.findall(blob_items)
if phones:
    problems.append("전화번호처럼 보이는 숫자: " + ", ".join(sorted(set(phones))[:10]))
# 계좌·개인 연락처다운 패턴(숫자-숫자-숫자)이 남아 있지 않은지
acct = re.findall(r"\b\d{2,6}-\d{2,6}-\d{4,8}\b", blob_items)
if acct:
    problems.append("계좌로 보이는 숫자: " + ", ".join(sorted(set(acct))[:10]))
if problems:
    for p in problems:
        print("ERROR:", p, file=sys.stderr)
    sys.exit(1)

counts = {}
for it in items:
    counts[it["c"]] = counts.get(it["c"], 0) + 1

out = {
    "version": VERSION,
    "builtAt": datetime.now(KST).strftime("%Y-%m-%d %H:%M KST"),
    "note": "남해한판 통합 찾기 색인 — 제목·분류·지역·키워드·이동 주소만. 개인 연락처·계좌 없음.",
    "cats": {c: CAT_LABEL[c] for c in CAT_ORDER},
    "items": items,
}

# 우선순위(분류순) 유지: 속성 순서를 일정하게
lines = ",\n".join(json.dumps(it, ensure_ascii=False, separators=(",", ":")) for it in items)
cat_json = json.dumps(out["cats"], ensure_ascii=False, separators=(",", ":"))
OUT.write_text(
    "{\"version\":" + json.dumps(out["version"], ensure_ascii=False)
    + ",\"builtAt\":" + json.dumps(out["builtAt"], ensure_ascii=False)
    + ",\"note\":" + json.dumps(out["note"], ensure_ascii=False)
    + ",\"cats\":" + cat_json
    + ",\n\"items\":[\n" + lines + "\n]}\n",
    encoding="utf-8",
)

print("WROTE", OUT, "items:", len(items), "bytes:", OUT.stat().st_size)
for c in CAT_ORDER:
    print("  %-9s %-5s %d" % (c, CAT_LABEL[c], counts.get(c, 0)))
