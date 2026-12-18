# 🗡️ 레지스탕스 아발론: 온라인 (The Resistance: Avalon Online)

오프라인 마피아 류 보드게임인 **레지스탕스 아발론(The Resistance: Avalon)** 을 브라우저 환경에서 5~10인의 플레이어가 실시간으로 즐길 수 있도록 구현한 웹 애플리케이션입니다.

별도의 백엔드 서버 구축 없이 **Vite 기반 모듈형 프론트엔드**와 **Firebase Realtime Database**만으로 실시간 상태 동기화와 게임 진행을 처리합니다. 스마트폰 단독 플레이는 물론, 태블릿·노트북·모니터에 띄워 모두가 함께 보는 **공용 보드 화면**도 선택적으로 지원합니다.

---

## 🚩 실행 (Play)
[https://singwithgame.github.io/avalon_new/](https://singwithgame.github.io/avalon_new/)

---

## 📌 주요 기능 (Key Features)

### 1. 실시간 멀티플레이 로비 및 방 관리
* **방 생성 및 입장:** 충돌 방지 로직이 적용된 **숫자 6자리 방 코드**로 프라이빗 룸을 생성하고 입장합니다.
* **세션 복구 및 자동 방장 인계:** 새로고침이나 모바일 백그라운드 전환 후 복귀해도 기존 자리와 암호화 개인키를 자동으로 복원합니다. 방장이 이탈하더라도 남은 플레이어가 트랜잭션을 통해 자동으로 방장 권한을 인계받습니다.

### 2. 공용 보드 화면 (`#/board/방코드`)
* **별도 URL 실시간 동기화:** 대기실·로비·게임 헤더에서 버튼 한 번으로 공용 보드를 새 창에 띄울 수 있으며, 게임 진행에 따라 새로고침 없이 자동 반영됩니다.
* **16:9 가로 화면 최적화:** 태블릿·노트북·모니터에서 스크롤 없이 한 화면에 라운드 보드, 부결 트랙, 현재 단계, 플레이어 순번, 진행 기록을 표시합니다.
* **비밀 정보 완전 차단:** 공용 보드는 읽기 전용으로 동작하며, 개인 직업·비밀 시야·미공개 투표·개인 원정 카드는 절대 노출하지 않습니다.
* **투표 기록 표시 토글:** 대기실 방장 설정에서 `공용 보드 투표 기록 표시` 옵션을 켜고 끌 수 있습니다. (OFF 시 과거 개별 찬반 투표자는 숨기고 원정대 구성·가결/부결 결과·원정 성공/실패 장수만 표시)
* **모바일 단독 플레이 유지:** 공용 보드는 선택 사항이며, 기존처럼 각자 스마트폰만으로도 게임을 100% 진행할 수 있습니다.

### 3. 아발론 핵심 규칙 구현
* **가변 인원 지원 (5~10인):** 인원수에 따른 선·악 비율, 라운드별 원정 정원, 7인 이상 4라운드 실패 2장 규칙, 원정대 5회 연속 부결 시 악 진영 승리 규칙을 적용했습니다.
* **직업 및 시야 규칙:** 멀린, 퍼시벌, 아서왕의 신하(선 진영) / 어새신, 모르가나, 모드레드, 오베론, 모드레드의 수하(악 진영)의 시야 및 정원 검증을 지원합니다.
* **안전한 진행 제어:** 비밀 원정 시 선 진영은 '성공'만 제출할 수 있으며, 어새신 암살 단계에서는 본인과 알려진 악 진영 동료가 지목 대상에서 제외됩니다.

### 4. Web Crypto 암호화 및 마크다운 기록 보관소
* **데이터 암호화 저장:** Web Crypto API(RSA-OAEP + AES-GCM)를 사용해 플레이어 직업과 원정 카드를 암호화하여 Firebase에 저장합니다. *(무로그인·자동 방장 인계 구조를 지원하는 친교 모임용 경량 보호 수준으로, DB를 직접 조회했을 때 평문이 노출되지 않도록 설계되었습니다.)*
* **기록 보관소 (History Vault):** 게임 종료 후 전체 진행 내역을 마크다운 문서로 자동 저장하며, 관리자 비밀번호 확인 후 열람·복사·삭제할 수 있습니다. 렌더링 시 `DOMPurify`로 HTML 새니타이징을 적용합니다.

---

## 🛠️ 기술 스택 (Tech Stack)

* **Frontend:** HTML5, CSS3, Vanilla JavaScript (ES6+ Modules)
* **Build Tool:** Vite
* **Backend & DB:** Firebase Realtime Database
* **Libraries & Security:** Web Crypto API, `marked`, `dompurify`
* **Testing:** Playwright (`@playwright/test`)

---

## 🚀 나만의 아발론 서버 만들기 (How to Fork & Deploy)

본 프로젝트는 누구나 저장소를 복사해 자신만의 아발론 온라인 웹앱을 운영할 수 있습니다.

### 1. 저장소 포크(Fork) 및 클론(Clone)
```bash
git clone https://github.com/<본인계정>/avalon_new.git
cd avalon_new
npm install
```

### 2. Firebase 연동
1. [Firebase Console](https://console.firebase.google.com/)에서 새 프로젝트를 만들고 **Realtime Database**를 생성합니다.
2. 웹 앱을 등록한 뒤 발급된 `firebaseConfig` 값을 루트의 [`firebase-config.js`](./firebase-config.js)에 입력합니다.
3. **(권장 보안 설정)** Firebase Console > **Authentication > Sign-in method**에서 **익명(Anonymous)** 로그인을 활성화하고, 루트의 [`database.rules.json`](./database.rules.json) 템플릿에서 `CHANGE_ME_ADMIN_PASSWORD`를 본인의 관리자 비밀번호로 변경해 Realtime Database 규칙에 적용합니다. *(익명 인증을 켜지 않은 기존 환경에서도 하위 호환으로 동작합니다.)*

### 3. 로컬 실행 및 테스트
```bash
# 로컬 개발 서버 실행
npm run dev

# 경량 단위 테스트 (규칙·암호화·공용 보드 보안·XSS 검증)
npm run test:unit

# 프로덕션 빌드
npm run build

# Playwright E2E 테스트 (관리자 비밀번호 환경변수 필요)
AVALON_ADMIN_PWD="설정한_관리자_비밀번호" npm test
```

### 4. 배포 (GitHub Pages / Vercel / Netlify)
* `npm run build` 실행 시 `dist/` 폴더에 정적 파일이 생성됩니다.
* GitHub Pages의 다른 저장소 이름으로 배포하거나 루트 도메인(Vercel, Netlify 등)에 배포할 경우 [`vite.config.js`](./vite.config.js)의 `base` 경로를 배포 경로에 맞게 수정해 주세요 (예: 루트 배포 시 `base: '/'`).

---

## 📜 라이선스 (License)

* **소스 코드 라이선스:** 본 프로젝트의 소스 코드는 [**MIT License**](./LICENSE)를 따릅니다. 누구나 자유롭게 열람, 수정, 재배포 및 활용할 수 있습니다.
* **원작 IP 안내:** 구현된 'The Resistance: Avalon'의 게임 규칙, 명칭 및 세계관에 대한 지적재산권(IP)은 원작사인 **Indie Boards & Cards**에 있습니다. 본 코드를 활용해 서비스를 운영하실 때는 원작의 상표권 및 저작권을 침해하지 않도록 유의해 주세요.

---

*✨ 이 프로젝트는 AI 파트너와 함께 **바이브코딩(Vibe Coding)**으로 기획, 설계, 개발되었습니다.*
