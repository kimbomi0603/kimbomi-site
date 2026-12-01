#!/usr/bin/env python3
"""
우리동네 기본 체력 — 통계청 KOSIS 지표를 247곳 지자체에 붙인다 (2026-12-01 신설).

무엇을 받나 (모두 KOSIS 원표 그대로, 숫자를 만들지 않는다)
  pop   주민등록인구(월)               행정안전부 DT_1B040A3  총인구수 · 최근 달과 1년 전 같은 달
  move  인구이동(연)                   통계청 DT_1B26001_A01  총전입·총전출·순이동
  birth 출생(연)                       통계청 DT_1B81A23      출생아수·합계출산율
  emp   지역별고용조사(반기)           통계청 DT_1ES3A01S     고용률(15세 이상)
  grdp  시군구 지역내총생산(연, 명목)  각 시·도 KOSIS 표       지역내총생산(시장가격) 당해년가격

지역 맞추기
  KOSIS 표마다 지역 코드 체계가 다르다(2026.7 통합 반영 여부도 다르다). 그래서 코드가 아니라
  (시·도, 시·군·구 이름)으로 맞춘다. 표의 코드 앞자리(시·도)는 그 아래 이름들이 어느 시·도인지 다수결로 정한다.
  한 지자체에 두 행 이상이 걸리면 쓰지 않는다(애매하면 비운다).

검증 연결
  data/vitals_raw.json 에 값을 뽑은 원 행(표·코드·이름·항목·시점·값)을 그대로 남긴다.
  tools/verify_data.py 가 L1(원 행으로 다시 계산) · L2(KOSIS 재조회) · L3(인구: 지방재정365 인구와 교차)를 돌린다.

실행
  python3 tools/build_vitals.py          → data/vitals.json, data/vitals_raw.json, audit-out/vitals.md
  KOSIS 키는 서버에만 있으므로 김보미.com 공용 중계(/api/live?src=open&svc=kosis)를 거친다.
"""
import base64, collections, datetime, gzip, json, os, sys, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get('KB_BASE', 'https://www.xn--4k0b53xuva.com')
KST = datetime.timezone(datetime.timedelta(hours=9))

SHORT = {'서울': '서울특별시', '부산': '부산광역시', '대구': '대구광역시', '인천': '인천광역시', '광주': '광주광역시', '대전': '대전광역시',
         '울산': '울산광역시', '세종': '세종특별자치시', '경기': '경기도', '강원': '강원특별자치도', '충북': '충청북도', '충남': '충청남도',
         '전북': '전북특별자치도', '전남': '전라남도', '경북': '경상북도', '경남': '경상남도', '제주': '제주특별자치도'}
ALIAS = {'강원도': '강원특별자치도', '전라북도': '전북특별자치도'}

# 지표 정의: 표·주기·뽑을 항목
SPEC = {
    'pop':   dict(org='101', tbl='DT_1B040A3', prd='M', n=13, itm='T20', name='행정안전부 주민등록인구현황(KOSIS DT_1B040A3)'),
    'move':  dict(org='101', tbl='DT_1B26001_A01', prd='Y', n=1, itm='T10+T20+T25', name='통계청 국내인구이동통계(KOSIS DT_1B26001_A01)'),
    'birth': dict(org='101', tbl='DT_1B81A23', prd='Y', n=1, itm='T1+T2', name='통계청 인구동향조사 출생(KOSIS DT_1B81A23)'),
    'emp':   dict(org='101', tbl='DT_1ES3A01S', prd='H', n=1, itm='T7', name='통계청 지역별고용조사 시군구 고용률(KOSIS DT_1ES3A01S)'),
}


def http_json(url, tries=4, timeout=120):
    last = None
    for _ in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'kimbomi-refresh/1.0'})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode('utf-8'), strict=False)
        except Exception as e:
            last = e
    raise last


def kosis_rows(org, tbl, prd, n, itm='ALL', obj2=False):
    p = dict(src='open', svc='kosis', op='Param/statisticsParameterData.do', method='getList', orgId=org, tblId=tbl,
             itmId=itm, objL1='ALL', prdSe=prd, newEstPrdCnt=str(n))
    if obj2: p['objL2'] = 'ALL'
    j = http_json(BASE + '/api/live?' + urllib.parse.urlencode(p))
    d = j.get('data')
    if not isinstance(d, list):
        raise RuntimeError(f'{tbl} 응답 이상: {str(d)[:160]}')
    return d


def kosis_list(parent):
    p = dict(src='open', svc='kosis', op='statisticsList.do', vwCd='MT_ZTITLE', parentListId=parent)
    return http_json(BASE + '/api/live?' + urllib.parse.urlencode(p)).get('data') or []


def load_b64gz(path):
    return json.loads(gzip.decompress(base64.b64decode(open(path, 'rb').read())))


def norm_sido(s):
    s = (s or '').strip()
    return ALIAS.get(s, SHORT.get(s, s))


def masters():
    ix = json.load(open(os.path.join(ROOT, 'data/index.json'), encoding='utf-8'))
    out = {}
    for r in ix['rows']:
        cd = r['laf_cd']
        p = os.path.join(ROOT, 'data', cd + '.txt')
        lg = load_b64gz(p) if os.path.exists(p) else {}
        m = lg.get('master') or {}
        live = str(r.get('live_2026')) != 'False' and m.get('live_2026') is not False
        sidos = {norm_sido(x) for x in ((m.get('sido_new'), m.get('sido_2024')) if live else (m.get('sido_2024'),)) if x}   # 폐지된 곳은 옛 시·도로만
        sggs = {x for x in (m.get('sigungu_new'), m.get('sigungu_2024')) if x}
        lvl = r.get('level')
        out[cd] = dict(level=lvl, sidos=sidos, sggs=sggs if lvl == '기초' else set(), name=r.get('display'))
    return out


def split_name(nm):
    """'서울 종로구' → ('서울특별시','종로구'), '강진군' → (None,'강진군'), '전남광주통합특별시' → (그 이름, '')"""
    nm = (nm or '').replace('　', ' ').strip()
    a = nm.split()
    if len(a) >= 2 and a[0] in SHORT: return SHORT[a[0]], ' '.join(a[1:])
    if norm_sido(nm) in SHORT.values() or nm.endswith(('특별시', '광역시', '특별자치시', '특별자치도', '통합특별시')) or nm in ('경기도', '충청북도', '충청남도', '전라남도', '경상북도', '경상남도', '강원도', '전라북도'):
        return norm_sido(nm), ''
    return None, ''.join(nm.split())   # '중  구' → '중구'


def assign(rows, M, code_len_sido=2):
    """KOSIS 행들을 지자체 코드에 붙인다. 반환: {cd: [행...]}"""
    # 1) 지역 코드 → (시도, 시군구) — 시도는 코드 앞자리 다수결
    regions = {}
    for x in rows:
        regions.setdefault(x['C1'], x['C1_NM'])
    sgg2sido = collections.defaultdict(set)
    for cd, m in M.items():
        for g in m['sggs']:
            for s in m['sidos']: sgg2sido[g].add(s)
    pre_sido = {}
    vote = collections.defaultdict(collections.Counter)
    for c, nm in regions.items():
        sd, g = split_name(nm)
        if g == '' and sd: pre_sido[c[:code_len_sido]] = sd; continue
        if sd: vote[c[:code_len_sido]][sd] += 1
        else:
            for cand in sgg2sido.get(g, ()): vote[c[:code_len_sido]][cand] += 1 / len(sgg2sido[g])
    for p, cnt in vote.items():
        if p not in pre_sido and cnt: pre_sido[p] = cnt.most_common(1)[0][0]
    keyed = collections.defaultdict(list)
    for c, nm in regions.items():
        sd, g = split_name(nm)
        sd = sd or pre_sido.get(c[:code_len_sido])
        if c in ('00', '0000', '00000') or nm == '전국': continue
        keyed[(sd, g)].append(c)
    # 2) 지자체 → 지역 코드 하나
    pick = {}
    for cd, m in M.items():
        hits = set()
        for s in m['sidos']:
            if m['level'] == '광역': hits.update(keyed.get((s, ''), []))
            else:
                for g in m['sggs']: hits.update(keyed.get((s, g), []))
        if len(hits) == 1: pick[cd] = next(iter(hits))
    out = collections.defaultdict(list)
    by_c = collections.defaultdict(list)
    for x in rows: by_c[x['C1']].append(x)
    for cd, c in pick.items(): out[cd] = by_c[c]
    return out


def raw(x):
    return [x.get('TBL_ID'), x.get('ORG_ID'), x['C1'], x['C1_NM'], x.get('C2', ''), x.get('ITM_ID'), x['PRD_DE'], x['DT']]


def num(v):
    try: return float(str(v).replace(',', ''))
    except Exception: return None


def as_int(v):
    f = num(v); return int(f) if f is not None and f == int(f) else f


def nmz(s):
    """원표 지역 이름에서 시·도 약칭과 빈칸을 뺀 이름('서울 종로구'→'종로구', '중  구'→'중구')"""
    sd, g = split_name(s)
    return g or (sd or '')


def calc(key, rws):
    """원 행에서 화면 값을 뽑는다(verify_data.py 도 이 함수로 다시 계산한다)."""
    if not rws: return None
    if key == 'pop':
        per = sorted({r[6] for r in rws if r[5] == 'T20'})
        if not per: return None
        last = per[-1]; y, mth = int(last[:4]), last[4:]
        prev = f'{y - 1}{mth}'
        rl = next((r for r in rws if r[6] == last and r[5] == 'T20'), None)
        rp = next((r for r in rws if r[6] == prev and r[5] == 'T20'), None)
        if rl is None: return None
        # 1년 전 행의 지역 이름이 다르면(경계 개편: 서구→서해구 등) 같은 곳이 아니므로 비교값을 두지 않는다
        if rp is not None and nmz(rp[3]) != nmz(rl[3]): rp = None
        return {'n': as_int(rl[7]), 'prd': last, 'n_prev': as_int(rp[7]) if rp else None, 'prd_prev': prev if rp else None, 'nm': nmz(rl[3])}
    if key == 'move':
        g = {r[5]: as_int(r[7]) for r in rws}
        return {'in': g.get('T10'), 'out': g.get('T20'), 'net': g.get('T25'), 'prd': rws[0][6], 'nm': nmz(rws[0][3])}
    if key == 'birth':
        g = {r[5]: num(r[7]) for r in rws}
        return {'n': as_int(g.get('T1')) if g.get('T1') is not None else None, 'tfr': g.get('T2'), 'prd': rws[0][6], 'nm': nmz(rws[0][3])}
    if key == 'emp':
        return {'rate': num(rws[0][7]), 'prd': rws[0][6], 'nm': nmz(rws[0][3])}
    if key == 'grdp':
        return {'mil': as_int(rws[0][7]), 'prd': rws[0][6], 'nm': nmz(rws[0][3])}
    return None


def fetch_spec(key):
    s = SPEC[key]
    rows = kosis_rows(s['org'], s['tbl'], s['prd'], s['n'], s['itm'])
    for x in rows: x.setdefault('TBL_ID', s['tbl']); x.setdefault('ORG_ID', s['org'])
    return rows


def fetch_grdp():
    """시·도별 시군구 GRDP 표(2020년 기준)를 모두 받아 「지역내총생산(시장가격)·명목(당해년가격)」 행만 남긴다.
    표마다 지역이 C1 이기도 C2 이기도 해서, 지역 축을 C1 로 맞춘다."""
    tbls = [x for x in kosis_list('Q_9_001') if str(x.get('TBL_NM', '')).endswith('경제활동별 지역내총생산')]
    out, used = [], []
    for t in tbls:
        sido = t['TBL_NM'].split()[0]
        d = kosis_rows(t['ORG_ID'], t['TBL_ID'], 'Y', 1, 'ALL', obj2=True)
        for x in d:
            a, b = (x.get('C1_NM') or '').replace('　', ' ').strip(), (x.get('C2_NM') or '').replace('　', ' ').strip()
            itm = (x.get('ITM_NM') or '').strip()
            if itm not in ('명목', '당해년가격'): continue
            if a.startswith('지역내총생산'): reg, rc = b, x.get('C2')
            elif b.startswith('지역내총생산'): reg, rc = a, x.get('C1')
            else: continue
            y = dict(x); y['C1'] = f"{t['ORG_ID']}-{rc}"; y['C1_NM'] = reg if reg != sido else sido
            y['TBL_ID'] = t['TBL_ID']; y['ORG_ID'] = t['ORG_ID']; y['C2'] = 'GRDP'; y['ITM_ID'] = itm
            y['_sido'] = norm_sido(sido)
            out.append(y)
        used.append(t['TBL_ID'])
    return out, used


def main():
    M = masters()
    data, rawd, src = {}, {}, {}
    rep = []
    for key in SPEC:
        rows = fetch_spec(key)
        if key == 'pop':
            # 2026.7 통합으로 같은 곳의 코드가 달마다 다르다 → 달마다 따로 맞춘 뒤 최근 달과 1년 전 같은 달만 합친다
            per = sorted({x['PRD_DE'] for x in rows}); last = per[-1]; prev = str(int(last[:4]) - 1) + last[4:]
            a = assign([x for x in rows if x['PRD_DE'] == last], M, 2); b = assign([x for x in rows if x['PRD_DE'] == prev], M, 2)
            got = {cd: a[cd] + b.get(cd, []) for cd in a}
        else:
            got = assign(rows, M, 2)
        for cd, rws in got.items():
            rr = [raw(x) for x in rws]
            v = calc(key, rr)
            if v is None: continue
            data.setdefault(cd, {})[key] = v; rawd.setdefault(cd, {})[key] = rr
        prds = sorted({x['PRD_DE'] for x in rows})
        src[key] = {'name': SPEC[key]['name'], 'tbl': SPEC[key]['tbl'], 'org': SPEC[key]['org'], 'prd': prds[-1] if prds else None}
        rep.append(f'- {key}: 맞춘 곳 {len(got)} / {len(M)} · 시점 {src[key]["prd"]}')
    # GRDP: 시·도 표마다 시·도 이름을 알고 있으니 그 시·도 안에서만 맞춘다
    g, used = fetch_grdp()
    byreg = collections.defaultdict(list)
    for x in g: byreg[(x['_sido'], x['C1_NM'] if x['C1_NM'] not in SHORT.values() and x['C1_NM'] != x['_sido'] else '')].append(x)
    n = 0
    for cd, m in M.items():
        hits = []
        for s in m['sidos']:
            if m['level'] == '광역': hits += byreg.get((s, ''), [])
            else:
                for nm in m['sggs']: hits += byreg.get((s, nm), [])
        if len({h['C1'] for h in hits}) != 1: continue
        rr = [raw(hits[0])]
        data.setdefault(cd, {})['grdp'] = calc('grdp', rr); rawd.setdefault(cd, {})['grdp'] = rr; n += 1
    prds = sorted({x['PRD_DE'] for x in g})
    src['grdp'] = {'name': '각 시·도 시군구 지역내총생산(KOSIS, 2020년 기준, 명목)', 'tbl': ','.join(used), 'prd': prds[-1] if prds else None}
    rep.append(f'- grdp: 맞춘 곳 {n} / {len(M)} · 시점 {src["grdp"]["prd"]} · 표 {len(used)}개')
    now = datetime.datetime.now(KST).strftime('%Y-%m-%d %H:%M')
    json.dump({'v': 1, 'built_at': now, 'src': src, 'lg': data}, open(os.path.join(ROOT, 'data/vitals.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'v': 1, 'built_at': now, 'raw': rawd}, open(os.path.join(ROOT, 'data/vitals_raw.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    miss = {k: [cd for cd in M if k not in data.get(cd, {})] for k in list(SPEC) + ['grdp']}
    os.makedirs(os.path.join(ROOT, 'audit-out'), exist_ok=True)
    txt = f'# 우리동네 기본 체력 수집 ({now})\n\n' + '\n'.join(rep) + '\n\n## 못 맞춘 곳\n' + '\n'.join(f'- {k}: ' + ', '.join(f'{cd} {M[cd]["name"]}' for cd in v) for k, v in miss.items() if v) + '\n'
    open(os.path.join(ROOT, 'audit-out/vitals.md'), 'w', encoding='utf-8').write(txt)
    print(txt)


if __name__ == '__main__':
    main()
