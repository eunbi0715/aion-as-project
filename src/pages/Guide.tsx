import { PageHead } from '../shell/ui';
import { DELAY_OK_MAX, DELAY_PARTIAL_MAX } from '../domain/as';
import { DEFAULT_EXPIRE_SOON } from '../domain/contract';

// 6차: 역할별 업무 순서 중심으로 다시 썼다. 계산 원리는 「설정 > AS대장 계산 방식」 도움말에 둔다.
export function Guide() {
  return (
    <div className="guide">
      <PageHead title="사용 안내" lead="고객 유지보수 요청을 접수부터 완료 · 기록까지 처리하는 방법입니다." />

      <div className="grid grid--3">
        <section className="card">
          <h3>접수 담당</h3>
          <ol className="steps">
            <li><span><strong>신규 접수</strong>에서 고객사를 검색해 선택하고(이름 · 초성 · 코드), 그 고객사의 장비를 선택합니다. 요청자 · 요청유형 · 요청내용을 입력합니다. 위에 뜨는 <strong>유지보수 판정</strong>을 확인합니다.</span></li>
            <li><span>받은 메일 · 문자는 <strong>자동 입력</strong>에 붙여 넣으면 접수 항목이 채워집니다. 주황색 항목만 선택하고 바로 접수합니다.</span></li>
            <li><span>접수하면서 <strong>처리담당부서</strong>를 선택합니다(필수). 담당자를 알면 같이 선택하고, 모르면 비워 두면 <strong>요청 관리</strong>에서 지정합니다.</span></li>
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
            <li><span>아래 <strong>등록 순서</strong>대로 고객사 · 품목 · 설치장비 · 계약을 등록하고, 신규 고객사 · 장비 등록 요청을 처리합니다. 부서 · 담당자는 <strong>기준 정보</strong>, 요청 경로 · 구분 · 처리방법 · 계약 유형은 <strong>설정 &gt; 선택 항목</strong>에서 관리합니다.</span></li>
            <li><span><strong>대시보드</strong>에서 기한 초과 건 · 분기 KPI · <strong>계약 확인 필요</strong>(만료 임박 · 기간 외 접수 · 판정 보류 · 장비 등록 요청)를 확인합니다.</span></li>
            <li><span><strong>리포트 &gt; AS대장 내려받기</strong>에서 매주 올해 전체 엑셀 파일을 받아 회사 공유 폴더에 보관합니다.</span></li>
          </ol>
        </section>
      </div>

      <section className="card" data-guide="register">
        <h3>고객사 · 품목 · 설치장비 · 계약 등록 순서</h3>
        <ol className="steps">
          <li><span><strong>고객사 관리</strong>에서 고객사를 추가합니다. 사업장이 여러 곳이면 사업장도 등록합니다. 고객사 코드는 자동으로 붙습니다.</span></li>
          <li><span><strong>장비 관리</strong>에서 품목(H/W · S/W)을 등록합니다. 품목코드는 자동으로 붙고 바꿀 수 없습니다. 제품군은 설정 &gt; 선택 항목에서 먼저 만듭니다. 고객사별 · 인치별 대수는 <strong>설치 현황</strong> 탭에서 보고 엑셀로 받습니다.</span></li>
          <li><span>S/W 는 버전마다 품목을 따로 등록합니다. 품명과 모델명(버전)을 나눠 적습니다(예: 품명 SO, 모델명 2.2v). 고객사의 버전을 아직 모르면 장비를 추가할 때 확인 상태의 <strong>임시</strong>를 체크하고, 확인한 뒤 고객사 상세의 <strong>버전 확인</strong>으로 확정합니다. 버전이 오르면 <strong>버전 올리기</strong>를 씁니다. 이전 장비는 사용 안 함으로 남고 지난 요청의 이름은 그대로입니다.</span></li>
          <li><span>같은 고객사가 둘로 등록되어 있으면 고객사 관리의 <strong>병합</strong>으로 합칩니다. 이름과 품목이 같은 장비는 하나로 합치고 설치 위치 · 수량을 이어 붙입니다.</span></li>
          <li><span>고객사 상세 &gt; <strong>설치장비</strong>에 품목을 선택해 장비를 등록합니다(설치 위치별 수량 · 설치일). 여러 곳에 있으면 <strong>위치 추가</strong>로 줄을 늘립니다. 무상보증 개월이 있는 품목은 설치일로 하자보수(자동)가 계산됩니다.</span></li>
          <li><span>고객사 상세 &gt; <strong>유지보수 계약</strong>에 계약을 등록합니다(기간 · 범위 H/W · S/W · 대상 장비). 대상 장비를 비우면 범위 안 장비 전체입니다. 점검 주기 · 부품비 · 과업 범위도 입력합니다. 갱신할 때는 그 계약의 <strong>갱신 계약 추가</strong>를 누르면 기간과 조건이 채워집니다.</span></li>
          <li><span>확정 전 값은 확인 상태를 <strong>임시</strong>로 등록합니다(엑셀은 맨 뒤 ‘확인 상태’ 열, 빈칸은 확정). 임시 수량은 확정 합계에 더하지 않습니다. 나중에 확정본 엑셀을 올리면 임시인 설치장비 · 계약만 <strong>교체</strong>되고 확정된 값은 바뀌지 않습니다. 확정본의 빈칸은 빈칸으로 바뀌니 미리보기에서 바뀌는 칸을 확인하고, 등록 전에 백업 파일을 받아 둡니다. 이미 접수된 요청의 판정은 바뀌지 않으므로, 교체 뒤에 보이는 요청을 열어 <strong>판정 변경</strong> 또는 <strong>판정이 맞음</strong>을 선택합니다.</span></li>
          <li><span>건수가 많으면 각 화면의 <strong>엑셀로 일괄 등록</strong>에서 고객사 → 품목 → 설치장비 → 계약 순서로 올립니다. <strong>통합 등록</strong>을 선택하면 네 시트가 든 파일 하나를 이 순서로 한 번에 등록합니다. 이미 등록된 고객사는 빈 항목만 채우고, 계약 담당자가 다르면 체크한 줄만 바꿉니다. 설치장비 · 계약 시트에는 코드 대신 고객사 이름 · 품목 이름을 적어도 됩니다. 같은 장비가 여러 층에 있으면 같은 장비 이름으로 위치마다 한 줄씩 적습니다. 수량을 모르면 비워 둡니다(수량 미확인).</span></li>
        </ol>
      </section>

      <section className="card" data-guide="judge">
        <h3>유지보수 판정 규칙</h3>
        <p className="hint">접수일을 기준으로 위에서부터 차례로 봅니다. 판정은 접수를 막지 않고, 접수할 때의 값이 요청에 저장됩니다(나중에 계약이 바뀌어도 다시 계산하지 않습니다).</p>
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>순서</th><th className="l">조건</th><th className="l">판정</th></tr></thead>
            <tbody>
              <tr><td>1</td><td className="l wrapcell">접수일에 유효한 계약이 건별 유상뿐임</td><td className="l">유상(범위 외)</td></tr>
              <tr><td>2</td><td className="l wrapcell">유효한 계약이 없고, 자동갱신 계약의 종료일이 지남(갱신 여부를 확인)</td><td className="l">확인 필요</td></tr>
              <tr><td>3</td><td className="l wrapcell">접수일에 유효한 계약(하자보수 포함)이 없음 · 시작 예정 계약만 있음</td><td className="l">유상(기간 외)</td></tr>
              <tr><td>4</td><td className="l wrapcell">장비를 선택하지 않음 · 목록에 없는 장비(등록 요청) · 요청유형 ‘문의’</td><td className="l">확인 필요</td></tr>
              <tr><td>5</td><td className="l wrapcell">선택한 장비 중 하나라도 계약 범위(H/W · S/W)나 대상 장비 밖 (예: S/W 계약인데 H/W 선택)</td><td className="l">유상(범위 외)</td></tr>
              <tr><td>6</td><td className="l wrapcell">모두 범위 안이고, 근거 계약의 부품비가 별도이며 H/W 를 선택함</td><td className="l">무상(범위 내) + H/W 부품비 별도</td></tr>
              <tr><td>7</td><td className="l wrapcell">그 밖</td><td className="l">무상(범위 내)</td></tr>
            </tbody>
          </table>
        </div>
        <dl className="kv">
          <dt>근거 계약</dt><dd>선택한 장비를 모두 포함하는 계약입니다. 여럿이면 종료일이 늦은 계약입니다. 종료까지 {DEFAULT_EXPIRE_SOON}일(설정값) 이하이면 무상이어도 D-n 을 함께 표시합니다.</dd>
          <dt>남은 날</dt><dd>H/W · S/W 중 먼저 끝나는 쪽까지 셉니다. 종료일 다음 날까지 시작하는 갱신 계약이 있으면 이어진 계약의 종료일로 셉니다(예: 상반기 · 하반기 계약은 하반기 종료일).</dd>
          <dt>부품비 별도</dt><dd>판정은 무상이고, ‘H/W 부품비 별도’와 무상 지원 한도를 함께 표시합니다.</dd>
          <dt>판정 변경</dt><dd>처리 담당 · 관리자가 요청 상세에서 사유를 적고 변경합니다. 이력에 ‘판정: 이전 → 변경 (사유)’가 남습니다.</dd>
          <dt>유상 건</dt><dd>처리 칸에 청구여부 · 견적금액 · 견적발송일을 입력할 수 있습니다(선택).</dd>
          <dt>AS대장</dt><dd>판정은 26개 항목에 들어가지 않습니다. 필요하면 설정 &gt; AS대장 계산의 ‘판정 열 포함’을 켜면 맨 오른쪽에 판정 · 계약번호 · 품목코드가 붙습니다.</dd>
        </dl>
      </section>

      <section className="card">
        <h3>단계별 필수 항목</h3>
        <div className="tablewrap">
          <table className="tbl">
            <thead><tr><th>단계</th><th className="l">필수 항목</th></tr></thead>
            <tbody>
              <tr><td>접수</td><td className="l">접수일 · 고객사 · 요청자 · 요청내용 · 요청유형 · 접수자 · 처리담당부서 (이관자는 접수자와 같게 자동, 담당자는 선택)</td></tr>
              <tr><td>담당 배정</td><td className="l">처리담당부서 · 담당자 · 구분 (접수 때 담당자까지 고르면 바로 이 단계)</td></tr>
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
          <dt>자동 입력은 어떻게 채우나요</dt><dd>AI 없이 기준 정보의 고객사 · 장비 이름(다른 이름 포함), 메일 서명으로 채웁니다. 근거가 없는 항목은 비워 두고 주황색으로 표시합니다. 붙여 넣은 글은 밖으로 보내지 않습니다.</dd>
          <dt>고객사 담당자 연락처는 어디에 저장하나요</dt><dd>유지보수 계약 담당자만 이름 · 전화 · 이메일을 저장하고, 실무 창구는 부서 · 직함만 저장합니다. 고객사 관리 &gt; 고객사 상세에서 보고 편집합니다. AS대장 · 주간 보고 · 설치 현황 파일에는 나가지 않지만 백업 파일에는 들어 있으니 사내 공유 폴더에만 보관합니다.</dd>
          <dt>고객사 · 장비가 목록에 없을 때</dt><dd>접수 화면에서 직접 입력할 수 없습니다. 고객사는 ‘신규 고객사 등록 요청’, 장비는 ‘목록에 없는 장비 등록 요청’을 남기면 관리자가 고객사 관리 · 장비 관리에서 등록합니다. 메일에 다르게 적히는 고객사 이름은 고객사 관리 &gt; 고객사 편집의 ‘다른 이름’에 등록합니다.</dd>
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
