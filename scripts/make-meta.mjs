// site.json → index.html · robots.txt · CNAME(루트와 public 양쪽). 값을 바꾸면 `npm run meta` 로 다시 만든다.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const s = JSON.parse(readFileSync('site.json', 'utf8'));
const guard = readFileSync('scripts/fresh-guard.html', 'utf8');
// 공유 미리보기 그림은 전체 주소라야 메신저가 가져온다. 도메인이 없으면 배포 주소(url)를 쓴다(CNAME 은 domain 이 있을 때만).
const url = s.domain ? `https://${s.domain}` : s.url || '.';
const name = `${s.title} — ATENSYSTEM`;
// robots: none = 모두 막음 / search = 일반 검색만 / all = 모두 허용 (검색 로봇 허용 여부)
const meta = s.robots === 'none' ? 'noindex, nofollow' : 'index, follow';
const AI = ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-Web', 'anthropic-ai', 'PerplexityBot', 'Google-Extended', 'CCBot', 'Bytespider', 'Amazonbot', 'Applebot-Extended', 'meta-externalagent'];
const robots = s.robots === 'none'
  ? 'User-agent: *\nDisallow: /\n'
  : s.robots === 'search'
    ? AI.map((a) => `User-agent: ${a}\nDisallow: /\n`).join('\n') + '\nUser-agent: *\nAllow: /\n'
    : 'User-agent: *\nAllow: /\n';

const html = `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <!-- fresh-guard v3 — 배포 직후에도 강력 새로고침 없이 새 화면을 보이게 한다. 원본: dreamit-1000/scripts/fresh-guard/guard.html -->
${guard.replace(/\n$/, '')}
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="${s.desc}" />
    <meta name="author" content="ATENSYSTEM" />
    <meta name="theme-color" content="#F3F3F1" />
    <meta name="robots" content="${meta}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${name}" />
    <meta property="og:description" content="${s.desc}" />
    <meta property="og:image" content="${url}/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:site_name" content="ATENSYSTEM" />
    <meta name="twitter:card" content="summary_large_image" />
    <title>${name}</title>
    <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
    <style>
      /* 첫 화면 — 번들을 받는 동안 빈 페이지가 보이지 않게 한다. React 가 그리면서 지운다.
         app.css 보다 먼저 보이므로 색 · 크기를 직접 적는다. 바탕 · 사이드바 · 로고는 app.css 의 토큰, .side, .logo, .mtop 과 같은 값이다 */
      body { margin: 0; background: #F3F3F1; }
      #boot-shell { box-sizing: border-box; min-height: 100vh; display: grid; grid-template-columns: 248px minmax(0, 1fr); font-family: 'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; font-size: 14px; line-height: 1.5; letter-spacing: -0.01em; color: #1C1C1A; background: #F3F3F1; }
      #boot-shell .b-side { box-sizing: border-box; background: #FFFFFF; border-right: 1px solid #E8E7E3; padding: 24px 20px 20px; }
      #boot-shell .b-logo { display: flex; align-items: center; gap: 10px; padding: 2px 4px; }
      #boot-shell .b-mark { width: 32px; height: 32px; border-radius: 8px; background: #1C1C1A; color: #fff; display: grid; place-items: center; font-size: 12px; font-weight: 700; flex: none; }
      #boot-shell .b-text { display: grid; line-height: 1.3; }
      #boot-shell .b-text strong { font-size: 14px; font-weight: 700; }
      #boot-shell .b-text span { font-size: 12px; color: #9A9893; letter-spacing: 0.02em; }
      #boot-shell .b-msg { margin: auto; color: #6B6A66; }
      @media (max-width: 860px) {
        #boot-shell { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; }
        #boot-shell .b-side { display: flex; align-items: center; min-height: 56px; padding: 0 20px; border-right: 0; border-bottom: 1px solid #E8E7E3; }
      }
    </style>
  </head>
  <body>
    <div id="root"><div id="boot-shell"><div class="b-side"><div class="b-logo"><span class="b-mark" aria-hidden="true">CS</span><span class="b-text"><strong>${s.title}</strong><span>ATENSYSTEM</span></span></div></div><p class="b-msg" role="status">불러오는 중입니다</p></div></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
writeFileSync('index.html', html);
writeFileSync('public/robots.txt', robots);
// 사내 운영: 도메인이 정해지면 site.json 의 domain 에 적는다. 비어 있으면 CNAME 을 만들지 않는다.
if (s.domain) { writeFileSync('CNAME', s.domain + '\n'); writeFileSync('public/CNAME', s.domain + '\n'); }
else { rmSync('CNAME', { force: true }); rmSync('public/CNAME', { force: true }); }
writeFileSync('public/.nojekyll', '');
console.log('meta:', s.id, s.domain, 'robots=' + s.robots);
