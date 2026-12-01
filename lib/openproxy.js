// lib/openproxy.js — 새로 등록한 공공 API 를 화면에서 부를 수 있게 하는 공용 중계 (2026-12-01)
//   /api/live?src=open&svc=<서비스>&op=<자료 이름>&<원 API 인자...>
//   김보미.com·김보미365(KIMBOMI_RELAY_BASE)·청년결정정부가 함께 쓴다(CORS 허용, CDN 1시간 보관 → 하루 호출 한도 보호).
//   원칙: 원 API 응답을 그대로 돌려준다(가공·추정 없음). 키는 서버에서만 붙이고 응답에서 지운다.
//         서비스마다 정해진 주소 아래만 부른다(op 는 영문·숫자·_·/·. 만 허용).
const { env, scrubAll } = require('./openkeys.js');
const SAFE_OP = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,80}$/;
const RESERVED = new Set(['src', 'svc', 'op', 'path', 't', 'key', 'KEY', 'Key', 'apiKey', 'serviceKey', 'crtfc_key', 'crtfcKey', 'authKey', 'apprvKey', 'service', 'OC', 'consumer_key', 'consumer_secret', 'accessToken', 'apiKeyNm']);

// q 쿼리에서 원 API 로 넘길 인자만 고른다
function pass(q) {
  const o = {};
  for (const [k, v] of Object.entries(q || {})) {
    if (RESERVED.has(k) || !/^[A-Za-z0-9_]{1,40}$/.test(k)) continue;
    o[k] = String(Array.isArray(v) ? v[0] : v).slice(0, 200);
  }
  return o;
}
const qs = (o) => new URLSearchParams(o).toString();
const segs = (s) => String(s || '').split('/').filter(Boolean).map((x) => encodeURIComponent(x.slice(0, 60))).join('/');

// 서비스 정의: url(op, params) → 부를 주소. fmt: 응답 형식 안내.
const SVC = {
  kosis:  { org: '통계청 KOSIS', key: 'KOSIS_API_KEY', ops: ['statisticsList.do', 'statisticsData.do', 'Param/statisticsParameterData.do', 'statisticsExplData.do'],
            url: (op, p, K) => 'https://kosis.kr/openapi/' + op + '?' + qs(Object.assign({ format: 'json', jsonVD: 'Y' }, p, { apiKey: K })) },
  ecos:   { org: '한국은행 ECOS', key: 'ECOS_API_KEY', ops: ['StatisticTableList', 'StatisticItemList', 'StatisticSearch', 'KeyStatisticList', 'StatisticWord'],
            // 원 API 는 경로형: /api/{op}/{KEY}/json/kr/{시작}/{끝}/{나머지 경로} → path=1/10/722Y001/M/202401/202412/0101000
            url: (op, p, K, q) => 'https://ecos.bok.or.kr/api/' + op + '/' + encodeURIComponent(K) + '/json/kr/' + segs(q.path || '1/10') },
  rone:   { org: '한국부동산원 R-ONE', key: 'REB_RONE_API_KEY', ops: ['SttsApiTbl.do', 'SttsApiTblItm.do', 'SttsApiTblData.do'],
            url: (op, p, K) => 'https://www.reb.or.kr/r-one/openapi/' + op + '?' + qs(Object.assign({ Type: 'json', pIndex: 1, pSize: 100 }, p, { KEY: K })) },
  nabo:   { org: '국회예산정책처 NABOSTATS', key: 'NABO_API_KEY', ops: ['Sttsapitbl.do', 'Sttsapitblitm.do', 'Sttsapitbldata.do'],
            url: (op, p, K) => 'https://www.nabostats.go.kr/openapi/' + op + '?' + qs(Object.assign({ Type: 'json', pIndex: 1, pSize: 100 }, p, { KEY: K })) },
  dart:   { org: '금감원 OPENDART', key: 'DART_API_KEY', ops: ['list.json', 'company.json', 'fnlttSinglAcnt.json', 'fnlttSinglAcntAll.json', 'exctvSttus.json', 'hyslrSttus.json'],
            url: (op, p, K) => 'https://opendart.fss.or.kr/api/' + op + '?' + qs(Object.assign({}, p, { crtfc_key: K })) },
  bizinfo:{ org: '기업마당', key: 'BIZINFO_API_KEY', ops: ['bizinfoApi.do'],
            url: (op, p, K) => 'https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do?' + qs(Object.assign({ dataType: 'json', searchCnt: 50 }, p, { crtfcKey: K })) },
  neis:   { org: '나이스 교육정보', key: 'NEIS_API_KEY', ops: ['schoolInfo', 'mealServiceDietInfo', 'SchoolSchedule', 'classInfo', 'acaInsTiInfo'],
            url: (op, p, K) => 'https://open.neis.go.kr/hub/' + op + '?' + qs(Object.assign({ Type: 'json', pIndex: 1, pSize: 100 }, p, { KEY: K })) },
  schoolinfo: { org: '학교알리미', key: 'SCHOOLINFO_API_KEY', ops: ['openApi.do'],
            url: (op, p, K) => 'https://www.schoolinfo.go.kr/openApi.do?' + qs(Object.assign({}, p, { apiKey: K })) },
  nl:     { org: '국립중앙도서관', key: 'NL_API_KEY', ops: ['search.do'],
            url: (op, p, K) => 'https://www.nl.go.kr/NL/search/openApi/search.do?' + qs(Object.assign({ apiType: 'json', pageNum: 1, pageSize: 20 }, p, { key: K })) },
  kopis:  { org: '공연예술통합전산망 KOPIS', key: 'KOPIS_API_KEY', ops: ['pblprfr', 'prfplc', 'boxoffice', 'prfstsArea', 'prfstsCate'],
            url: (op, p, K) => 'http://www.kopis.or.kr/openApi/restful/' + op + '?' + qs(Object.assign({ cpage: 1, rows: 20 }, p, { service: K })) },
  ex:     { org: '한국도로공사', key: 'EX_API_KEY', ops: ['restinfo/hiwaySvarInfoList', 'business/representFoodServiceArea', 'business/curStateStation', 'trafficapi/trafficAll'],
            url: (op, p, K) => 'https://data.ex.co.kr/openapi/' + op + '?' + qs(Object.assign({ type: 'json', numOfRows: 50, pageNo: 1 }, p, { key: K })) },
  kma:    { org: '기상청 API허브', key: 'KMA_API_KEY', ops: ['typ01/url/kma_sfctm2.php', 'typ01/url/kma_sfcdd.php', 'typ01/url/fct_afs_dl.php', 'typ01/url/wrn_now_data.php'],
            url: (op, p, K) => 'https://apihub.kma.go.kr/api/' + op + '?' + qs(Object.assign({ help: 0 }, p, { authKey: K })) },
  foodsafety: { org: '식품안전나라', key: 'FOODSAFETY_API_KEY', ops: ['I2500', 'I0490', 'I2620', 'C002', 'C003', 'COOKRCP01', 'I1250', 'I2570', 'I0580', 'I2860', 'I2859', 'I1300', 'C005', 'I0030'],
            // 경로형: /api/{KEY}/{op}/json/{시작}/{끝}[/조건=값]
            url: (op, p, K, q) => 'http://openapi.foodsafetykorea.go.kr/api/' + encodeURIComponent(K) + '/' + op + '/json/' + segs(q.path || '1/20') },
  gg:     { org: '경기데이터드림', key: 'GG_DATA_API_KEY', ops: null,
            url: (op, p, K) => 'https://openapi.gg.go.kr/' + op + '?' + qs(Object.assign({ Type: 'json', pIndex: 1, pSize: 100 }, p, { KEY: K })) },
  assembly: { org: '열린국회정보', key: 'ASSEMBLY_KEY', ops: null,
            url: (op, p, K) => 'https://open.assembly.go.kr/portal/openapi/' + op + '?' + qs(Object.assign({ Type: 'json', pIndex: 1, pSize: 100 }, p, { KEY: K })) },
  clik:   { org: '국회도서관 CLIK', key: 'CLIK_API_KEY', ops: ['minutes.do', 'bill.do', 'councilor.do'],
            url: (op, p, K) => 'https://clik.nanet.go.kr/openapi/' + op + '?' + qs(Object.assign({ type: 'json', displayType: 'list', startCount: 0, listCount: 20 }, p, { key: K })) },
  ofd:    { org: '열린재정', key: 'OFD_API_KEY', ops: null, h: { Referer: 'https://www.openfiscaldata.go.kr/' },
            url: (op, p, K) => 'https://openapi.openfiscaldata.go.kr/' + op + '?' + qs(Object.assign({ Type: 'json', pIndex: 1, pSize: 100 }, p, { Key: K })) },
  lofin:  { org: '지방재정365', key: 'LOFIN365_API_KEY', alt: 'DATA_GO_KR_KEY', ops: null,
            url: (op, p, K) => 'https://www.lofin365.go.kr/lf/hub/' + op + '?' + qs(Object.assign({ Type: 'json', pIndex: 1, pSize: 100 }, p, { Key: K })) },
  data:   { org: '공공데이터포털', key: 'DATA_GO_KR_API_KEY', ops: null,
            // op = 기관코드/서비스/오퍼레이션 (예: 1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade)
            url: (op, p, K) => 'https://apis.data.go.kr/' + op + '?' + qs(p) + '&serviceKey=' + (/%[0-9A-Fa-f]{2}/.test(K) ? K : encodeURIComponent(K)) },
  sgis:   { org: '통계청 SGIS', key: 'SGIS_CONSUMER_KEY', ops: ['stats/population.json', 'stats/household.json', 'stats/company.json', 'stats/house.json', 'stats/searchpopulation.json', 'addr/stage.json', 'boundary/hadmarea.geojson'],
            token: true, url: (op, p, tok) => 'https://sgisapi.kostat.go.kr/OpenAPI3/' + op + '?' + qs(Object.assign({}, p, { accessToken: tok })) },
};

let sgisTok = { v: '', until: 0 };
async function sgisToken() {
  if (sgisTok.v && Date.now() < sgisTok.until) return sgisTok.v;
  const r = await fetch('https://sgisapi.kostat.go.kr/OpenAPI3/auth/authentication.json?consumer_key=' + encodeURIComponent(env('SGIS_CONSUMER_KEY')) + '&consumer_secret=' + encodeURIComponent(env('SGIS_CONSUMER_SECRET')), { signal: AbortSignal.timeout(10000) });
  const j = await r.json();
  const v = j && j.result && j.result.accessToken;
  if (!v) throw new Error('SGIS 인증 실패');
  sgisTok = { v, until: Date.now() + 3 * 3600e3 };
  return v;
}

async function relay(q) {
  const id = String(q.svc || '');
  if (!id) return { status: 200, body: { ok: true, services: Object.entries(SVC).map(([k, s]) => ({ svc: k, org: s.org, ops: s.ops || '(원 API 자료 이름 그대로)', ready: !!(env(s.key) || (s.alt && env(s.alt))) })) } };
  const s = SVC[id];
  if (!s) return { status: 400, body: { ok: false, error: '알 수 없는 svc' } };
  const op = String(q.op || '');
  if (!SAFE_OP.test(op) || op.includes('..')) return { status: 400, body: { ok: false, error: 'op 형식 오류' } };
  if (s.ops && !s.ops.includes(op)) return { status: 400, body: { ok: false, error: 'op 는 ' + s.ops.join('·') + ' 중 하나' } };
  if (id === 'data' && !/^\d{7}\/[A-Za-z0-9_]+\/[A-Za-z0-9_]+$/.test(op)) return { status: 400, body: { ok: false, error: 'op 는 기관코드/서비스/오퍼레이션' } };
  const K = env(s.key) || (s.alt ? env(s.alt) : '');
  if (!K) return { status: 200, body: { ok: false, svc: id, error: s.key + ' 미설정' } };
  const url = s.token ? s.url(op, pass(q), await sgisToken()) : s.url(op, pass(q), K, q);
  const r = await fetch(url, { headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (kimbomi-relay)', Accept: 'application/json,application/xml,text/xml,*/*' }, s.h || {}), signal: AbortSignal.timeout(20000) });
  let text = scrubAll(await r.text());
  if (s.token) text = text.split(sgisTok.v).join('***');
  let data = null; try { data = JSON.parse(text); if (typeof data === 'string') data = JSON.parse(data); } catch (e) { data = null; }
  return { status: 200, ok: r.ok, body: data !== null ? { ok: r.ok, svc: id, org: s.org, op, data } : { ok: r.ok, svc: id, org: s.org, op, format: 'text', text: text.slice(0, 400000) } };
}

module.exports = { relay, SVC };
