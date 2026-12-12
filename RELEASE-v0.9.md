# v0.8–v0.9: 기획 · 성과

- 강의 공식 기반 초안: 이문공호, 첫 3초, 30초 3/5/15/7 구조, 헤드 3개와 공감·이익·호기심 평가, 촬영 지시, 캡션, 카드뉴스 8장 기획. 자동 초안은 규칙 기반이며 별점은 성과 예측이 아니다. 검토 후 비공개 콘텐츠로 등록한다.
- 선택형 OpenAI Responses API: `STUDIO_AI_ENABLED=1`, `STUDIO_AI_API_KEY`, `STUDIO_AI_MODEL` 설정 필요. 별도 API 비용 발생 가능성에 동의한 관리자 요청만 전달. 공급자 응답 형식 검사와 45초 타임아웃; 모의 응답만 검증. 외부 AI는 기본 비활성. 확인된 고객 사실만 사용하며 광고 표현에 대한 사람 검수가 필요하다.
- SNS 성과: 실제 게시 링크가 있는 콘텐츠별/플랫폼별/월별 비중복 기록을 수동 입력 또는 플랫폼 내보내기 자료에서 입력. 자동 합산·분모 일치 비율·미측정 표시·보고 범위·고객 공유·인쇄. 누적값을 반복 입력하지 않는다. 고객은 공유한 본인 콘텐츠 및 공유한 성과 기록만 읽는다. 자동 SNS API 수집은 계정 권한 연결 이후 별도 구현해야 한다.
- PostgreSQL: `studio_private.performance` 추가, RLS와 기존 전용 backend role 정책 유지. 기존 SQLite 자동 테이블 생성. 기존 DB는 백업 후 동일 schema SQL 재적용. 실제 Supabase 서버 접속 TLS 검증을 해제하지 않는다.
- Render: `APP_ORIGIN` 미설정 시 Render가 제공하는 `RENDER_EXTERNAL_URL`을 사용. 기존 서비스와 별도 데이터베이스. 운영 환경에서는 강제 HTTPS, 지정된 backend role, 영구 PostgreSQL을 사용한다. 관리자 초기 비밀번호, DB 접속 문자열 및 AI 키는 공개 저장소에 넣지 않는다.
- 실제 Google OAuth/AI/SNS 연결, 사용자 브라우저 종단간 확인, 고객별 Drive 권한은 독립 검증 대상이다.
