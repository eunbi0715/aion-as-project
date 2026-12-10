import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base 는 상대 경로 './' — 주소가 `#/탭` 방식이라 페이지 경로가 바뀌지 않으므로,
// GitHub Pages 하위 경로(eunbi0715.github.io/aion-as-project/)와 커스텀 도메인(맨 위 '/') 양쪽에서 같은 빌드가 뜬다.
export default defineConfig({ base: './', plugins: [react()] });
