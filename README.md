# AS 접수 · 처리 관리 (ah-project05)

고객 유지보수(AS) 요청을 받은 자리에서 적고, 담당 배정 · 처리 · 완료까지 한 줄로 따라갑니다. 목표 기한과 분기 KPI, 주간 리포트를 바로 계산하고, 기존 AS 대장과 같은 26칸 · 같은 값으로 내보냅니다.
사이트: https://ah-project05.dreamitbiz.com/

```sh
npm install
npm run dev      # 개발
npm test         # 계산 · 엑셀 읽기 확인 (가상 대장 1,500줄을 그 자리에서 만들어 읽는다)
node scripts/xlsx-fixture.mjs 가상대장.xlsx 1500   # 올려 볼 가상 대장 파일 만들기
npm run build    # 빌드
```

데이터는 브라우저에만 저장됩니다(「설정 > 데이터 관리」에서 JSON 백업 · 복원, 「리포트 > AS대장 내려받기」에서 엑셀 대장 파일). 기존 대장은 「설정 > 데이터 관리 > 기존 대장 가져오기」에서 엑셀 파일(.xlsx)을 올려 한 번에 가져옵니다 — 파일은 브라우저 안에서만 읽습니다.

메뉴: 대시보드 `#/home` · 요청 관리 `#/list` · 신규 접수 `#/new` · 기준 정보 `#/master` · 리포트 `#/weekly`(주간 보고) · `#/weekly/ledger`(AS대장 내려받기) · 설정 `#/settings` · 사용 안내 `#/guide`. 예전 주소 `#/ledger` 는 `#/weekly/ledger` 로 열립니다. 자세한 내용은 `CLAUDE.md`.
