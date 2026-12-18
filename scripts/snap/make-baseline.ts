// 바꾸기 전 계산 결과를 scripts/fixtures/calc-baseline.json 에 떠 둔다. 기준 코드(5판 작업 전 auto-intake 4ff2f44)에서 한 번만 돌렸다.
// 실행: npx vite-node scripts/snap/make-baseline.ts -- --write
import { writeFileSync, readFileSync } from 'node:fs';
import { migrate } from '../../src/domain/migrate';
import { sampleData } from '../../src/data/sample';
import { snap, SNAP_ON } from './snap';

const out: Record<string, unknown> = { sample: snap(sampleData(SNAP_ON)) };
for (const v of [1, 2, 3, 4]) out['v' + v] = snap(migrate(JSON.parse(readFileSync(`scripts/fixtures/v${v}-sample.json`, 'utf8')), SNAP_ON).data);
if (process.argv.includes('--write')) writeFileSync('scripts/fixtures/calc-baseline.json', JSON.stringify(out));
