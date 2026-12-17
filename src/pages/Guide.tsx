import { PageHead } from '../shell/ui';
import { DELAY_OK_MAX, DELAY_PARTIAL_MAX } from '../domain/as';

// 6차: 역할별 업무 순서 중심으로 다시 썼다. 계산 원리는 「설정 > AS대장 계산 방식」 도움말에 둔다.
export function Guide() {
  return (
    <div className="guide">
      <PageHead title="사용 안내" lead="고객 유지보수 요청을 접수부터 완료 · 기록까지 처리하는 방법입니다." />

      <div className="grid grid--3">
        <section className="card">
          <h3>접수 담당</h3>
          <ol className="steps">
            <li><span><strong>신규 접수</strong>에서 고객사 · 요청자 · 요청유형 · 요청내용을 입력합니다.</span></li>
            <li><span>받은 메일 · 문자는 <strong>자동 입력</strong>에 붙여 넣으면 접수 항목이 채워집니다. 주황색 항목만 선택하고 바로 접수합니다.</span></li>
            <li><span><strong>요청 관리</strong>에서 처리 부서 · 담당자 · 구분을 지정해 배정합니다.</span></li>
          </ol>
        </section>
        <section className="card">
          <h3>처리 담당</h3>
          <ol className="steps">
            <li><span><strong>대시보드</strong>에서 내 담당 요청을 확인합니다.</span></li>
            <li><span>작업을 시작하면 <strong>처리 중</strong>으로, 고객 회신이 필요하면 <strong>고객 대기</strong>로 변경합니다.</span></li>
            <li><span>처리방법 · 처리결과 · 공수 · H/W · 확인자를 입력하고 <strong>처리완료</strong>로 변경합니다. 오류 유형은 재발방지도 입력합니다.</span></li>
          </ol>
        </section>
        <section className="card">
          <h3>관리자</h3>
          <ol className="steps">
            <li><span><strong>기준 정보</strong>에 고객사 · 설치장비 · 담당자를 등록합니다. 많으면 ‘엑셀로 일괄 등록’에서 양식 받기 → 작성 → 올리기 순서로 등록합니다. 요청 경로 · 구분 · 처리방법 값은 <strong>설정 &gt; 선택 항목</strong>에서 변경합니다.</span></li>
            <li><span><strong>대시보드 · 리포트</strong>에서 기한 초과 건과 분기 KPI를 확인합니다.</span></li>
            <li><span><strong>리포트 &gt; AS대장 내려받기</strong>에서 매주 올해 전체 엑셀 파일을 받아 회사 공유 폴더에 보관합니다.</span></li>
          </ol>
        </section>
      </div>

      <section className="card">
        <h3>단계별 필수 항목</h3>
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>단계</th><th className="l">필수 항목</th></tr></thead>
            <tbody>
              <tr><td>접수</td><td className="l">접수일 · 고객사 · 요청자 · 요청내용 · 요청유형 · 접수자 · 이관자</td></tr>
              <tr><td>담당 배정</td><td className="l">처리담당부서 · 담당자 · 구분</td></tr>
              <tr><td>처리 중</td><td className="l">처리시작일(기본값: 접수일)</td></tr>
              <tr><td>처리완료</td><td className="l">처리완료일 · 처리방법 · 처리결과 · 처리 공수 · H/W(없으면 ‘해당 없음’) · 확인자 · 재발방지(오류 유형만)</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>기한과 지연 기준</h3>
        <dl className="kv">
          <dt>목표 기한</dt><dd>긴급 1일 · 일반 3일(영업일). 고객 대기 · 보류 기간은 제외합니다. 화면의 ‘기한 넘김’ · ‘기한 임박’ 표시에만 쓰입니다.</dd>
          <dt>지연여부</dt><dd>AS대장 기준입니다. 처리 소요일 {DELAY_OK_MAX}일 이하 지연없음 · {DELAY_PARTIAL_MAX}일 이하 일부지연 · 그 이상 완전지연.</dd>
          <dt>고객확인</dt><dd>처리완료일과 확인자가 모두 입력되면 ‘확인’으로 기록됩니다.</dd>
        </dl>
      </section>

      <section className="card">
        <h3>자주 묻는 질문</h3>
        <dl className="kv">
          <dt>자동 입력은 어떻게 채우나요</dt><dd>AI 없이 기준 정보의 고객사 · 장비 이름(다른 이름 포함), 고객사의 메일 도메인, 메일 서명으로 채웁니다. 근거가 없는 항목은 비워 두고 주황색으로 표시합니다. 붙여 넣은 글은 밖으로 보내지 않습니다.</dd>
          <dt>메일의 고객사가 기준 정보에 없을 때</dt><dd>자동 입력의 고객사 줄에서 ‘새로 등록’을 누르면 바로 등록되고 이 접수에 선택됩니다. 메일 도메인을 함께 등록하면 다음부터 같은 도메인 메일은 그 고객사로 채워집니다. 도메인은 기준 정보 &gt; 고객사 편집에서도 변경합니다.</dd>
          <dt>요청내용 다듬기(AI)</dt><dd>선택 기능입니다. AI 요청문을 복사해 사내 AI 도구에 보내고, 돌아온 답변을 붙여 넣어 확인합니다. 요청내용과 비어 있는 항목만 채우고, 이미 선택한 값은 바꾸지 않습니다.</dd>
          <dt>장비와 무관한 요청</dt><dd>H/W 에서 ‘해당 없음’을 선택합니다.</dd>
          <dt>상태를 잘못 바꿨을 때</dt><dd>처리완료 건은 ‘다시 열기’로 처리 중으로 되돌릴 수 있습니다. 변경 내역은 이력에 남습니다.</dd>
          <dt>AS대장 엑셀은 어떻게 갱신하나요</dt><dd>리포트 &gt; AS대장 내려받기에서 올해 전체를 엑셀 파일로 받습니다. 기존 대장 시트의 데이터 영역(2행~끝)을 지우고 받은 파일의 2행부터 붙여 넣으면 KPI 수식 시트가 그대로 계산합니다.</dd>
          <dt>엑셀 대장을 직접 고쳐도 되나요</dt><dd>고치지 않습니다. AS대장은 시스템에서 덮어쓰기로 운영하므로, 엑셀에서 고친 내용은 다음 덮어쓰기 때 사라집니다. 고칠 내용은 요청 관리에서 해당 요청을 고친 뒤 다시 내보냅니다. 이미 엑셀에서 고쳤다면 덮어쓰기 전에 그 내용을 먼저 시스템에 반영해 주세요.</dd>
          <dt>데이터 백업</dt><dd>설정 &gt; 데이터 백업(JSON)을 주 1회 이상 받아 공유 폴더에 보관합니다.</dd>
          <dt>문의</dt><dd>경영지원팀</dd>
        </dl>
      </section>
    </div>
  );
}
