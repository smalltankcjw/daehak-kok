const origin = 'https://www.adiga.kr';
const years = [2024, 2025, 2026];
const plain = value => value.replace(/<[^>]*>/g, '').replace(/&(?:nbsp|#160);/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/대학교/g, '대');
const number = value => /^\d+(?:\.\d+)?$/.test(value ?? '') ? Number(value) : null;

async function load(path, params) {
  const url = new URL(path, origin);
  url.search = new URLSearchParams(params);
  const response = await fetch(url, {signal: AbortSignal.timeout(9000), redirect: 'error'});
  if (!response.ok) throw new Error('Source returned ' + response.status);
  return response;
}

async function findDepartments(school, major) {
  const query = {search:major, sort:'$relevance', sortType:'desc', sortYear:'', reSearch:'',
    accuracySearch:'', exceptSearch:'', checkMiss:'1', limit:'30'};
  const matches = new Map();
  for (let offset = 0; offset < 120; offset += 30) {
    const response = await load('/man/sch/majorInfo2.do', {...query,offset:String(offset)});
    const {result} = await response.json() ?? {};
    if (!Array.isArray(result?.rows)) throw new Error('Unexpected department catalog');
    for (const {fields:f} of result.rows) {
      const name = plain(f.UNIV_ALL_NM_SORT || f.UNIV_ALL_NM || '');
      const department = plain(f.CMMN_SUBJCT_NM_SORT || f.CMMN_SUBJCT_NM || '');
      if (!normalize(name).includes(normalize(school)) || !normalize(department).includes(normalize(major))) continue;
      if (!/^\d{7}$/.test(f.UNV_CD) || !/^\d{7}$/.test(f.RCU_CD)) continue;
      matches.set(f.UNV_CD + '/' + f.RCU_CD, {id:f.UNV_CD, code:f.RCU_CD, name, department});
    }
    if (offset + 30 >= Number(result.total_count) || matches.size >= 12) break;
  }
  return [...matches.values()].slice(0,12);
}

function parseRows(html) {
  const table = html.split('id="tbResult"')[1];
  if (!table) throw new Error('Unexpected result page');
  const body = table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)?.[1];
  if (!body) throw new Error('Result table missing');
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].flatMap(row => {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => plain(cell[1]));
    if (cells.length < 8 || !cells[2]) return [];
    // The full portal row has 80 cells. Suppressed results use a shorter row with colspan.
    const cut = cells.length !== 80 ? null
      : cells[0].startsWith('수시') ? number(cells[15])
      : cells[0].startsWith('정시') ? number(cells[44]) : null;
    return [{season:cells[0], type:cells[1], track:cells[2], seats:number(cells[5]), ratio:number(cells[6]), cut}];
  });
}

async function loadYear(id, code, year) {
  const path = '/ucp/cls/uni/classUnivAdmssPopup.do';
  const params = {unvCd:id, ruCd:code, searchSyr:String(year)};
  const url = origin + path + '?' + new URLSearchParams(params);
  try {
    const html = await (await load(path,params)).text();
    const rows = parseRows(html);
    const pages = [...new Set([...html.matchAll(/onclick="fnSearch\((\d+)\)"/g)]
      .map(match => Number(match[1])).filter(page => page > 1 && page <= 5))];
    const rest = await Promise.allSettled(pages.map(async page =>
      parseRows(await (await load(path,{...params,'pagination.currentPage':String(page)})).text())));
    return {year,url,rows:rows.concat(...rest.filter(r=>r.status==='fulfilled').map(r=>r.value)),
      partial:rest.some(r=>r.status==='rejected') || /onclick="fnSearch\((?:[6-9]|\d{2,})\)"/.test(html)};
  } catch {
    return {year,url,rows:[],error:true};
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/') return new Response(page, {headers:{'content-type':'text/html; charset=utf-8'}});
    if (request.method !== 'GET') return new Response(null,{status:405});
    try {
      if (url.pathname === '/api/departments') {
        const school = url.searchParams.get('school')?.trim() ?? '';
        const major = url.searchParams.get('major')?.trim() ?? '';
        if (!normalize(school) || !normalize(major) || school.length > 60 || major.length > 60) {
          return Response.json({error:'대학과 학과 이름을 입력해 주세요.'},{status:400});
        }
        const saved = snapshot.filter(item=>normalize(item.name).includes(normalize(school)) &&
          normalize(item.department).includes(normalize(major)));
        let departments;
        if (saved.length && url.hostname !== '127.0.0.1') {
          departments = saved;
        } else {
          try {
            departments = await findDepartments(school,major);
          } catch (error) {
            if (!saved.length) throw error;
            departments = saved;
          }
        }
        return Response.json({departments:departments.map(({id,code,name,department})=>({id,code,name,department}))});
      }
      if (url.pathname === '/api/results') {
        const id = url.searchParams.get('id') ?? '';
        const code = url.searchParams.get('code') ?? '';
        if (!/^\d{7}$/.test(id) || !/^\d{7}$/.test(code)) return Response.json({}, {status:400});
        const saved = snapshot.find(item=>item.id===id&&item.code===code);
        if (saved && url.hostname !== '127.0.0.1') return Response.json({years:saved.years,snapshot:true});
        const results = await Promise.all(years.map(year=>loadYear(id,code,year)));
        const useSaved = saved && results.some(result=>result.error||result.partial);
        return Response.json({years:useSaved?saved.years:results,snapshot:Boolean(useSaved)});
      }
      return new Response(null,{status:404});
    } catch {
      return Response.json({error:'어디가 실시간 연결에 실패했습니다. 예시로 서울대 통계학과의 저장된 공식 입결을 검색하거나 아래 원본 링크를 이용해 주세요.'},{status:502});
    }
  }
};
