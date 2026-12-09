// 發佈到 GitHub Pages：建置後把 dist/ 的內容強制推到 gh-pages 分支。
// 用法：npm run deploy
import { execSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const dist = join(root, 'dist');
const remote = execSync('git remote get-url origin', { cwd: root }).toString().trim();
const rev = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();

run('npm run build', { cwd: root });
// 告訴 GitHub Pages 不要用 Jekyll 處理（否則 . 開頭的檔案會被略過）
writeFileSync(join(dist, '.nojekyll'), '');

const gitDir = join(dist, '.git');
if (existsSync(gitDir)) rmSync(gitDir, { recursive: true, force: true });
run('git init -q -b gh-pages', { cwd: dist });
run('git add -A', { cwd: dist });
run(`git commit -q -m "發佈 ${rev}"`, { cwd: dist });
run(`git push -f -q "${remote}" gh-pages`, { cwd: dist });
rmSync(gitDir, { recursive: true, force: true });
console.log(`\n已發佈 ${rev} 到 gh-pages 分支`);
