import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 커스텀 도메인이라 base 는 '/' (전역 CLAUDE.md §4)
export default defineConfig({ base: '/', plugins: [react()] });
