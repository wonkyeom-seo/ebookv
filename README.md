# ebookv

공개형 교과서 PDF를 원본 파일 노출 없이 이미지 기반으로 열람하는 Node.js 뷰어입니다.

## 특징

- `/pdf/{subject}/*.pdf` 구조를 스캔해서 과목별 도서관을 구성
- 브라우저에는 원본 PDF 대신 서버 렌더링 `WEBP` 페이지만 전달
- 확대/축소, 단일 페이지, 2쪽 보기, 텍스트 검색, 텍스트 레이어 지원
- `Helmet`, 익명 세션 쿠키, same-origin 검사, rate limit, print 차단 적용
- 렌더 결과와 텍스트 좌표는 `cache/` 아래에 서버 캐시

## 요구 사항

- Node.js 18+
- Linux VPS 기준 Poppler 도구 설치
- 필수 명령어: `pdfinfo`, `pdftocairo`, `pdftotext`

Ubuntu 예시:

```bash
sudo apt-get update
sudo apt-get install -y poppler-utils
```

## 시작

```bash
npm install
npm run dev
```

개발 서버:

- API: `http://localhost:4000`
- Web: `http://localhost:5173`

프로덕션 빌드:

```bash
npm run build
npm run start
```

## 폴더 구조

- `pdf/`: 원본 교과서 PDF 저장소
- `cache/render/`: 페이지 이미지 캐시
- `cache/text/`: 텍스트 레이어 캐시
- `apps/server`: Fastify API 및 렌더러
- `apps/web`: React 뷰어

## 환경 변수

- `PORT`: 서버 포트, 기본값 `4000`
- `HOST`: 서버 바인드 주소, 기본값 `0.0.0.0`
- `PDF_DIR`: PDF 루트 디렉터리, 기본값 `<workspace>/pdf`
- `CACHE_DIR`: 캐시 루트 디렉터리, 기본값 `<workspace>/cache`
- `PDF_RENDER_CONCURRENCY`: 렌더/텍스트 추출 동시성, 기본값 `2`
- `SESSION_COOKIE_NAME`: 익명 세션 쿠키 이름, 기본값 `ebookv_sid`
- `SESSION_SECRET`: 세션 서명 시드, 미지정 시 서버 시작 시 랜덤 생성

## 보안 모델

- PDF 원본은 정적 파일로 공개하지 않음
- API는 익명 세션 쿠키가 있는 same-origin 요청만 허용
- 이미지와 텍스트 응답은 `Cache-Control: no-store`로 전달
- `Ctrl+P` 및 인쇄 미리보기에서 본문 출력 차단

이 프로젝트는 원본 PDF 유출 난도를 높이는 것이 목적입니다. 로그인, 워터마크, 텍스트 레이어 비활성화가 없으므로 화면 캡처나 복사까지 완전 차단하지는 않습니다.
