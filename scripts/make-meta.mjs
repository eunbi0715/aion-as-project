// site.json → index.html · robots.txt · CNAME(루트와 public 양쪽). 값을 바꾸면 `npm run meta` 로 다시 만든다.
import { readFileSync, writeFileSync } from 'node:fs';

const s = JSON.parse(readFileSync('site.json', 'utf8'));
const guard = readFileSync('scripts/fresh-guard.html', 'utf8');
const url = `https://${s.domain}`;
const name = `${s.title} — AGENT HARNESS LAB 프로젝트 ${s.no}`;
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
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="${s.desc}" />
    <meta name="author" content="DreamIT Biz" />
    <meta name="theme-color" content="#14233b" />
    <meta name="robots" content="${meta}" />
    <link rel="canonical" href="${url}/" />
    <meta property="og:url" content="${url}/" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${name}" />
    <meta property="og:description" content="${s.desc}" />
    <meta property="og:image" content="${url}/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:site_name" content="AGENT HARNESS LAB" />
    <meta name="twitter:card" content="summary_large_image" />
    <title>${name}</title>
    <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
    <style>
      /* 첫 화면 — 번들을 받는 동안 빈 페이지가 보이지 않게 한다. React 가 그리면서 지운다 */
      #boot-shell { min-height: 100vh; display: flex; flex-direction: column; font-family: Pretendard, 'Apple SD Gothic Neo', sans-serif; background: #f6f8fb; }
      #boot-shell .b-band { background: #14233b; color: #fff; padding: 18px 24px; font-weight: 800; font-size: 18px; }
      #boot-shell .b-msg { margin: auto; color: #475569; font-size: 15px; }
    </style>
  </head>
  <body>
    <div id="root"><div id="boot-shell"><div class="b-band">${s.title}</div><p class="b-msg">불러오는 중입니다</p></div></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
writeFileSync('index.html', html);
writeFileSync('public/robots.txt', robots);
writeFileSync('CNAME', s.domain + '\n');
writeFileSync('public/CNAME', s.domain + '\n');
writeFileSync('public/.nojekyll', '');
console.log('meta:', s.id, s.domain, 'robots=' + s.robots);
