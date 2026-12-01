#!/usr/bin/env python3
"""
우리 동네에 본사를 둔 상장사 — 금감원 OPENDART 기업개황 주소로 247곳 지자체에 붙인다 (2026-12-01 신설).

순서
  1) 최근 3개월 정기공시(list.json, pblntf_ty=A) 목록에서 유가증권(Y)·코스닥(K) 상장사 고유번호를 모은다.
     (DART 는 회사 지정 없이 3개월까지만 검색된다. 분기보고서 제출 기간이 들어가므로 상장사가 거의 다 잡힌다.)
  2) 회사마다 기업개황(company.json)의 본사 주소(adres)를 받는다.
  3) 주소의 시·도와 시·군·구 이름으로 지자체를 정한다. 시·도 이름과 시·군·구 이름이 둘 다 맞아야 붙인다.
원칙: 회사 이름·상장 구분·주소는 원 응답 그대로 둔다. 매출 같은 숫자는 만들지 않는다.
결과: data/corps.json (화면용), data/corps_raw.json (원 응답 중 쓴 칸), audit-out/corps.md
"""
import collections, concurrent.futures as cf, datetime, json, os, re, sys, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import build_vitals as BV  # noqa: E402

BASE = BV.BASE
KST = datetime.timezone(datetime.timedelta(hours=9))
SIDO_ADDR = dict(BV.SHORT)  # 약칭 → 정식
SIDO_ADDR.update({v: v for v in BV.SHORT.values()})
SIDO_ADDR.update({'서울시': '서울특별시', '부산시': '부산광역시', '대구시': '대구광역시', '인천시': '인천광역시', '대전시': '대전광역시', '울산시': '울산광역시', '세종시': '세종특별자치시', '제주도': '제주특별자치도'})
# 옛 행정구역 이름이 주소에 남아 있는 경우(개편 전 등기 주소) → 지금 이름
OLD_SGG = {('인천광역시', '남구'): '미추홀구', ('충청북도', '청원군'): '청주시', ('경기도', '여주군'): '여주시', ('경기도', '화성군'): '화성시', ('경기도', '양주군'): '양주시', ('경기도', '포천군'): '포천시', ('충청남도', '연기군'): None, ('경상남도', '마산시'): '창원시', ('경상남도', '진해시'): '창원시', ('충청남도', '당진군'): '당진시'}
SIDO_ADDR.update({'강원도': '강원특별자치도', '전라북도': '전북특별자치도', '전남광주통합특별시': '전남광주통합특별시', '전남광주': '전남광주통합특별시'})


def dart(op, **p):
    q = dict(src='open', svc='dart', op=op); q.update(p)
    return BV.http_json(BASE + '/api/live?' + urllib.parse.urlencode(q)).get('data') or {}


def listed_codes():
    end = datetime.datetime.now(KST).date(); bgn = end - datetime.timedelta(days=89)
    codes = {}
    for cls in ('Y', 'K'):
        page = 1
        while True:
            d = dart('list.json', corp_cls=cls, pblntf_ty='A', bgn_de=bgn.strftime('%Y%m%d'), end_de=end.strftime('%Y%m%d'), page_count=100, page_no=page)
            if d.get('status') != '000': break
            for x in d.get('list') or []:
                if x.get('stock_code'): codes[x['corp_code']] = cls
            if page >= int(d.get('total_page') or 1): break
            page += 1
    return codes


def company(code):
    try:
        d = dart('company.json', corp_code=code)
        return code, d if d.get('status') == '000' else None
    except Exception:
        return code, None


def region_of(adres, M):
    a = re.sub(r'\s+', ' ', str(adres or '')).strip()
    t = a.split(' ')
    if len(t) < 2: return None
    t0 = t[0]
    if t0 not in SIDO_ADDR:   # '서울시마포구' 처럼 붙여 쓴 주소
        m0 = re.match(r'^(서울시|부산시|대구시|인천시|대전시|울산시|[가-힣]+(?:특별시|광역시|특별자치시|특별자치도|도))(.+)$', t0)
        if m0: t = [m0.group(1), m0.group(2)] + t[1:]; t0 = t[0]
    sido = SIDO_ADDR.get(t0) or BV.norm_sido(t0)
    if (sido, t[1]) in OLD_SGG:
        if OLD_SGG[(sido, t[1])] is None: return None
        t[1] = OLD_SGG[(sido, t[1])]
    hits = []
    for cd, m in M.items():
        if sido not in m['sidos']: continue
        if m['level'] == '광역':
            continue
        if t[1] in m['sggs']: hits.append(cd)
    if sido in ('세종특별자치시', '제주특별자치도'):  # 단층제(제주시·서귀포시는 자치단체가 아니다)
        hits = [cd for cd, m in M.items() if m['level'] == '광역' and sido in m['sidos']]
    return hits[0] if len(hits) == 1 else None


def main():
    M = BV.masters()
    ix = json.load(open(os.path.join(ROOT, 'data/index.json'), encoding='utf-8'))
    alive = {r['laf_cd'] for r in ix['rows'] if str(r.get('live_2026')) != 'False'}
    live = {cd: m for cd, m in M.items() if cd in alive}   # 폐지된 곳(2026.7 개편)에는 붙이지 않는다
    codes = listed_codes()
    info = {}
    with cf.ThreadPoolExecutor(6) as ex:
        for code, d in ex.map(company, list(codes)):
            if d: info[code] = d
    lg, raw, miss = collections.defaultdict(list), {}, []
    for code, d in info.items():
        cd = region_of(d.get('adres'), live)
        keep = {k: d.get(k) for k in ('corp_code', 'corp_name', 'stock_name', 'stock_code', 'corp_cls', 'adres', 'induty_code', 'hm_url')}
        raw[code] = keep
        if not cd: miss.append(f"{d.get('corp_name')} · {d.get('adres')}"); continue
        lg[cd].append({'c': code, 'n': d.get('stock_name') or d.get('corp_name'), 'k': d.get('corp_cls'), 's': d.get('stock_code')})
    for cd in lg: lg[cd].sort(key=lambda x: (x['k'] != 'Y', x['n']))
    now = datetime.datetime.now(KST).strftime('%Y-%m-%d %H:%M')
    src = '금융감독원 OPENDART 기업개황(company.json) 본사 주소 · 최근 3개월 정기공시 제출 상장사(유가증권·코스닥)'
    json.dump({'v': 1, 'built_at': now, 'src': src, 'n_listed': len(info), 'lg': lg}, open(os.path.join(ROOT, 'data/corps.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'v': 1, 'built_at': now, 'raw': raw}, open(os.path.join(ROOT, 'data/corps_raw.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    txt = f'# 지역 상장사 수집 ({now})\n\n- 상장사 {len(codes)}곳 중 기업개황 받음 {len(info)} · 지자체에 붙임 {sum(len(v) for v in lg.values())} · 붙인 지자체 {len(lg)}\n- 주소로 못 정한 곳 {len(miss)}\n' + ''.join(f'  - {x}\n' for x in miss[:80])
    os.makedirs(os.path.join(ROOT, 'audit-out'), exist_ok=True)
    open(os.path.join(ROOT, 'audit-out/corps.md'), 'w', encoding='utf-8').write(txt)
    print(txt[:3000])


if __name__ == '__main__':
    main()
