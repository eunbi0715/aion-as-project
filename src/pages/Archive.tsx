// 오래된 끝난 건을 연도별 대장 파일로 보관한 뒤 덜어 내는 칸(4차). 덜어 내기는 되돌릴 수 없어, 조건은 모두 domain/archive.ts 의 prune 이 지킨다.
// 5차: 보관 파일을 엑셀(.xlsx)로도 받는다(요청자: 기존 대장과 같은 엑셀로). CSV 도 남겨 둔다. 어느 쪽을 받아도 덜어 내기 조건은 같다.
import { useState } from 'react';
import { download, toCsv, today } from '../lib/io';
import { Badge, ConfirmButton, Notice } from '../shell/ui';
import type { Data } from '../domain/as';
import { archiveHead, archiveName, archiveRows, archiveXlsx, lastOldYear, markArchived, oldYears, prune } from '../domain/archive';
import { XLSX_TYPE } from '../domain/xlsxWrite';

/** 바이트로 된 파일 받기(엑셀) — 공용 lib/io 의 download 는 글자만 받으므로 이 화면에 둔다 */
function downloadBytes(name: string, bytes: Uint8Array, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
import { LEDGER_EXTRA } from '../domain/ledger';

export function ArchiveCard({ data, setData, asOf }: { data: Data; setData: (n: Data | ((p: Data) => Data)) => void; asOf: string }) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const years = oldYears(data, asOf);
  const last = lastOldYear(asOf);
  const save = (year: string, fmt: 'csv' | 'xlsx') => {
    if (fmt === 'xlsx') downloadBytes(archiveName(year, 'xlsx'), archiveXlsx(data, year, asOf), XLSX_TYPE);
    else download(archiveName(year, 'csv'), toCsv([archiveHead(data), ...archiveRows(data, year, asOf)]), 'text/csv;charset=utf-8');
    setData((d) => markArchived(d, year, today(), fmt));
    setChecked((c) => ({ ...c, [year]: false }));
    setMsg(null);
  };
  const drop = (year: string) => {
    const r = prune(data, year, asOf, !!checked[year], today());
    if (!r.ok) { setMsg({ tone: 'bad', text: r.why + ' 덜어 내지 않았습니다.' }); return; }
    setData(r.data);
    setMsg({ tone: 'ok', text: `${year}년에 접수한 끝난 건 ${r.removed}건을 덜어 냈습니다. 보관한 대장 파일은 잘 두세요 — 다시 넣으려면 위 「옛 대장 가져오기」에 그 엑셀 파일을 올리거나 줄을 복사해 붙여 넣습니다.` });
  };

  return (
    <section className="card" data-card="archive">
      <div className="card__head"><h3>연도별 보관 · 덜어 내기</h3><span className="hint">연 1회 — {last}년까지 접수한 끝난 건이 대상입니다</span></div>
      <p className="hint">시스템에는 올해와 지난해 자료만 둡니다(기준일 {asOf}). 그보다 오래된 해의 <strong>끝난 건</strong>을 그 해의 대장 파일로 받아 보관한 뒤 덜어 냅니다. 끝나지 않은 건은 덜어 내지 않습니다. 덜어 내기는 <strong>되돌릴 수 없어</strong>, 대장 파일을 받고 → 파일을 열어 건수를 확인했다고 표시한 뒤에만 할 수 있습니다.</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {years.length === 0 ? <p className="hint" data-archive-none>덜어 낼 해가 없습니다 — {last}년까지 접수한 요청이 없습니다.</p> : (
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>접수한 해</th><th>끝난 건</th><th>끝나지 않아 남는 건</th><th className="l">대장 파일</th><th className="l">덜어 내기</th></tr></thead>
            <tbody>
              {years.map((y) => (
                <tr key={y.year} data-year={y.year}>
                  <td>{y.year}년</td>
                  <td>{y.closed}건</td>
                  <td>{y.open}건</td>
                  <td className="l">
                    <div className="row">
                      <button type="button" className="btn btn--sm btn--pri" disabled={!y.closed} data-archive-xlsx={y.year} onClick={() => save(y.year, 'xlsx')}>{y.year}년 대장 파일 받기 (엑셀)</button>
                      <button type="button" className="btn btn--sm" disabled={!y.closed} data-archive-csv={y.year} onClick={() => save(y.year, 'csv')}>CSV 로 받기</button>
                      {y.archive && y.fresh && <Badge tone="ok">받음 {y.archive.at} · {y.archive.n}건{y.archive.fmt === 'xlsx' ? ' · 엑셀' : ' · CSV'}</Badge>}
                      {y.archive && !y.fresh && y.closed > 0 && <Badge tone="warn">받은 뒤 자료가 바뀜 — 다시 받기</Badge>}
                      {!y.archive && y.closed > 0 && <Badge tone="mute">아직 받지 않음</Badge>}
                    </div>
                  </td>
                  <td className="l">
                    {y.closed === 0 ? <span className="hint">덜어 낼 끝난 건이 없습니다</span> : !y.fresh ? <span className="hint">대장 파일을 먼저 받아 주세요</span> : (
                      <div className="stack">
                        <label className="checkline"><input type="checkbox" checked={!!checked[y.year]} onChange={(e) => setChecked({ ...checked, [y.year]: e.target.checked })} />받은 파일을 열어 {y.closed}건이 들어 있는 것을 확인했습니다</label>
                        {checked[y.year]
                          ? <ConfirmButton className="btn btn--sm btn--danger" label={`${y.year}년 끝난 건 ${y.closed}건 덜어 내기`} confirm={`되돌릴 수 없습니다 — 한 번 더 누르면 ${y.closed}건을 지웁니다`} onConfirm={() => drop(y.year)} />
                          : <button type="button" className="btn btn--sm" disabled>{y.year}년 끝난 건 {y.closed}건 덜어 내기</button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">대장 파일에는 대장 26칸과 앱 전용 칸({LEDGER_EXTRA.join(' · ')})이 들어갑니다. 엑셀 파일은 시트 하나에 머리 줄(굵게)과 끝난 건이 들어 있고, 날짜는 대장처럼 2024-03-05 모양의 글자로 적힙니다. 엑셀과 CSV 의 내용은 같으니 편한 쪽으로 받으세요. 상태를 옮긴 기록과 메모는 대장 파일에 없습니다 — 남겨 두려면 덜어 내기 전에 「설정 · 자료」의 「자료 내보내기 (JSON)」도 받아 두세요.</p>
      {data.settings.pruned.length > 0 && (
        <ul className="logs" data-pruned>
          {data.settings.pruned.map((p, i) => <li key={i}><span className="nowrap">{p.at}</span><span>{p.year}년에 접수한 끝난 건 {p.n}건을 덜어 냈습니다</span></li>)}
        </ul>
      )}
    </section>
  );
}
