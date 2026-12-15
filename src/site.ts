import raw from '../site.json';

export const SITE = raw as { id: string; no: string; prefix: string; title: string; desc: string; domain: string };
/** 사내에서 쓰는 AI 도구 주소. 비워 두면 「AI 도구 열기」 단추를 숨긴다(6차: 수업용 챗봇 연결 해제) */
export const CHATBOT_URL = '';
