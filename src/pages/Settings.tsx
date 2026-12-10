import { useEffect, useRef, useState } from 'react';
import { download, today } from '../lib/io';
import { clearAll, load } from '../lib/store';
import { fmtSize, roomFor } from '../domain/storage';
import { usedChars } from '../saveRoom';
import { SaveAlert } from './parts';
import { ConfirmButton, Field, Notice, PageHead } from '../shell/ui';
import { DEFAULT_KPI, DELAY_OK_MAX, DELAY_PARTIAL_MAX, isYmd, type Settings as S } from '../domain/as';
import { KPI_NAMES, type KpiId } from '../domain/kpi';
import { looksLikeData, migrate } from '../domain/migrate';
import { emptyData, sampleData } from '../data/sample';
import { useData } from '../useData';

function Holidays({ value, onCommit }: { value: string[]; onCommit: (v: string[]) => void }) {
  const joined = value.join(', ');
  const [v, setV] = useState(joined);
  useEffect(() => setV(joined), [joined]);
  const list = v.split(/[,\s]+/).filter(Boolean);
  const bad = list.filter((d) => !isYmd(d));
  return (
    <Field label="쉬는 날" hint={bad.length ? `읽을 수 없는 날짜: ${bad.join(', ')}` : '쉼표로 나눠 YYYY-MM-DD 로 적습니다. 주말은 적지 않아도 됩니다.'}>
      <input className="input" aria-label="쉬는 날" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => onCommit([...new Set(list.filter(isYmd))].sort())} />
    </Field>
  );
}

const KPI_ROWS: { id: KpiId; unit: string; word: string }[] = [
  { id: 'avgDays', unit: '일', word: '이하' }, { id: 'doneRate', unit: '%', word: '이상' }, { id: 'okRate', unit: '%', word: '이상' },
  { id: 'checkRate', unit: '%', word: '이상' }, { id: 'fitRate', unit: '%', word: '이상' }, { id: 'preventRate', unit: '%', word: '이상' },
];

export function Settings() {
  const { data, setData, asOf, saveFailed } = useData();
  const s = data.settings;
  const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  // 앱이 새 판으로 바뀔 때 따로 남겨 둔, 옮기기 전 자료(1차 판 · 2차 판)
  const olds = ([['data_v1', '1차 판'], ['data_v2', '2차 판'], ['data_v3', '3차 판']] as const).map(([k, label]) => ({ label, raw: load<unknown>(k, null) })).filter((x) => x.raw != null);
  const room = roomFor(usedChars(), 0, 0);
  const up = (p: Partial<S>) => setData((d) => ({ ...d, settings: { ...d.settings, ...p } }));
  const num = (v: string, min = 0) => { const n = Math.floor(Number(v || 0)); return Number.isFinite(n) && n >= min ? n : null; };

  const importJson = async (f: File) => {
    try {
      const raw: unknown = JSON.parse(await f.text());
      if (!looksLikeData(raw)) throw new Error('형식');
      const m = migrate(raw, today());   // 옛 판에서 내보낸 파일이면 지금 판으로 옮겨서 넣는다
      setData(m.data);
      setMsg(`가져왔습니다. 요청 ${m.data.tickets.length}건 · 고객사 ${m.data.master.customers.length}곳 · 설치장비 ${m.data.master.equips.length}개.${m.changed ? ' 옛 판 파일이라 지금 판으로 옮겼습니다: ' + m.notes.join(' ') : ''}`);
    } catch {
      setMsg('이 앱에서 내보낸 JSON 파일이 아닙니다. 가져오지 않았습니다.');
    }
  };

  return (
    <>
      <PageHead title="설정 · 자료" lead="날을 세는 규칙과 KPI 목표를 정하고, 자료를 파일로 내보내거나 가져옵니다. 자료는 이 브라우저에만 저장됩니다." />
      <SaveAlert on={saveFailed} />
      {msg && <Notice tone={msg.includes('아닙니다') ? 'bad' : 'ok'}>{msg}</Notice>}

      <section className="card" data-card="ledger-rule">
        <div className="card__head"><h3>대장에 나가는 값</h3><span className="hint">엑셀 대장과 같은 방식입니다</span></div>
        <dl className="kv">
          <dt>SLA(일)</dt><dd>처리시작일부터 처리완료일까지 <strong>실제로 걸린 날</strong>. <strong>주말만 빼고</strong> 시작일과 완료일을 모두 넣어 셉니다(엑셀 NETWORKDAYS 와 같습니다 — 당일 처리 1일, 수요일에 시작해 다음 화요일에 끝내면 5일). 공휴일은 빼지 않습니다. 처리시작일이 비어 있으면 접수일부터 셉니다.</dd>
          <dt>지연여부</dt><dd>{DELAY_OK_MAX}일 이하 「지연없음」 · {DELAY_OK_MAX + 1}~{DELAY_PARTIAL_MAX}일 「일부지연」 · {DELAY_PARTIAL_MAX + 1}일 이상 「완전지연」 · 완료일이 없으면 「미처리」</dd>
          <dt>고객확인</dt><dd>처리완료일과 확인자가 모두 있으면 「확인」, 아니면 「미확인」</dd>
          <dt>적합성</dt><dd>미확인이거나 완료일이 없거나 보류이면 「부적합」, 나머지는 「적합」</dd>
          <dt>상태</dt><dd>접수 · 담당 배정 → 「접수」, 처리 중 · 고객 대기 → 「진행중」, 처리완료 → 「처리완료」, 보류 → 「보류」</dd>
          <dt>옛 대장의 끝난 건</dt><dd>대장에 적혀 있던 「SLA(일)」 · 「지연여부」 · 「고객확인」 · 「적합성」을 그대로 둡니다. 이미 보고한 실적과 숫자가 달라지지 않게 하려는 것이고, 그런 건에는 「대장 값 유지」 표시가 붙습니다.</dd>
        </dl>
        <label className="checkline"><input type="checkbox" checked={s.ledgerHolidays} onChange={(e) => up({ ledgerHolidays: e.target.checked })} />「SLA(일)」을 셀 때 아래 「쉬는 날」도 뺀다 <span className="hint">— 꺼 두는 것이 처음 값입니다. 대장은 공휴일을 빼지 않고 주말만 뺍니다.</span></label>
        {s.ledgerHolidays && <Notice tone="warn">켜 둔 동안에는 「SLA(일)」 · 「지연여부」가 <strong>대장과 달라집니다</strong>. 대장은 주말만 빼기 때문입니다. 대장과 같은 값을 쓰려면 꺼 주세요.</Notice>}
      </section>

      <section className="card" data-card="target-rule">
        <div className="card__head"><h3>목표 기한</h3><span className="hint">앱 안에서만 쓰는 값입니다. 대장에는 나가지 않습니다</span></div>
        <div className="grid grid--side">
          <div className="stack">
            <div className="tablewrap">
              <table className="tbl tbl--edit">
                <thead><tr><th>우선순위</th><th>목표 기한(일)</th><th className="l" /></tr></thead>
                <tbody>
                  {s.priorities.map((p, i) => (
                    <tr key={i}>
                      <td><input className="cellin" style={{ textAlign: 'left' }} aria-label={`우선순위 ${i + 1} 이름`} value={p.name} onChange={(e) => up({ priorities: s.priorities.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })} /></td>
                      <td><input className="cellin" inputMode="numeric" aria-label={`${p.name} 목표 기한(일)`} value={String(p.sla)} onChange={(e) => { const n = num(e.target.value); if (n != null) up({ priorities: s.priorities.map((x, k) => (k === i ? { ...x, sla: n } : x)) }); }} /></td>
                      <td className="l">{s.priorities.length > 1 && <ConfirmButton className="btn btn--sm btn--danger" label="지우기" confirm="한 번 더" onConfirm={() => up({ priorities: s.priorities.filter((_, k) => k !== i) })} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row"><button type="button" className="btn btn--sm" onClick={() => up({ priorities: [...s.priorities, { name: `우선순위 ${s.priorities.length + 1}`, sla: 3 }] })}>우선순위 더하기</button></div>
            <p className="hint">대장의 우선순위는 「긴급」 · 「일반」 두 가지입니다. 여기서 일수를 바꿔도 이미 접수한 요청의 목표 기한은 바뀌지 않습니다(요청마다 따로 고칠 수 있습니다).</p>
          </div>
          <div className="stack">
            <div className="form">
              <div className="field">
                <span className="field__label">날 세는 방법</span>
                <div className="seg" role="group" aria-label="날 세는 방법">
                  <button type="button" className={s.bizDays ? 'is-on' : ''} onClick={() => up({ bizDays: true })}>영업일</button>
                  <button type="button" className={!s.bizDays ? 'is-on' : ''} onClick={() => up({ bizDays: false })}>달력일</button>
                </div>
                <span className="field__hint">영업일은 주말과 쉬는 날을 세지 않습니다.</span>
              </div>
              <Field label="「기한 임박」으로 보는 남은 날" hint={`남은 날이 ${s.soon}일 이하면 임박`}>
                <input className="input input--num" inputMode="numeric" aria-label="기한 임박 기준" value={String(s.soon)} onChange={(e) => { const n = num(e.target.value); if (n != null) up({ soon: n }); }} />
              </Field>
            </div>
            <Holidays value={s.holidays} onCommit={(v) => up({ holidays: v })} />
            <div className="form">
              <Field label="기준일" hint={s.asOf ? '이 날짜를 오늘로 보고 계산합니다' : `비워 두면 오늘(${today()})`}>
                <input className="input" type="date" aria-label="기준일" value={s.asOf} onChange={(e) => up({ asOf: e.target.value })} />
              </Field>
              <div className="row"><button type="button" className="btn" disabled={!s.asOf} onClick={() => up({ asOf: '' })}>오늘로 되돌리기</button></div>
            </div>
          </div>
        </div>
        <Notice tone="info">목표 기한은 <strong>접수 다음 날부터</strong> 처리완료일(진행 중이면 기준일 {asOf})까지 세고, 「고객 대기」와 「보류」로 둔 기간은 뺍니다(건 다음 날부터 푼 날까지, 겹친 날은 한 번만). 넘기면 「기한 넘김」으로 표시할 뿐, 대장의 「지연여부」와는 다른 값입니다.</Notice>
      </section>

      <section className="card" data-card="kpi-target">
        <div className="card__head"><h3>분기 KPI 목표</h3><span className="hint">「현황」과 「주간 리포트」의 달성 여부에 씁니다</span></div>
        <div className="tablewrap">
          <table className="tbl tbl--edit">
            <thead><tr><th>지표</th><th>목표</th><th className="l" /></tr></thead>
            <tbody>
              {KPI_ROWS.map((k) => (
                <tr key={k.id}>
                  <td>{KPI_NAMES[k.id]}</td>
                  <td><input className="cellin" inputMode="decimal" aria-label={`${KPI_NAMES[k.id]} 목표`} value={String(s.kpi[k.id])} onChange={(e) => { const n = Number(e.target.value || 0); if (Number.isFinite(n) && n >= 0 && (k.unit === '일' || n <= 100)) up({ kpi: { ...s.kpi, [k.id]: n } }); }} /></td>
                  <td className="l">{k.unit} {k.word}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row"><button type="button" className="btn btn--sm" onClick={() => up({ kpi: { ...DEFAULT_KPI } })}>처음 목표로</button></div>
      </section>

      <section className="card">
        <div className="card__head"><h3>자료 내보내기 · 가져오기</h3></div>
        <div className="row">
          <button type="button" className="btn btn--pri" onClick={() => download(`AS관리_자료_${today()}.json`, JSON.stringify(data, null, 2), 'application/json')}>자료 내보내기 (JSON)</button>
          <button type="button" className="btn" onClick={() => file.current?.click()}>자료 가져오기</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ''; }} />
          {olds.map((o) => <button key={o.label} type="button" className="btn" onClick={() => download(`AS관리_자료_옮기기전_${o.label.replace(' ', '')}.json`, JSON.stringify(o.raw, null, 2), 'application/json')}>옮기기 전 자료 받기 — {o.label} (JSON)</button>)}
        </div>
        <p className="hint" data-room>저장 용량 <strong>{fmtSize(room.now)}</strong> / 어림 한도 {fmtSize(room.quota)} ({room.pct}%) · 요청 {data.tickets.length}건. 자료는 이 브라우저의 저장 공간에 들어 있고, 한도는 브라우저마다 조금씩 다릅니다. {room.near ? '한도에 가깝습니다 — 파일로 받아 두고, 「대장 내보내기」 아래 「연도별 보관 · 덜어 내기」로 오래된 끝난 건을 덜어 주세요.' : '한도를 넘겨 저장하지 못하면 화면 위에 바로 알립니다.'}</p>
        <p className="hint">JSON 파일에는 요청 · 기준 정보 · 설정이 모두 들어 있습니다. 다른 기기로 옮기거나 다른 사람에게 넘길 때 씁니다. 옛 판에서 내보낸 파일도 가져올 수 있습니다. 엑셀 대장 모양으로 받으려면 「대장 내보내기」를 씁니다.{olds.length > 0 && ' 앱이 새 판으로 바뀌기 전의 자료를 이 브라우저에 따로 남겨 두었습니다.'} 옛 대장 엑셀 파일은 「대장 내보내기」의 「옛 대장 가져오기」에서 올립니다.</p>
        <p className="hint" data-shared-note>여러 부서가 함께 쓰는 공용 저장은 이 판에 없습니다. 회사 IT 담당의 확인(회사 계정 로그인 · 앱 등록 · 관리자 동의)이 나올 때까지는 <strong>한 자리에서만 접수</strong>합니다 — 자료는 이 브라우저에만 있고, 다른 자리와는 위 JSON 파일로 주고받습니다(가져오면 그 자리의 자료를 통째로 바꿉니다).</p>
      </section>

      <section className="card">
        <div className="card__head"><h3>처음으로</h3></div>
        <div className="row">
          <ConfirmButton label="예시 자료 다시 넣기" confirm="지금 자료를 지우고 예시를 넣습니다" onConfirm={() => { clearAll(); setData(sampleData(today())); setMsg('예시 자료를 다시 넣었습니다.'); }} />
          <ConfirmButton label="모두 지우고 빈 대장으로 시작" confirm="지금 자료를 모두 지웁니다" onConfirm={() => { clearAll(); setData(emptyData()); setMsg('모두 지웠습니다. 「기준 정보」에서 고객사와 설치장비부터 올려 주세요.'); }} />
        </div>
        <p className="hint">예시 자료의 고객사 · 사람 · 요청은 모두 지어낸 것입니다. 지우기 전에 내보내기를 해 두면 되돌릴 수 있습니다. 빈 대장에도 구분 · 요청 경로 · 부서 · 처리방법의 고르는 값은 들어 있습니다.</p>
      </section>
    </>
  );
}
