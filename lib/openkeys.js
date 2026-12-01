// lib/openkeys.js — 서버에 등록된 공공 API 인증키가 실제로 통하는지 한 번씩 불러 보는 점검표 (2026-12-01)
//   /api/live?src=keys 에서 쓴다. Vercel Hobby 는 함수 12개가 상한이라 새 함수를 만들지 않고 live.js 에 붙였다.
//   원칙: 키 값은 응답에 절대 싣지 않는다(있음/없음과 원 API 의 짧은 응답만, 키 문자열은 지운다).
//         결과를 가공하거나 추정하지 않는다. 「통함」은 원 API 가 자료 또는 정상 코드로 답한 경우만이다.
//   유료 과금이 생길 수 있는 키(구글 Places·Gemini 등)와 IP·MAC 이 묶인 키는 부르지 않고 등록 여부만 본다.
const env = (k) => (process.env[k] || '').trim();
const enc = (k) => (/%[0-9A-Fa-f]{2}/.test(k) ? k : encodeURIComponent(k));
const ymd = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');

const ALL_KEYS = ['DATA_GO_KR_API_KEY', 'DATA_GO_KR_KEY', 'G2B_API_KEY', 'G2B_API_KEY2', 'LOFIN365_API_KEY', 'OFD_API_KEY', 'NABO_API_KEY',
  'REB_RONE_API_KEY', 'DART_API_KEY', 'BIZINFO_API_KEY', 'ASSEMBLY_KEY', 'CLIK_API_KEY', 'LAW_OC', 'ECOS_API_KEY', 'KOSIS_API_KEY',
  'SGIS_CONSUMER_KEY', 'SGIS_CONSUMER_SECRET', 'YOUTH_KEY', 'YOUTH_FCS_KEY', 'YOUTH_WAY_KEY', 'YOUTH_CONTENT_KEY', 'YOUTH_ASMT_KEY', 'YOUTH_SPACE_KEY',
  'SEOUL_API_KEY', 'GG_DATA_API_KEY', 'WORK24_JOB_KEY', 'WORK24_KEYS_JSON', 'NEIS_API_KEY', 'SCHOOLINFO_API_KEY', 'NL_API_KEY', 'NTIS_API_KEY',
  'SCIENCEON_AUTH_KEY', 'SCIENCEON_CLIENT_ID', 'SCIENCEON_MAC', 'KRM_API_KEY', 'KOPIS_API_KEY', 'KCISA_CURATOR_API_KEY', 'KCISA_KEYS_JSON',
  'SAFEMAP_API_KEY', 'KOROAD_API_KEY', 'EX_API_KEY', 'NGII_API_KEY', 'UTIC_API_KEY', 'KMA_API_KEY', 'FOODSAFETY_API_KEY',
  'KAKAO_REST_API_KEY', 'KAKAO_JS_KEY', 'GOOGLE_PLACES_API_KEY', 'NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET',
  'GEMINI_API_KEY', 'GROQ_API_KEY', 'RESEND_API_KEY', 'MAIL_FROM', 'MAIL_TO', 'TELEGRAM_BOT_TOKEN', 'ADMIN_KEY', 'CRON_SECRET', 'REPORT_TOKEN',
  'KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL', 'YOUTH_API_KEY', 'GOV_API_KEY', 'DATA_API_KEY'];

// 원 API 를 부를 주소. ok(text,status) 가 true 면 「통함」.
const today = () => ymd(new Date());
const PROBES = [
  { k: 'DATA_GO_KR_API_KEY', org: '공공데이터포털', url: (K) => 'https://apis.data.go.kr/1371000/policyNewsService2/policyNewsList2?startDate=' + today() + '&endDate=' + today() + '&numOfRows=1&pageNo=1&serviceKey=' + enc(K), ok: (t) => /<resultCode>0+<\/resultCode>|NewsItem|NORMAL/i.test(t) },
  { k: 'DATA_GO_KR_KEY', org: '공공데이터포털(또는 지방재정365)', url: (K) => 'https://apis.data.go.kr/1371000/policyNewsService2/policyNewsList2?startDate=' + today() + '&endDate=' + today() + '&numOfRows=1&pageNo=1&serviceKey=' + enc(K), ok: (t) => /<resultCode>0+<\/resultCode>|NewsItem|NORMAL/i.test(t) },
  { k: 'LOFIN365_API_KEY', org: '지방재정365', url: (K) => 'https://www.lofin365.go.kr/lf/hub/FNCST?Key=' + enc(K) + '&Type=json&pIndex=1&pSize=1&fyr=2026', ok: (t) => /"CODE"\s*:\s*"INFO-(000|200)"|"row"\s*:/i.test(t) },
  { k: 'OFD_API_KEY', org: '열린재정', url: (K) => 'https://openapi.openfiscaldata.go.kr/OPFI166?Key=' + enc(K) + '&Type=json&pIndex=1&pSize=1&ACNT_YR=2025', ok: (t) => /INFO-000|"row"\s*:/i.test(t), h: { Referer: 'https://www.openfiscaldata.go.kr/' } },
  { k: 'ASSEMBLY_KEY', org: '열린국회정보', url: (K) => 'https://open.assembly.go.kr/portal/openapi/nwvrqwxyaytdsfvhu?KEY=' + enc(K) + '&Type=json&pIndex=1&pSize=1', ok: (t) => /INFO-000|"row"\s*:/i.test(t) },
  { k: 'CLIK_API_KEY', org: '국회도서관 CLIK', url: (K) => 'https://clik.nanet.go.kr/openapi/minutes.do?key=' + enc(K) + '&type=json&displayType=list&startCount=0&listCount=1&searchType=ALL&searchKeyword=' + encodeURIComponent('예산'), ok: (t) => /SUCCESS/.test(t) },
  { k: 'LAW_OC', org: '법제처 국가법령정보', url: (K) => 'https://www.law.go.kr/DRF/lawSearch.do?OC=' + enc(K) + '&target=law&type=JSON&display=1&query=' + encodeURIComponent('지방재정법'), ok: (t) => /"LawSearch"|"totalCnt"/.test(t) },
  { k: 'ECOS_API_KEY', org: '한국은행 ECOS', url: (K) => 'https://ecos.bok.or.kr/api/StatisticTableList/' + enc(K) + '/json/kr/1/1', ok: (t) => /"StatisticTableList"/.test(t) },
  { k: 'KOSIS_API_KEY', org: '통계청 KOSIS', url: (K) => 'https://kosis.kr/openapi/statisticsList.do?method=getList&apiKey=' + enc(K) + '&vwCd=MT_ZTITLE&parentListId=&format=json&jsonVD=Y', ok: (t) => /^\s*\[/.test(t) && !/"err"/.test(t) },
  { k: 'SGIS_CONSUMER_KEY', org: '통계청 SGIS', url: () => 'https://sgisapi.kostat.go.kr/OpenAPI3/auth/authentication.json?consumer_key=' + enc(env('SGIS_CONSUMER_KEY')) + '&consumer_secret=' + enc(env('SGIS_CONSUMER_SECRET')), ok: (t) => /"accessToken"\s*:\s*"[^"]+"/.test(t), scrubExtra: /"accessToken"\s*:\s*"[^"]+"/g },
  { k: 'REB_RONE_API_KEY', org: '한국부동산원 R-ONE', url: (K) => 'https://www.reb.or.kr/r-one/openapi/SttsApiTbl.do?KEY=' + enc(K) + '&Type=json&pIndex=1&pSize=1', ok: (t) => /INFO-000|"row"\s*:/i.test(t) },
  { k: 'DART_API_KEY', org: '금감원 OPENDART', url: (K) => 'https://opendart.fss.or.kr/api/list.json?crtfc_key=' + enc(K) + '&page_count=1', ok: (t) => /"status"\s*:\s*"0(00|13)"/.test(t) },
  { k: 'BIZINFO_API_KEY', org: '기업마당', url: (K) => 'https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do?crtfcKey=' + enc(K) + '&dataType=json&searchCnt=1', ok: (t) => /"jsonArray"|pblancNm/.test(t) },
  { k: 'NABO_API_KEY', org: '국회예산정책처', url: (K) => 'https://www.nabostats.go.kr/openapi/Sttsapitbl.do?KEY=' + enc(K) + '&Type=json&pIndex=1&pSize=1', ok: (t) => /INFO-000|"row"\s*:/i.test(t) },
  { k: 'SEOUL_API_KEY', org: '서울 열린데이터광장', url: (K) => 'http://openapi.seoul.go.kr:8088/' + enc(K) + '/json/SeoulPublicLibraryInfo/1/1/', ms: 25000, ok: (t) => /INFO-000/.test(t) },
  { k: 'GG_DATA_API_KEY', org: '경기데이터드림', url: (K) => 'https://openapi.gg.go.kr/RegionMnyFacltStus?KEY=' + enc(K) + '&Type=json&pIndex=1&pSize=1', ok: (t) => /INFO-000|"row"\s*:/i.test(t) },
  { k: 'NEIS_API_KEY', org: '나이스 교육정보', url: (K) => 'https://open.neis.go.kr/hub/schoolInfo?KEY=' + enc(K) + '&Type=json&pIndex=1&pSize=1', ok: (t) => /INFO-000/.test(t) },
  { k: 'SCHOOLINFO_API_KEY', org: '학교알리미', url: (K) => 'https://www.schoolinfo.go.kr/openApi.do?apiKey=' + enc(K) + '&apiType=0&pbanYr=2025&schulKndCode=02&sidoCode=11&sggCode=11110', ok: (t) => /"resultCode"\s*:\s*"success"|"list"\s*:\s*\[/i.test(t) },
  { k: 'NL_API_KEY', org: '국립중앙도서관', url: (K) => 'https://www.nl.go.kr/NL/search/openApi/search.do?key=' + enc(K) + '&apiType=json&pageNum=1&pageSize=1&kwd=' + encodeURIComponent('지방재정'), ok: (t) => /"total"\s*:|"result"\s*:/.test(t) && !/"error_code"/.test(t) },
  { k: 'NTIS_API_KEY', org: 'NTIS', url: (K) => 'https://www.ntis.go.kr/rndopen/openApi/public_project?apprvKey=' + enc(K) + '&collection=project&displayCnt=1&query=' + encodeURIComponent('지방재정'), ok: (t) => /<TOTALHITS>|<RESULT>/i.test(t) && !/ERROR/i.test(t.slice(0, 300)) },
  { k: 'KOPIS_API_KEY', org: '공연예술통합전산망', url: (K) => 'http://www.kopis.or.kr/openApi/restful/pblprfr?service=' + enc(K) + '&stdate=' + today() + '&eddate=' + today() + '&cpage=1&rows=1', ok: (t) => /<dbs>/.test(t) && !/returncode/i.test(t) },
  { k: 'EX_API_KEY', org: '한국도로공사', url: (K) => 'https://data.ex.co.kr/openapi/restinfo/hiwaySvarInfoList?key=' + enc(K) + '&type=json&numOfRows=1&pageNo=1', ok: (t) => /"code"\s*:\s*"SUCCESS"/i.test(t) },
  { k: 'KMA_API_KEY', org: '기상청 API허브', url: (K) => 'https://apihub.kma.go.kr/api/typ01/url/kma_sfctm2.php?stn=0&help=0&authKey=' + enc(K), ok: (t, s) => s === 200 && /#\s*YYMMDDHHMI|^\s*\d{12}/m.test(t) },
  { k: 'FOODSAFETY_API_KEY', org: '식품안전나라', url: (K) => 'http://openapi.foodsafetykorea.go.kr/api/' + enc(K) + '/I2500/json/1/1', ok: (t) => /"CODE"\s*:\s*"INFO-000"/.test(t) },
  { k: 'KAKAO_REST_API_KEY', org: '카카오 로컬', url: () => 'https://dapi.kakao.com/v2/local/search/address.json?query=' + encodeURIComponent('강진군청'), h: () => ({ Authorization: 'KakaoAK ' + env('KAKAO_REST_API_KEY') }), ok: (t) => /"documents"/.test(t) },
  { k: 'NAVER_CLIENT_ID', org: '네이버 검색', url: () => 'https://openapi.naver.com/v1/search/news.json?display=1&query=' + encodeURIComponent('강진군'), h: () => ({ 'X-Naver-Client-Id': env('NAVER_CLIENT_ID'), 'X-Naver-Client-Secret': env('NAVER_CLIENT_SECRET') }), ok: (t) => /"items"/.test(t) },
  { k: 'YOUTH_KEY', org: '온통청년', url: (K) => 'https://www.youthcenter.go.kr/go/ythip/getPlcy?apiKeyNm=' + enc(K) + '&rtnType=json&pageNum=1&pageSize=1', ok: (t) => /"result"/.test(t) && !/errorCode/.test(t) },
  { k: 'WORK24_JOB_KEY', org: '고용24 채용정보', url: (K) => 'https://www.work24.go.kr/cm/openApi/call/wk/callOpenApiSvcInfo210L01.do?authKey=' + enc(K) + '&callTp=L&returnType=XML&startPage=1&display=1', ok: (t) => /<total>/.test(t) && !/<error>/.test(t) },
];
// 부르지 않고 등록 여부만 보는 키와 그 이유
const NOCALL = {
  GOOGLE_PLACES_API_KEY: '호출마다 과금될 수 있어 점검에서 부르지 않음', GEMINI_API_KEY: 'AI 호출 한도 보호', GROQ_API_KEY: 'AI 호출 한도 보호', RESEND_API_KEY: '알림 메일 발송(챗봇·예산 알림·관리자 경보)에 씀 — 없으면 메일이 안 나감', MAIL_FROM: '알림 메일 보내는 주소', MAIL_TO: '알림 메일 받는 주소(없으면 기본값)', TELEGRAM_BOT_TOKEN: '관리자 경보 텔레그램', ADMIN_KEY: '관리자 화면', CRON_SECRET: '예약 작업 인증', REPORT_TOKEN: '점검 보고 인증', KV_REST_API_URL: '저장소(Redis)', UPSTASH_REDIS_REST_URL: '저장소(Redis, 다른 이름)', YOUTH_API_KEY: 'YOUTH_KEY 예비 이름', GOV_API_KEY: '예비 이름', DATA_API_KEY: '예비 이름',
  UTIC_API_KEY: '등록 IP(호남 사무실)에서만 응답 — 서버 IP 추가 승인 필요', SCIENCEON_AUTH_KEY: '등록 MAC 기기에서만 호출됨', SCIENCEON_CLIENT_ID: 'ScienceON 짝 값', SCIENCEON_MAC: 'ScienceON 짝 값',
  KAKAO_JS_KEY: '화면용 키(등록 도메인에서만 작동)', SGIS_CONSUMER_SECRET: 'SGIS_CONSUMER_KEY 점검에 같이 씀', NAVER_CLIENT_SECRET: 'NAVER_CLIENT_ID 점검에 같이 씀',
  G2B_API_KEY: '나라장터 계약 화면(/api/contract)에서 씀', G2B_API_KEY2: '나라장터 계약 화면(/api/contract)에서 씀',
  YOUTH_FCS_KEY: '/api/live?selfcheck=1 에서 점검', YOUTH_WAY_KEY: '/api/live?selfcheck=1 에서 점검', YOUTH_CONTENT_KEY: '/api/live?selfcheck=1 에서 점검', YOUTH_ASMT_KEY: '/api/live?selfcheck=1 에서 점검', YOUTH_SPACE_KEY: '/api/live?selfcheck=1 에서 점검',
  WORK24_KEYS_JSON: '자료별 키 묶음(JSON)', KCISA_KEYS_JSON: '자료별 키 묶음(JSON)', KCISA_CURATOR_API_KEY: '문화공공데이터광장 자료별 주소 확인 후 연결', KRM_API_KEY: '호출 주소 확인 후 연결',
  SAFEMAP_API_KEY: '지도 타일(WMS)용', KOROAD_API_KEY: 'TAAS 승인 4종 주소 확인 후 연결', NGII_API_KEY: '지도 타일용'
};

function scrubAll(s) {
  s = String(s || '');
  for (const k of ALL_KEYS) {
    const v = env(k); if (!v || v.length < 6) continue;
    s = s.split(v).join('***');
    try { const d = decodeURIComponent(v); if (d !== v) s = s.split(d).join('***'); } catch (e) { /* 그대로 */ }
    s = s.split(encodeURIComponent(v)).join('***');
  }
  return s;
}

async function probe(p) {
  const K = env(p.k);
  if (!K) return { k: p.k, org: p.org, state: 'no_key' };
  const t0 = Date.now();
  try {
    const h = Object.assign({ 'User-Agent': 'Mozilla/5.0 (keycheck)', Accept: 'application/json,application/xml,text/xml,*/*' }, typeof p.h === 'function' ? p.h() : (p.h || {}));
    const r = await fetch(p.url(K), { headers: h, signal: AbortSignal.timeout(p.ms || 12000) });
    let text = await r.text();
    if (p.scrubExtra) text = text.replace(p.scrubExtra, '"accessToken":"***"');
    const good = !!p.ok(text, r.status);
    return { k: p.k, org: p.org, state: good ? 'ok' : 'fail', http: r.status, ms: Date.now() - t0, head: scrubAll(text.replace(/\s+/g, ' ')).slice(0, good ? 80 : 220) };
  } catch (e) {
    return { k: p.k, org: p.org, state: 'error', ms: Date.now() - t0, head: scrubAll(String(e && (e.cause && e.cause.code || e.name) || e)).slice(0, 120) };
  }
}

async function checkAll() {
  const res = await Promise.all(PROBES.map(probe));
  const called = new Set(PROBES.map((p) => p.k));
  const others = ALL_KEYS.filter((k) => !called.has(k)).map((k) => {
    const v = env(k);
    let extra = '';
    if (v && /_JSON$/.test(k)) { try { const j = JSON.parse(v); extra = '키 묶음 ' + (Array.isArray(j) ? j.length : Object.keys(j).length) + '개'; } catch (e) { extra = 'JSON 해석 실패'; } }
    return { k, state: v ? 'set' : 'no_key', note: [NOCALL[k] || '', extra].filter(Boolean).join(' · ') };
  });
  const n = (s) => res.filter((r) => r.state === s).length;
  return { at: new Date().toISOString(), summary: { called: res.length, ok: n('ok'), fail: n('fail'), error: n('error'), no_key: n('no_key') + others.filter((o) => o.state === 'no_key').length, set_only: others.filter((o) => o.state === 'set').length }, called: res, registered: others };
}

module.exports = { checkAll, env, scrubAll };
